import { Router, type IRouter } from "express";
import type { Request, Response, NextFunction } from "express";
import { db, departmentsTable } from "@workspace/db";
import { sql, eq } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import { odooConfigured, getHrKpiData, getHeadcountReport } from "../lib/odoo";
import "../types";

const router: IRouter = Router();

/**
 * Resolves the HR department's numeric ID from the database by looking up the
 * row whose `code` column equals the stable identifier 'HR'. This avoids
 * relying on any hardcoded numeric constant and remains correct regardless of
 * the order departments were inserted or the environment they came from.
 */
export async function resolveHrDeptId(): Promise<number | null> {
  const [hrDept] = await db
    .select({ id: departmentsTable.id })
    .from(departmentsTable)
    .where(eq(departmentsTable.code, "HR"))
    .limit(1);
  return hrDept?.id ?? null;
}

/**
 * Restricts HR Ops endpoints to SUPER_ADMIN or managers/users who belong to
 * the HR department. The HR department is resolved by name from the database
 * so that this check remains correct regardless of which numeric ID the HR
 * department happens to have in any given environment.
 */
async function requireHrAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: "Unauthorized" });
  if (req.user.role === "SUPER_ADMIN") return next();

  const hrDeptId = await resolveHrDeptId();

  if (hrDeptId === null || req.user.departmentId !== hrDeptId) {
    return void res.status(403).json({ error: "HR department access only" });
  }
  return next();
}

const KPI_DEFS = [
  { id: 1, name: "Existing Employee Retention",             weight: 0.30, target: "Q1≥97% / Q2≥95% / Q3≥92% / Q4≥90%", targetRate: 0.90 },
  { id: 2, name: "New Employee Retention (Post-Probation)", weight: 0.15, target: "Q2≥95% / Q3≥92% / Q4≥90%",           targetRate: 0.90 },
  { id: 3, name: "Resignation Notification SLA (2hr)",      weight: 0.10, target: "100%",                                 targetRate: 1.00 },
  { id: 4, name: "Leadership Retention",                    weight: 0.10, target: "100%",                                 targetRate: 1.00 },
  { id: 5, name: "Timesheet Submission to Finance",         weight: 0.10, target: "100% on-time + accurate",              targetRate: 1.00 },
  { id: 6, name: "Employee Engagement Survey",              weight: 0.10, target: "≥70% response + deployed + plan",      targetRate: 0.70 },
  { id: 7, name: "HR Process Doc & Audit Compliance",       weight: 0.15, target: "Q1:5 docs / Q2-Q4:9 docs + Effective", targetRate: 1.00 },
];

function rows(r: unknown): unknown[] {
  return (r as { rows?: unknown[] }).rows ?? [];
}

// ─── Score Calculation ────────────────────────────────────────────────────────
// Returns actual-rate score in [0, 1.0]. null = no data / N/A.
// HR1/HR2: actual retention rate capped at 1.0 (compare to targetRate for status).
// All other KPIs: natural rate (notified/total, retained/count, etc.).

