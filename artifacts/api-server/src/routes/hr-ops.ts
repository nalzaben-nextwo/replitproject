import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

const KPI_DEFS = [
  { id: 1, name: "Existing Employee Retention",             weight: 0.30, target: "≥90%",            targetRate: 0.90 },
  { id: 2, name: "New Employee Retention (Post-Probation)", weight: 0.15, target: "≥90%",            targetRate: 0.90 },
  { id: 3, name: "Resignation Notification SLA",            weight: 0.10, target: "100%",             targetRate: 1.00 },
  { id: 4, name: "Leadership Retention",                    weight: 0.10, target: "100%",             targetRate: 1.00 },
  { id: 5, name: "Timesheet Submission to Finance",         weight: 0.10, target: "100%",             targetRate: 1.00 },
  { id: 6, name: "Employee Engagement Survey",              weight: 0.10, target: "≥70% response",    targetRate: 0.70 },
  { id: 7, name: "HR Process Doc & Audit Compliance",       weight: 0.15, target: "Effective + 100%", targetRate: 1.00 },
];

function rows(r: unknown): unknown[] {
  return (r as { rows?: unknown[] }).rows ?? [];
}

// ─── Score Calculation ────────────────────────────────────────────────────────

function calculateKpiScore(
  kpiId: number,
  quarter: number,
  data: Record<string, unknown>,
  setup: { cohort_size: number; leadership_count: number },
  timesheetRows: Array<{ month: number; timesheets_due: number; submitted_by_3rd: number; submitted_without_errors: number }>
): number | null {
  switch (kpiId) {
    case 1: {
      const cohort = setup.cohort_size;
      if (!cohort) return null;
      const exclusions = Number(data["exclusions"] ?? 0);
      const voluntary = Number(data["voluntary_resignations"] ?? 0);
      const adjusted = cohort - exclusions;
      if (adjusted <= 0) return null;
      const rate = (adjusted - voluntary) / adjusted;
      return rate / 0.90; // achievement ratio (can be > 1)
    }
    case 2: {
      if (quarter === 1) return null; // N/A for Q1
      if (data["na"]) return null;
      const passed = Number(data["passed_probation"] ?? 0);
      if (passed === 0) return null;
      const left = Number(data["left_after_probation"] ?? 0);
      const rate = (passed - left) / passed;
      return rate / 0.90;
    }
    case 3: {
      const total = Number(data["total_resignations"] ?? 0);
      if (total === 0) return data["total_resignations"] !== undefined ? 1.0 : null;
      const notified = Number(data["notified_within_2h"] ?? 0);
      return notified / total;
    }
    case 4: {
      const retained = data["leaders_retained"];
      if (retained === undefined || retained === null) return null;
      const count = setup.leadership_count || 3;
      return Number(retained) / count;
    }
    case 5: {
      const months = [(quarter - 1) * 3 + 1, (quarter - 1) * 3 + 2, (quarter - 1) * 3 + 3];
      const monthScores: number[] = [];
      for (const m of months) {
        const mRows = timesheetRows.filter(r => r.month === m);
        const due = mRows.reduce((s, r) => s + r.timesheets_due, 0);
        const submitted = mRows.reduce((s, r) => s + r.submitted_by_3rd, 0);
        const accurate = mRows.reduce((s, r) => s + r.submitted_without_errors, 0);
        if (due > 0) monthScores.push((submitted / due) * (accurate / due));
      }
      if (monthScores.length === 0) return null;
      return monthScores.reduce((s, r) => s + r, 0) / monthScores.length;
    }
    case 6: {
      if (quarter !== 2 && quarter !== 4) return null; // semi-annual
      if (data["na"]) return null;
      const deployed = data["deployed"] ? 1 : 0;
      const actionPlan = data["action_plan"] ? 1 : 0;
      const surveyed = Number(data["employees_surveyed"] ?? 0);
      const responses = Number(data["responses"] ?? 0);
      const responseRate = surveyed > 0 ? responses / surveyed : 0;
      const responseScore = Math.min(1, responseRate / 0.70);
      return deployed * 0.4 + responseScore * 0.4 + actionPlan * 0.2;
    }
    case 7: {
      const documented = Number(data["documented_processes"] ?? 0);
      const docScore = Math.min(1, documented / 9);
      const auditRating = data["audit_rating"] as string | undefined;
      const ratingMap: Record<string, number> = { "Effective": 1, "Satisfactory": 0.75, "Needs Improvement": 0.5 };
      const ratingScore = auditRating && ratingMap[auditRating] !== undefined ? ratingMap[auditRating] : null;
      const totalFindings = data["total_findings"] !== undefined && data["total_findings"] !== null ? Number(data["total_findings"]) : null;
      const closedFindings = data["findings_closed"] !== undefined ? Number(data["findings_closed"]) : 0;
      if (ratingScore !== null && totalFindings !== null) {
        const findingsScore = totalFindings === 0 ? 1 : closedFindings / totalFindings;
        const auditScore = (ratingScore + findingsScore) / 2;
        return (docScore + auditScore) / 2;
      }
      return docScore;
    }
    default:
      return null;
  }
}