function calculateKpiScore(
  kpiId: number,
  quarter: number,
  data: Record<string, unknown>,
  setup: { cohort_size: number; leadership_count: number },
  timesheetRows: Array<{ month: number; timesheets_due: number; submitted_by_3rd: number; submitted_without_errors: number }>,
  hasEntry: boolean = true
): number | null {

  switch (kpiId) {

    // ── KPI 1: Existing Employee Retention ──
    // Returns the actual retention rate directly (e.g. 0.9438 = 94.38%).
    // Status tier compares this rate to the quarterly target (Q1=0.97, Q2=0.95, Q3=0.92, Q4=0.90),
    // but the numeric score IS the raw rate. Cap at 1.1 to bound outliers.
    case 1: {
      if (!hasEntry) return null;
      const cohort = setup.cohort_size;
      if (!cohort) return null;
      const exclusions  = Number(data["exclusions"] ?? 0);
      const voluntary   = Number(data["voluntary_resignations"] ?? 0);
      // Formula: (cohort - exclusions - voluntary) / cohort * 100
      // Returns the actual retention rate directly (e.g. 0.9438 = 94.38%)
      const actualRate  = (cohort - exclusions - voluntary) / cohort;
      return Math.min(Math.max(actualRate, 0), 1.0);
    }

    // ── KPI 2: New Employee Retention (Post-Probation) ──
    // Returns the actual retention rate directly — (passed - left_after_probation) / passed.
    // N/A for Q1 (no probation data yet).
    // Status tier compares this rate to the quarterly target (Q2=0.95, Q3=0.92, Q4=0.90),
    // but the numeric score IS the raw rate. Cap at 1.1 to bound outliers.
    case 2: {
      if (quarter === 1) return null;
      if (data["na"]) return null;
      const passed = Number(data["passed_probation"] ?? 0);
      if (passed === 0) return null;
      const left        = Number(data["left_after_probation"] ?? 0);
      const actualRate  = (passed - left) / passed;
      return Math.min(Math.max(actualRate, 0), 1.0);
    }

    // ── KPI 3: Resignation Notification SLA ──
    // N/A only when no data has been entered at all (hasEntry=false).
    // 0 resignations = no SLA violations = 100% compliant (matches Excel Engine logic).
    // Else: notified_within_2h / total_resignations, capped at 1.0.
    case 3: {
      if (!hasEntry) return null;
      const totalRaw = data["total_resignations"];
      const total    = (totalRaw === undefined || totalRaw === null) ? 0 : Number(totalRaw);
      if (total === 0) return 1.0;
      const notified = Number(data["notified_within_2h"] ?? 0);
      return Math.min(notified / total, 1.0);
    }

    // ── KPI 4: Leadership Retention ──
    // leaders_retained / leadership_count. Pending if no value yet.
    case 4: {
      const retained = data["leaders_retained"];
      if (retained === undefined || retained === null || retained === "") return null;
      const count = setup.leadership_count || 3;
      if (count === 0) return 1.0;
      return Math.min(Number(retained) / count, 1.0);
    }

    // ── KPI 5: Timesheet Submission to Finance ──
    // Quarterly roll-up: sum across all months in the quarter
    // score = on_time_rate * 0.7 + accuracy_rate * 0.3  (spec formula)
    case 5: {
      const qMonths = [(quarter - 1) * 3 + 1, (quarter - 1) * 3 + 2, (quarter - 1) * 3 + 3];
      const relevant = timesheetRows.filter(r => qMonths.includes(r.month));
      if (relevant.length === 0) return null;
      const totalDue       = relevant.reduce((s, r) => s + r.timesheets_due, 0);
      if (totalDue === 0) return null;
      const totalSubmitted = relevant.reduce((s, r) => s + r.submitted_by_3rd, 0);
      const totalAccurate  = relevant.reduce((s, r) => s + r.submitted_without_errors, 0);
      const onTimeRate     = totalSubmitted / totalDue;
      const accuracyRate   = totalAccurate  / totalDue;
      return Math.min(onTimeRate * 0.7 + accuracyRate * 0.3, 1.5);
    }

    // ── KPI 6: Employee Engagement Survey ──
    // Semi-annual: Q2 (H1 survey), Q4 (H2 survey). Q1/Q3 = N/A unless overridden.
    // score = deployed*0.4 + min(response_rate/0.70, 1.0)*0.4 + action_plan*0.2
    // Requires an explicit quarterly entry — without one the survey hasn't been conducted yet.
    case 6: {
      if (quarter !== 2 && quarter !== 4) return null;
      if (!hasEntry) return null;
      if (data["na"]) return null;
      const deployed     = data["deployed"]     ? 1 : 0;
      const actionPlan   = data["action_plan"]  ? 1 : 0;
      const surveyed     = Number(data["employees_surveyed"] ?? 0);
      const responses    = Number(data["responses"] ?? 0);
      const responseRate = surveyed > 0 ? responses / surveyed : 0;
      const responseScore = Math.min(responseRate / 0.70, 1.0);
      return Math.min(deployed * 0.4 + responseScore * 0.4 + actionPlan * 0.2, 1.0);
    }

    // ── KPI 7: HR Process Documentation & Audit Compliance ──
    // Quarter-specific formulas:
    //   Q1: (documented/5)*0.6 + closure_rate*0.4
    //   Q2/Q3: (documented/9)*0.6 + closure_rate*0.4
    //   Q4: (documented/9)*0.4 + audit_rating_score*0.3 + closure_rate*0.3
    // audit_rating_score: Effective=1.0, Satisfactory=0.7, Needs Improvement=0.3
    // closure_rate = closed/total; if total=0, closure_rate=1.0
    case 7: {
      const documented     = Number(data["documented_processes"] ?? 0);
      const totalFindings  = data["total_findings"] !== undefined && data["total_findings"] !== null
        ? Number(data["total_findings"]) : null;
      const closedFindings = Number(data["findings_closed"] ?? 0);
      const closureRate    = totalFindings === null ? null : (totalFindings === 0 ? 1.0 : closedFindings / totalFindings);

      const docTarget      = quarter === 1 ? 5 : 9;
      const docScore       = Math.min(documented / docTarget, 1.0);

      const auditRating    = data["audit_rating"] as string | undefined;
      const ratingMap: Record<string, number> = { "Effective": 1.0, "Satisfactory": 0.7, "Needs Improvement": 0.3 };
      const ratingScore    = auditRating ? (ratingMap[auditRating] ?? null) : null;

      if (quarter === 4 && ratingScore !== null && closureRate !== null) {
        return Math.min(docScore * 0.4 + ratingScore * 0.3 + closureRate * 0.3, 1.0);
      }
      // Q1 / Q2 / Q3 (or Q4 without audit data yet) — full formula when findings tracked
      if (closureRate !== null) {
        return Math.min(docScore * 0.6 + closureRate * 0.4, 1.0);
      }
      // No findings entered yet — score purely on documentation completion (doc target %)
      // so 3/5 docs = 60%, not penalised for untracken audit data
      if (documented > 0) return Math.min(docScore, 1.0);
      return null;
    }

    default:
      return null;
  }
}

// ─── Shared scorecard builder ──────────────────────────────────────────────────
// viewQuarter: when provided, bounds `ytd` and `ytdTotal` to Q1..viewQuarter only.
// This prevents future-quarter data from leaking into a prior quarter's YTD display.
export async function buildScorecardForDepartment(departmentId: number, year: number, viewQuarter?: number) {
  const [setupRows, quarterlyRows, timesheetRows, monthlyRows] = await Promise.all([
    db.execute(sql`SELECT * FROM hr_ops_setup WHERE year = ${year}`),
    db.execute(sql`SELECT * FROM hr_ops_quarterly WHERE year = ${year} ORDER BY kpi_id, quarter`),
    db.execute(sql`SELECT * FROM hr_ops_timesheet WHERE year = ${year} ORDER BY month`),
    db.execute(sql`SELECT DISTINCT month FROM hr_ops_monthly WHERE year = ${year}`),
  ]);

  const setup = (rows(setupRows)[0] as any) ?? { cohort_size: 0, leadership_count: 3, leadership_names: [], clients: [] };
  const quarterly = rows(quarterlyRows) as Array<{ kpi_id: number; quarter: number; data: Record<string, unknown> }>;
  const timesheet = rows(timesheetRows) as Array<{ month: number; timesheets_due: number; submitted_by_3rd: number; submitted_without_errors: number }>;
  const uploadedMonths = (rows(monthlyRows) as Array<{ month: number }>).map(r => Number(r.month));

  // Odoo overlay: when an Odoo integration is configured, HR1/HR2/HR4 reflect live
  // Odoo cohort retention instead of manual values. Other KPIs stay manual. Odoo returns
  // percentages (e.g. 94.4); convert to the 0..1 rate scale calculateKpiScore uses.
  let odooOverlay: Record<number, Record<number, number | null>> | null = null;
  let odooSource: "odoo" | "manual" | "error" | "unconfigured" = "manual";
  let odooError: string | null = null;
  let odooAsOf: string | null = null;
  let odooCohort: number | null = null;
  try {
    if (await odooConfigured()) {
      const res = await getHrKpiData(year);
      const ov: Record<number, Record<number, number | null>> = { 1: {}, 2: {}, 4: {} };
      for (const oq of res.quarters) {
        if (oq.existingEmployeeRetentionPct != null) ov[1][oq.quarter] = oq.existingEmployeeRetentionPct / 100;
        if (oq.newEmployeePostProbationRetentionPct != null) ov[2][oq.quarter] = oq.newEmployeePostProbationRetentionPct / 100;
        if (oq.leadershipRetentionPct != null) ov[4][oq.quarter] = oq.leadershipRetentionPct / 100;
      }
      odooOverlay = ov;
      odooSource = "odoo";
      odooAsOf = res.asOf ?? null;
      const cur = res.quarters.find(q => q.cohortSize > 0);
      odooCohort = cur ? cur.cohortSize : null;
    } else {
      odooSource = "unconfigured";
    }
  } catch (err) {
    console.error("Odoo HR KPI overlay failed; using manual values", err);
    odooError = err instanceof Error ? err.message : String(err);
    odooSource = "error";
    odooOverlay = null;
  }

  // A quarter "has data" when a monthly report is uploaded, a KPI row is saved, or Odoo supplied a value.
  const quarterHasData = (q: number): boolean => {
    const qMonths = [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];
    if (qMonths.some(m => uploadedMonths.includes(m)) || quarterly.some(d => d.quarter === q)) return true;
    if (odooOverlay && [1, 2, 4].some(id => odooOverlay![id]?.[q] != null)) return true;
    return false;
  };

  const kpiScores = KPI_DEFS.map(kpi => {
    const quarterScores: Record<number, number | null> = {};
    for (const q of [1, 2, 3, 4]) {
      const entry    = quarterly.find(d => d.kpi_id === kpi.id && d.quarter === q);
      const hasEntry = entry !== undefined;
      const data     = (entry?.data as Record<string, unknown>) ?? {};
      let score = calculateKpiScore(kpi.id, q, data, setup, timesheet, hasEntry);
      const ov = odooOverlay?.[kpi.id]?.[q];
      if (ov !== undefined && ov !== null) score = ov;
      quarterScores[q] = score;
    }

    // Per-quarter cumulative YTD: average of Q1..Qn with scores explicitly capped at 1.0.
    // BUG-2 fix: filter strictly q <= maxQ so future quarters never appear in earlier YTDs.
    // BUG-3 fix: Math.min(s, 1.0) applied before accumulation ensures raw scores > 1.0
    //            (which are impossible after BUG-1 fix but defensive here) never inflate YTD.
    const ytdByQuarter: Record<number, number | null> = {};
    for (const maxQ of [1, 2, 3, 4]) {
      const scores = ([1, 2, 3, 4] as const)
        .filter(q => q <= maxQ)
        .map(q => quarterScores[q])
        .filter((s): s is number => s !== null)
        .map(s => Math.min(s, 1.0));   // cap each quarter's score at 1.0 before YTD average
      ytdByQuarter[maxQ] = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    }

    // BUG-2 fix: ytd is bounded to viewQuarter when provided.
    // Without viewQuarter we fall back to the last quarter that actually has data,
    // but only quarters up to viewQuarter are ever considered.
    const lastDataQ = ([4, 3, 2, 1] as const)
      .filter(q => viewQuarter === undefined || q <= viewQuarter)
      .find(q => quarterScores[q] !== null) ?? 0;
    const ytdQ = viewQuarter ?? lastDataQ;
    const ytd  = ytdQ > 0 ? (ytdByQuarter[ytdQ] ?? null) : null;

    return { ...kpi, q1: quarterScores[1], q2: quarterScores[2], q3: quarterScores[3], q4: quarterScores[4], ytd, ytdByQuarter };
  });

  // Quarterly targets for HR1 and HR2 — used only to normalise their raw-rate scores
  // into performance-ratio space before weighted aggregation.
  // Per-tile display is unaffected (it uses kpiScores directly).
  const HR_WEIGHTED_TARGETS: Record<number, Record<number, number>> = {
    1: { 1: 0.97, 2: 0.95, 3: 0.92, 4: 0.90 },
    2: {         2: 0.95, 3: 0.92, 4: 0.90 },
  };

  const normaliseForWeighting = (kpiId: number, score: number, quarterlyTarget: number): number => {
    if (kpiId === 1 || kpiId === 2) {
      if (!quarterlyTarget || quarterlyTarget === 0) return score;
      return Math.min(score / quarterlyTarget, 1.0);
    }
    return score;
  };

  // Weighted total per quarter — normalized by the sum of active (non-null) KPI weights.
  // This ensures N/A KPIs don't drag the overall score down.
  // HR1 and HR2 scores are raw rates; divide by their quarterly target here so they enter
  // the weighted sum on the same "ratio-to-target" scale as all other KPIs.
  const weightedTotals: Record<string, number | null> = {};
  for (const q of [1, 2, 3, 4]) {
    const hasAnyData = kpiScores.some(k => (k as any)[`q${q}`] !== null);
    if (!hasAnyData) { weightedTotals[`q${q}`] = null; continue; }
    let weightedSum = 0;
    let activeWeight = 0;
    for (const k of kpiScores) {
      const score = (k as any)[`q${q}`] as number | null;
      if (score !== null) {
        const target = HR_WEIGHTED_TARGETS[k.id]?.[q] ?? 0;
        weightedSum  += Math.min(normaliseForWeighting(k.id, score, target), 1.1) * k.weight;
        activeWeight += k.weight;
      }
    }
    weightedTotals[`q${q}`] = activeWeight > 0 ? weightedSum / activeWeight : null;
  }

  // BUG-2 fix: ytdTotal is bounded to viewQuarter — only averages Q1..viewQuarter.
  // Without viewQuarter, averages all quarters that have data.
  const maxQForYtd = viewQuarter ?? 4;
  const validWt  = ([1, 2, 3, 4] as const)
    .filter(q => q <= maxQForYtd)
    .map(q => weightedTotals[`q${q}`])
    .filter((s): s is number => s !== null);
  const ytdTotal = validWt.length > 0 ? validWt.reduce((a, b) => a + b, 0) / validWt.length : null;

  const hasData = { q1: quarterHasData(1), q2: quarterHasData(2), q3: quarterHasData(3), q4: quarterHasData(4) };

  return { year, setup, kpiScores, weightedTotals, ytdTotal, kpiDefs: KPI_DEFS, hasData, odooSource, odooError, odooAsOf, odooCohort };
}