// GET /hr-ops/scorecard?year=2026
router.get("/hr-ops/scorecard", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;

    const [setupRows, quarterlyRows, timesheetRows] = await Promise.all([
      db.execute(sql`SELECT * FROM hr_ops_setup WHERE year = ${year}`),
      db.execute(sql`SELECT * FROM hr_ops_quarterly WHERE year = ${year} ORDER BY kpi_id, quarter`),
      db.execute(sql`SELECT * FROM hr_ops_timesheet WHERE year = ${year} ORDER BY month`),
    ]);

    const setup = (rows(setupRows)[0] as any) ?? { cohort_size: 0, leadership_count: 3, leadership_names: [], clients: [] };
    const quarterly = rows(quarterlyRows) as Array<{ kpi_id: number; quarter: number; data: Record<string, unknown> }>;
    const timesheet = rows(timesheetRows) as Array<{ month: number; timesheets_due: number; submitted_by_3rd: number; submitted_without_errors: number }>;

    const kpiScores = KPI_DEFS.map(kpi => {
      const quarterScores: Record<number, number | null> = {};
      for (const q of [1, 2, 3, 4]) {
        const entry = quarterly.find(d => d.kpi_id === kpi.id && d.quarter === q);
        const data = (entry?.data as Record<string, unknown>) ?? {};
        quarterScores[q] = calculateKpiScore(kpi.id, q, data, setup, timesheet);
      }
      const valid = Object.values(quarterScores).filter(s => s !== null) as number[];
      const ytd = valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
      return { ...kpi, q1: quarterScores[1], q2: quarterScores[2], q3: quarterScores[3], q4: quarterScores[4], ytd };
    });

    // Weighted total per quarter (N/A treated as 0, matching Excel)
    const weightedTotals: Record<string, number | null> = {};
    for (const q of [1, 2, 3, 4]) {
      const hasAnyData = kpiScores.some(k => (k as any)[`q${q}`] !== null);
      if (!hasAnyData) { weightedTotals[`q${q}`] = null; continue; }
      weightedTotals[`q${q}`] = kpiScores.reduce((s, k) => {
        const score = (k as any)[`q${q}`] ?? 0;
        return s + score * k.weight;
      }, 0);
    }
    const validWt = Object.values(weightedTotals).filter(s => s !== null) as number[];
    const ytdTotal = validWt.length > 0 ? validWt.reduce((a, b) => a + b, 0) / validWt.length : null;

    res.json({ year, setup, kpiScores, weightedTotals, ytdTotal, kpiDefs: KPI_DEFS });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to calculate scorecard" });
  }
});

// ─── Setup ────────────────────────────────────────────────────────────────────

router.get("/hr-ops/setup", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM hr_ops_setup WHERE year = ${year}`);
    res.json(rows(r)[0] ?? { year, cohort_size: 0, leadership_count: 3, leadership_names: [], clients: [] });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.post("/hr-ops/setup", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const { year = 2026, cohort_size, leadership_count, leadership_names, clients } = req.body as Record<string, unknown>;
    const lnames = JSON.stringify(leadership_names ?? []);
    const cls = JSON.stringify(clients ?? []);
    const r = await db.execute(sql`
      INSERT INTO hr_ops_setup (year, cohort_size, leadership_count, leadership_names, clients, updated_at)
      VALUES (${Number(year)}, ${Number(cohort_size) || 0}, ${Number(leadership_count) || 3}, ${lnames}::jsonb, ${cls}::jsonb, NOW())
      ON CONFLICT (year) DO UPDATE SET
        cohort_size = EXCLUDED.cohort_size,
        leadership_count = EXCLUDED.leadership_count,
        leadership_names = EXCLUDED.leadership_names,
        clients = EXCLUDED.clients,
        updated_at = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── Quarterly Data ───────────────────────────────────────────────────────────

router.get("/hr-ops/quarterly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM hr_ops_quarterly WHERE year = ${year} ORDER BY kpi_id, quarter`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.post("/hr-ops/quarterly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const { year = 2026, quarter, kpi_id, data } = req.body as Record<string, unknown>;
    if (!quarter || !kpi_id) return void res.status(400).json({ message: "quarter and kpi_id required" });
    const dataStr = JSON.stringify(data ?? {});
    const r = await db.execute(sql`
      INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
      VALUES (${Number(year)}, ${Number(quarter)}, ${Number(kpi_id)}, ${dataStr}::jsonb, NOW())
      ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
        data = EXCLUDED.data,
        updated_at = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── Timesheet (KPI 5) ────────────────────────────────────────────────────────

router.get("/hr-ops/timesheet", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM hr_ops_timesheet WHERE year = ${year} ORDER BY month, client`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.post("/hr-ops/timesheet", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const entries = req.body as Array<{ year?: number; month: number; client: string; timesheets_due: number; submitted_by_3rd: number; submitted_without_errors: number }>;
    if (!Array.isArray(entries)) return void res.status(400).json({ message: "Expected array" });
    const results = [];
    for (const e of entries) {
      const year = e.year ?? 2026;
      const r = await db.execute(sql`
        INSERT INTO hr_ops_timesheet (year, month, client, timesheets_due, submitted_by_3rd, submitted_without_errors, updated_at)
        VALUES (${year}, ${e.month}, ${e.client}, ${e.timesheets_due || 0}, ${e.submitted_by_3rd || 0}, ${e.submitted_without_errors || 0}, NOW())
        ON CONFLICT (year, month, client) DO UPDATE SET
          timesheets_due = EXCLUDED.timesheets_due,
          submitted_by_3rd = EXCLUDED.submitted_by_3rd,
          submitted_without_errors = EXCLUDED.submitted_without_errors,
          updated_at = NOW()
        RETURNING *
      `);
      results.push(rows(r)[0]);
    }
    res.json(results);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

export default router;