// ─── GET /hr-ops/scorecard?year=2026&quarter=1 ───────────────────────────────
// Optional ?quarter= bounds ytd and ytdTotal to Q1..quarter (BUG-2 fix).
router.get("/hr-ops/scorecard", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireHrAccess, async (req, res) => {
  try {
    const year        = Number(req.query.year) || 2026;
    const viewQuarter = req.query.quarter ? Number(req.query.quarter) : undefined;
    const hrDeptId    = await resolveHrDeptId();
    if (hrDeptId === null) return void res.status(500).json({ message: "HR department not found" });
    const data        = await buildScorecardForDepartment(hrDeptId, year, viewQuarter);
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to calculate scorecard" });
  }
});

// GET /hr-ops/headcount?year=2026&quarter=1&scope=cohort|all  (joiners & leavers from Odoo)
router.get("/hr-ops/headcount", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    if (!(await odooConfigured())) return void res.status(503).json({ message: "Odoo is not configured." });
    const year    = Number(req.query.year) || 2026;
    const quarter = Math.min(4, Math.max(1, Number(req.query.quarter) || 1));
    const scope   = req.query.scope === "all" ? "all" : "cohort";
    const inPayroll = req.query.payroll === "1" || req.query.payroll === "true";
    const data    = await getHeadcountReport(year, quarter, scope as "cohort" | "all", inPayroll);
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to load joiners & leavers report" });
  }
});

// ─── GET /hr-ops/kpi-snapshot?year=2026&quarter=1 ────────────────────────────
// Lightweight endpoint for dashboard widgets — returns the current quarter's
// KPI scores without the full quarterly breakdown.
// buildScorecardForDepartment is called with viewQuarter so ytd/ytdTotal are already correctly bounded.
router.get("/hr-ops/kpi-snapshot", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireHrAccess, async (req, res) => {
  try {
    const year    = Number(req.query.year)    || 2026;
    const quarter = Number(req.query.quarter) || Math.ceil((new Date().getMonth() + 1) / 3);
    const hrDeptId = await resolveHrDeptId();
    if (hrDeptId === null) return void res.status(500).json({ message: "HR department not found" });
    const data    = await buildScorecardForDepartment(hrDeptId, year, quarter);   // viewQuarter bounds YTD

    const qKey = `q${quarter}` as "q1" | "q2" | "q3" | "q4";
    const kpis = data.kpiScores.map(k => ({
      id:             k.id,
      name:           k.name,
      weight:         k.weight,
      target:         k.target,
      score:          (k as any)[qKey] as number | null,
      ytd:            ((k as any).ytdByQuarter as Record<number, number | null>)[quarter] ?? null,
    }));

    const weightedTotal = (data.weightedTotals as any)[qKey] as number | null;
    // ytdTotal comes directly from buildScorecardForDepartment — already bounded to viewQuarter
    const ytdTotal = data.ytdTotal;
    const hasData  = (data.hasData as any)[qKey] as boolean;

    res.json({ year, quarter, kpis, weightedTotal, ytdTotal, setup: data.setup, hasData });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to get KPI snapshot" });
  }
});

// ─── Setup ────────────────────────────────────────────────────────────────────

router.get("/hr-ops/setup", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireHrAccess, async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM hr_ops_setup WHERE year = ${year}`);
    res.json(rows(r)[0] ?? { year, cohort_size: 0, leadership_count: 3, leadership_names: [], clients: [] });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.post("/hr-ops/setup", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year = 2026, cohort_size, leadership_count, leadership_names, clients } = req.body as Record<string, unknown>;
    const yr     = Number(year);
    const lnames = JSON.stringify(leadership_names ?? []);
    const cls    = JSON.stringify(clients ?? []);
    const r = await db.execute(sql`
      INSERT INTO hr_ops_setup (year, cohort_size, leadership_count, leadership_names, clients, updated_at)
      VALUES (${yr}, ${Number(cohort_size) || 0}, ${Number(leadership_count) || 3}, ${lnames}::jsonb, ${cls}::jsonb, NOW())
      ON CONFLICT (year) DO UPDATE SET
        cohort_size      = EXCLUDED.cohort_size,
        leadership_count = EXCLUDED.leadership_count,
        leadership_names = EXCLUDED.leadership_names,
        clients          = EXCLUDED.clients,
        updated_at       = NOW()
      RETURNING *
    `);
    const saved = rows(r)[0] as any;

    // Auto-provision skeleton timesheet rows for all clients × 12 months.
    // ON CONFLICT DO NOTHING — existing on-time/no-errors data is never overwritten.
    const clientList = (clients as string[] | undefined) ?? [];
    if (clientList.length > 0) {
      for (const client of clientList) {
        for (let month = 1; month <= 12; month++) {
          await db.execute(sql`
            INSERT INTO hr_ops_timesheet (year, month, client, timesheets_due, submitted_by_3rd, submitted_without_errors, updated_at)
            VALUES (${yr}, ${month}, ${client}, 1, 0, 0, NOW())
            ON CONFLICT (year, month, client) DO NOTHING
          `);
        }
      }
    }

    res.json(saved);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── Quarterly Data ───────────────────────────────────────────────────────────

router.get("/hr-ops/quarterly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireHrAccess, async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM hr_ops_quarterly WHERE year = ${year} ORDER BY kpi_id, quarter`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.post("/hr-ops/quarterly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year = 2026, quarter, kpi_id, data } = req.body as Record<string, unknown>;
    if (!quarter || !kpi_id) return void res.status(400).json({ message: "quarter and kpi_id required" });
    const dataStr = JSON.stringify(data ?? {});
    const r = await db.execute(sql`
      INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
      VALUES (${Number(year)}, ${Number(quarter)}, ${Number(kpi_id)}, ${dataStr}::jsonb, NOW())
      ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
        data       = EXCLUDED.data,
        updated_at = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── Monthly HC Report Data ──────────────────────────────────────────────────

router.get("/hr-ops/monthly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireHrAccess, async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM hr_ops_monthly WHERE year = ${year} ORDER BY month`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.post("/hr-ops/monthly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year = 2026, month, cohort_start, cohort_end, voluntary_resignations,
            probation_leavers, total_departures, new_hires, resignations, terminations,
            approved_exclusions, file_name } =
      req.body as Record<string, unknown>;
    if (!month) return void res.status(400).json({ message: "month required" });
    const r = await db.execute(sql`
      INSERT INTO hr_ops_monthly
        (year, month, cohort_start, cohort_end, voluntary_resignations, probation_leavers,
         total_departures, new_hires, resignations, terminations, approved_exclusions, file_name, updated_at)
      VALUES
        (${Number(year)}, ${Number(month)},
         ${Number(cohort_start) || 0}, ${Number(cohort_end) || 0},
         ${Number(voluntary_resignations) || 0}, ${Number(probation_leavers) || 0},
         ${Number(total_departures) || 0}, ${Number(new_hires) || 0},
         ${Number(resignations) || 0}, ${Number(terminations) || 0},
         ${Number(approved_exclusions) || 0}, ${String(file_name ?? "")}, NOW())
      ON CONFLICT (year, month) DO UPDATE SET
        cohort_start           = EXCLUDED.cohort_start,
        cohort_end             = EXCLUDED.cohort_end,
        voluntary_resignations = EXCLUDED.voluntary_resignations,
        probation_leavers      = EXCLUDED.probation_leavers,
        total_departures       = EXCLUDED.total_departures,
        new_hires              = EXCLUDED.new_hires,
        resignations           = EXCLUDED.resignations,
        terminations           = EXCLUDED.terminations,
        approved_exclusions    = EXCLUDED.approved_exclusions,
        file_name              = EXCLUDED.file_name,
        updated_at             = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.delete("/hr-ops/monthly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year, month } = req.body as { year: number; month: number };
    if (!year || !month) return void res.status(400).json({ message: "year and month required" });
    await db.execute(sql`DELETE FROM hr_ops_monthly WHERE year = ${year} AND month = ${month}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── Calculate quarter from accumulated monthly data ──────────────────────────
// Aggregates hr_ops_monthly rows for the quarter months into hr_ops_quarterly (HR1 & HR3)
// and updates setup cohort_size from the first month's cohort_start.
router.post("/hr-ops/monthly/calculate-quarter", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year = 2026, quarter } = req.body as Record<string, unknown>;
    if (!quarter) return void res.status(400).json({ message: "quarter required" });
    const q = Number(quarter);
    const qMonths = [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];

    const [m1, m2, m3] = qMonths;
    const mr = await db.execute(sql`
      SELECT * FROM hr_ops_monthly
      WHERE year = ${Number(year)} AND month IN (${m1}, ${m2}, ${m3})
      ORDER BY month
    `);
    const monthData = rows(mr) as Array<Record<string, number | string>>;
    if (monthData.length === 0) return void res.status(404).json({ message: "No monthly data for this quarter" });

    // HR1: sum voluntary_resignations and approved_exclusions across months
    // cohort = first month's cohort_start
    const totalVoluntary    = monthData.reduce((s, m) => s + Number(m.voluntary_resignations ?? 0), 0);
    const totalExclusions   = monthData.reduce((s, m) => s + Number(m.approved_exclusions   ?? 0), 0);
    const cohortStart       = Number(monthData[0].cohort_start ?? 0);

    // HR3: sum resignations across months
    const totalResignations = monthData.reduce((s, m) => s + Number(m.resignations ?? 0), 0);

    // Info
    const totalDepartures = monthData.reduce((s, m) => s + Number(m.total_departures ?? 0), 0);
    const totalNewHires   = monthData.reduce((s, m) => s + Number(m.new_hires ?? 0), 0);

    await Promise.all([
      // BUG-4 fix: Update setup cohort_size ONLY — never overwrite leadership_names or clients.
      // Previously this reset them to [] on every import run.
      db.execute(sql`
        INSERT INTO hr_ops_setup (year, cohort_size, leadership_count, leadership_names, clients, updated_at)
        VALUES (${Number(year)}, ${cohortStart}, 3, '[]'::jsonb, '[]'::jsonb, NOW())
        ON CONFLICT (year) DO UPDATE SET
          cohort_size = EXCLUDED.cohort_size,
          updated_at  = NOW()
      `),
      // BUG-4 fix: Write HR1 quarterly data via jsonb MERGE, not full replacement.
      // Both voluntary_resignations and exclusions come from the monthly aggregate sum.
      // The jsonb merge (||) means any other manually-entered fields are preserved.
      // On first insert, both values are set from the monthly data.
      // CAST to ::int explicitly — PostgreSQL cannot infer types for jsonb_build_object params.
      db.execute(sql`
        INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
        VALUES (${Number(year)}, ${q}, 1,
          jsonb_build_object('voluntary_resignations', ${totalVoluntary}::int, 'exclusions', ${totalExclusions}::int),
          NOW())
        ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
          data       = hr_ops_quarterly.data
                       || jsonb_build_object('voluntary_resignations', ${totalVoluntary}::int)
                       || jsonb_build_object('exclusions', ${totalExclusions}::int),
          updated_at = NOW()
      `),
      // Write HR3 quarterly data — preserve notified_within_2h if already set (unchanged).
      db.execute(sql`
        INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
        VALUES (${Number(year)}, ${q}, 3,
          jsonb_build_object('total_resignations', ${totalResignations}::int),
          NOW())
        ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
          data = hr_ops_quarterly.data || jsonb_build_object('total_resignations', ${totalResignations}::int),
          updated_at = NOW()
      `),
    ]);

    res.json({
      ok: true,
      quarter: q,
      year: Number(year),
      monthsUsed: monthData.map(m => m.month),
      summary: { cohort_size: cohortStart, voluntary_resignations: totalVoluntary, total_resignations: totalResignations, total_departures: totalDepartures, new_hires: totalNewHires },
    });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to calculate quarter" }); }
});

// ─── Timesheet (KPI 5) ────────────────────────────────────────────────────────

router.get("/hr-ops/timesheet", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireHrAccess, async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM hr_ops_timesheet WHERE year = ${year} ORDER BY month, client`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.delete("/hr-ops/quarterly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year, quarter, kpi_id } = req.body as { year: number; quarter: number; kpi_id: number };
    if (!year || !quarter || !kpi_id) return void res.status(400).json({ message: "year, quarter, kpi_id required" });
    await db.execute(sql`DELETE FROM hr_ops_quarterly WHERE year = ${year} AND quarter = ${quarter} AND kpi_id = ${kpi_id}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.delete("/hr-ops/timesheet", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year, month, client } = req.body as { year: number; month: number; client: string };
    if (!year || !month || !client) return void res.status(400).json({ message: "year, month, client required" });
    await db.execute(sql`DELETE FROM hr_ops_timesheet WHERE year = ${year} AND month = ${month} AND client = ${client}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.delete("/hr-ops/timesheet-client", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year, client } = req.body as { year: number; client: string };
    if (!year || !client) return void res.status(400).json({ message: "year, client required" });
    await db.execute(sql`DELETE FROM hr_ops_timesheet WHERE year = ${year} AND client = ${client}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── Quarterly Import from KPI Tracker Excel ──────────────────────────────────
// Accepts all structured KPI data for one quarter at once.
// Unlike the monthly-upload path this also updates timesheets_due.
router.post("/hr-ops/quarterly-import", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year = 2026, quarter, cohort_size, hr1, hr2, hr3, hr4, hr7, timesheets } =
      req.body as {
        year?: number; quarter: number; cohort_size?: number;
        hr1?: { voluntary_resignations: number; exclusions: number };
        hr2?: { passed_probation: number; left_after_probation: number };
        hr3?: { total_resignations: number; notified_within_2h: number };
        hr4?: { leaders_retained: number };
        hr7?: { documented_processes: number };
        timesheets?: Array<{ client: string; month: number; due: number; on_time: number; no_errors: number }>;
      };
    if (!quarter) return void res.status(400).json({ message: "quarter required" });

    const yr = Number(year);
    const q  = Number(quarter);
    const qMonths = [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];

    const tasks: Promise<unknown>[] = [];

    // Update cohort_size without touching leadership_names / clients
    if (cohort_size != null) {
      const cs = Number(cohort_size);
      tasks.push(db.execute(sql`
        INSERT INTO hr_ops_setup (year, cohort_size, leadership_count, leadership_names, clients, updated_at)
        VALUES (${yr}, ${cs}, 3, '[]'::jsonb, '[]'::jsonb, NOW())
        ON CONFLICT (year) DO UPDATE SET
          cohort_size = EXCLUDED.cohort_size,
          updated_at  = NOW()
      `));
    }

    // Upsert HR1 quarterly data
    if (hr1) {
      const vr = Number(hr1.voluntary_resignations ?? 0);
      const ex = Number(hr1.exclusions ?? 0);
      tasks.push(db.execute(sql`
        INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
        VALUES (${yr}, ${q}, 1,
          jsonb_build_object('voluntary_resignations', ${vr}::numeric, 'exclusions', ${ex}::numeric),
          NOW())
        ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
          data = hr_ops_quarterly.data
                 || jsonb_build_object('voluntary_resignations', ${vr}::numeric)
                 || jsonb_build_object('exclusions', ${ex}::numeric),
          updated_at = NOW()
      `));
    }

    // Upsert HR2 quarterly data
    if (hr2) {
      const pp = Number(hr2.passed_probation ?? 0);
      const la = Number(hr2.left_after_probation ?? 0);
      tasks.push(db.execute(sql`
        INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
        VALUES (${yr}, ${q}, 2,
          jsonb_build_object('passed_probation', ${pp}::numeric, 'left_after_probation', ${la}::numeric),
          NOW())
        ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
          data = hr_ops_quarterly.data
                 || jsonb_build_object('passed_probation', ${pp}::numeric)
                 || jsonb_build_object('left_after_probation', ${la}::numeric),
          updated_at = NOW()
      `));
    }

    // Upsert HR3 quarterly data
    if (hr3) {
      const tr = Number(hr3.total_resignations ?? 0);
      const nw = Number(hr3.notified_within_2h ?? 0);
      tasks.push(db.execute(sql`
        INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
        VALUES (${yr}, ${q}, 3,
          jsonb_build_object('total_resignations', ${tr}::numeric, 'notified_within_2h', ${nw}::numeric),
          NOW())
        ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
          data = hr_ops_quarterly.data
                 || jsonb_build_object('total_resignations', ${tr}::numeric)
                 || jsonb_build_object('notified_within_2h', ${nw}::numeric),
          updated_at = NOW()
      `));
    }

    // Upsert HR4 quarterly data
    if (hr4) {
      const lr = Number(hr4.leaders_retained);
      tasks.push(db.execute(sql`
        INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
        VALUES (${yr}, ${q}, 4,
          jsonb_build_object('leaders_retained', ${lr}::numeric),
          NOW())
        ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
          data = hr_ops_quarterly.data
                 || jsonb_build_object('leaders_retained', ${lr}::numeric),
          updated_at = NOW()
      `));
    }

    // Upsert HR7 quarterly data
    if (hr7) {
      const dp = Number(hr7.documented_processes ?? 0);
      tasks.push(db.execute(sql`
        INSERT INTO hr_ops_quarterly (year, quarter, kpi_id, data, updated_at)
        VALUES (${yr}, ${q}, 7,
          jsonb_build_object('documented_processes', ${dp}::numeric),
          NOW())
        ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
          data = hr_ops_quarterly.data
                 || jsonb_build_object('documented_processes', ${dp}::numeric),
          updated_at = NOW()
      `));
    }

    // Sentinel monthly records — mark the quarter as having data so scorecards render.
    // ON CONFLICT DO NOTHING so we never clobber real monthly data.
    const cs0 = cohort_size != null ? Number(cohort_size) : 0;
    for (const m of qMonths) {
      tasks.push(db.execute(sql`
        INSERT INTO hr_ops_monthly
          (year, month, cohort_start, cohort_end, voluntary_resignations, probation_leavers,
           total_departures, new_hires, resignations, terminations, approved_exclusions, file_name, updated_at)
        VALUES (${yr}, ${m}, ${cs0}, 0, 0, 0, 0, 0, 0, 0, 0, 'KPI Tracker Import', NOW())
        ON CONFLICT (year, month) DO NOTHING
      `));
    }

    await Promise.all(tasks);

    // Timesheets — full upsert including timesheets_due (unlike the monthly import path)
    if (Array.isArray(timesheets)) {
      for (const t of timesheets) {
        await db.execute(sql`
          INSERT INTO hr_ops_timesheet
            (year, month, client, timesheets_due, submitted_by_3rd, submitted_without_errors, updated_at)
          VALUES (${yr}, ${Number(t.month)}, ${String(t.client)}, ${Number(t.due)},
                  ${Number(t.on_time)}, ${Number(t.no_errors)}, NOW())
          ON CONFLICT (year, month, client) DO UPDATE SET
            timesheets_due           = EXCLUDED.timesheets_due,
            submitted_by_3rd         = EXCLUDED.submitted_by_3rd,
            submitted_without_errors = EXCLUDED.submitted_without_errors,
            updated_at               = NOW()
        `);
      }
    }

    res.json({ ok: true, year: yr, quarter: q });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed quarterly import" }); }
});

router.post("/hr-ops/timesheet", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const entries = req.body as Array<{ year?: number; month: number; client: string; timesheets_due: number; submitted_by_3rd: number; submitted_without_errors: number }>;
    if (!Array.isArray(entries)) return void res.status(400).json({ message: "Expected array" });
    const results = [];
    for (const e of entries) {
      const year = e.year ?? 2026;
      // BUG-5 fix: timesheets_due defaults to 1 (not 0) on first INSERT.
      // On CONFLICT (row already exists) timesheets_due is intentionally NOT updated —
      // only submitted_by_3rd and submitted_without_errors change.
      // This prevents any import pathway from ever overwriting a manually set Due value.
      const due = Math.max(e.timesheets_due || 1, 1);
      const r = await db.execute(sql`
        INSERT INTO hr_ops_timesheet (year, month, client, timesheets_due, submitted_by_3rd, submitted_without_errors, updated_at)
        VALUES (${year}, ${e.month}, ${e.client}, ${due}, ${e.submitted_by_3rd || 0}, ${e.submitted_without_errors || 0}, NOW())
        ON CONFLICT (year, month, client) DO UPDATE SET
          submitted_by_3rd         = EXCLUDED.submitted_by_3rd,
          submitted_without_errors = EXCLUDED.submitted_without_errors,
          updated_at               = NOW()
        RETURNING *
      `);
      results.push(rows(r)[0]);
    }
    res.json(results);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

router.post("/hr-ops/fan-out-kpis", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireHrAccess, async (req, res) => {
  try {
    const { year, quarter } = req.body as { year: number; quarter: number };
    if (!year || !quarter) return void res.status(400).json({ message: "year and quarter required" });

    const hrDeptId = await resolveHrDeptId();
    if (hrDeptId === null) return void res.status(500).json({ message: "HR department not found" });

    const userRows = rows(
      await db.execute(sql`SELECT id FROM users WHERE department_id = ${hrDeptId}`)
    ) as Array<{ id: number }>;
    if (userRows.length === 0) return void res.json({ ok: true, fanned: 0 });

    const data = await buildScorecardForDepartment(hrDeptId, Number(year), Number(quarter));
    const qKey  = `q${quarter}` as "q1" | "q2" | "q3" | "q4";

    const kpiEntries = data.kpiScores
      .map(k => ({ name: k.name, weight: k.weight, target: k.target, score: (k as Record<string, unknown>)[qKey] as number | null }))
      .filter((k): k is typeof k & { score: number } => k.score !== null);

    if (kpiEntries.length === 0) return void res.json({ ok: true, fanned: 0 });

    await db.execute(sql`
      DELETE FROM employee_kpis
      WHERE user_id IN (SELECT id FROM users WHERE department_id = ${hrDeptId})
        AND year = ${Number(year)}
        AND period = 'quarterly'
        AND period_number = ${Number(quarter)}
        AND category = 'HR Department KPI'
    `);

    let count = 0;
    for (const user of userRows) {
      for (const kpi of kpiEntries) {
        const pct100 = +(kpi.score * 100).toFixed(1);
        const status = kpi.score >= 1.0 ? "ACHIEVED" : kpi.score >= 0.85 ? "ON_TRACK" : kpi.score >= 0.70 ? "AT_RISK" : "MISSED";
        const wt     = Math.round(kpi.weight * 100);
        const notes  = `Target: ${kpi.target}`;
        await db.execute(sql`
          INSERT INTO employee_kpis
            (user_id, title, category, unit, target, actual, weight, period, year, period_number, notes, status, created_at, updated_at)
          VALUES
            (${user.id}, ${kpi.name}, 'HR Department KPI', '%', 100, ${pct100},
             ${wt}, 'quarterly', ${Number(year)}, ${Number(quarter)},
             ${notes}, ${status}, NOW(), NOW())
        `);
        count++;
      }
    }

    res.json({ ok: true, fanned: count });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to fan out HR KPIs" }); }
});

router.post("/hr-ops/admin-reset-all", requireAuth, requireRole("SUPER_ADMIN"), requireHrAccess, async (req, res) => {
  const { confirm } = req.body as { confirm?: string };
  if (confirm !== "DELETE_ALL_HR_KPI_DATA") {
    return void res.status(400).json({ message: "Missing confirmation string" });
  }
  try {
    const [q, m, t, s] = await Promise.all([
      db.execute(sql`DELETE FROM hr_ops_quarterly`),
      db.execute(sql`DELETE FROM hr_ops_monthly`),
      db.execute(sql`DELETE FROM hr_ops_timesheet`),
      db.execute(sql`DELETE FROM hr_ops_setup`),
    ]);
    res.json({
      ok: true,
      deleted: {
        quarterly: (q as unknown as { rowCount: number }).rowCount,
        monthly: (m as unknown as { rowCount: number }).rowCount,
        timesheet: (t as unknown as { rowCount: number }).rowCount,
        setup: (s as unknown as { rowCount: number }).rowCount,
      },
    });
  } catch (err) { console.error(err); res.status(500).json({ message: "Reset failed" }); }
});

export default router;
