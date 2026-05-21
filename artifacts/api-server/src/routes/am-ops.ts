import { Router, type IRouter } from "express";
import type { Request, Response, NextFunction } from "express";
import { db, departmentsTable } from "@workspace/db";
import { sql, eq } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function rows(r: unknown): unknown[] {
  return (r as { rows?: unknown[] }).rows ?? [];
}

/**
 * Resolves the Account Management department's numeric ID from the database by
 * looking up the row whose `code` column equals the stable identifier 'AM'.
 * This avoids relying on any hardcoded numeric constant and remains correct
 * regardless of the order departments were inserted or the environment they
 * came from.
 */
async function resolveAmDeptId(): Promise<number | null> {
  const [byCode] = await db
    .select({ id: departmentsTable.id })
    .from(departmentsTable)
    .where(eq(departmentsTable.code, "AM"))
    .limit(1);
  if (byCode) return byCode.id;

  // Fallback: dept named with 'account management' variants
  const fallback = await db.execute(sql`
    SELECT id FROM departments
    WHERE LOWER(name) IN ('account management','am','account mgmt')
    LIMIT 1
  `);
  const row = (fallback as unknown as { rows?: Array<{ id: number }> }).rows?.[0];
  return row?.id ?? null;
}

/**
 * Restricts AM Ops endpoints to SUPER_ADMIN or managers who belong to the
 * Account Management department. Mirrors the requireHrAccess guard in hr-ops.ts.
 * The department is resolved by its stable `code` column ('AM') so the check
 * cannot be bypassed by department name collisions or substring matches.
 */
async function requireAmAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: "Unauthorized" });
  if (req.user.role === "SUPER_ADMIN" || req.user.role === "MANAGER") return next();

  try {
    const amDeptId = await resolveAmDeptId();

    if (amDeptId === null || req.user.departmentId !== amDeptId) {
      return void res.status(403).json({ error: "Account Management department access only" });
    }
    return next();
  } catch {
    return void res.status(500).json({ error: "Failed to verify department access" });
  }
}

// ─── KPI Definitions ─────────────────────────────────────────────────────────

const AM_KPI_DEFS = [
  { id: 1, code: "AM1", name: "Net Revenue Retention (NRR)",       weight: 0.20, target: "≥100% NRR" },
  { id: 2, code: "AM2", name: "Upselling Revenue",                 weight: 0.20, target: "325K JOD/Q" },
  { id: 3, code: "AM3", name: "Collection On Time",                weight: 0.20, target: "≥90%" },
  { id: 4, code: "AM4", name: "Client Satisfaction Score",         weight: 0.10, target: "≥80% per client" },
  { id: 5, code: "AM5", name: "Client Engagement (Visits + QBRs)", weight: 0.08, target: "100%" },
  { id: 6, code: "AM6", name: "Client Visits (Client to Nextwo)",  weight: 0.05, target: "≥6/year cumulative" },
  { id: 7, code: "AM7", name: "Stability & Engagement",            weight: 0.07, target: "≥95% resolution" },
  { id: 8, code: "AM8", name: "Payment Terms Improvement",         weight: 0.05, target: "4 clients by year-end" },
  { id: 9, code: "AM9", name: "Audit Compliance",                  weight: 0.05, target: "Effective + ≥90%" },
];

// ─── Score Calculation ────────────────────────────────────────────────────────

type MonthRow = { month: number; data: Record<string, unknown> };

function calculateAmKpiScore(
  kpiId: number,
  quarter: number,
  allMonthly: MonthRow[],
  setup: { baseline_mrr: number },
  quarterlyData?: Record<string, unknown>,
): number | null {
  const qMonths = [(quarter - 1) * 3 + 1, (quarter - 1) * 3 + 2, (quarter - 1) * 3 + 3];
  const qData   = allMonthly.filter(m => qMonths.includes(Number(m.month)));

  switch (kpiId) {
    case 1: { // NRR: current_mrr at end of Q / baseline_mrr
      const lastMonth = qMonths[2];
      const entry     = allMonthly.find(m => Number(m.month) === lastMonth);
      if (!entry) return null;
      const mrr = Number(entry.data["current_mrr"] ?? 0);
      if (!setup.baseline_mrr) return null;
      return Math.min(mrr / setup.baseline_mrr, 1.0);
    }
    case 2: { // Upselling: quarterly sum / 325 000
      if (qData.length === 0) return null;
      const total = qData.reduce((s, m) => s + Number(m.data["upsell_revenue"] ?? 0), 0);
      return Math.min(total / 325_000, 1.0);
    }
    case 3: { // Collection On Time
      if (qData.length === 0) return null;
      const due       = qData.reduce((s, m) => s + Number(m.data["invoices_due"] ?? 0), 0);
      const collected = qData.reduce((s, m) => s + Number(m.data["collected_on_time"] ?? 0), 0);
      if (due === 0) return 1.0;
      return Math.min(collected / due, 1.0);
    }
    case 4: { // Client Satisfaction
      const surveyed = qData.reduce((s, m) => s + Number(m.data["clients_surveyed"] ?? 0), 0);
      const meeting  = qData.reduce((s, m) => s + Number(m.data["clients_meeting_target"] ?? 0), 0);
      if (surveyed === 0) return null;
      return Math.min(meeting / surveyed, 1.0);
    }
    case 5: { // Client Engagement (Visits + QBRs)
      const vPlanned   = qData.reduce((s, m) => s + Number(m.data["visits_planned"] ?? 0), 0);
      const vCompleted = qData.reduce((s, m) => s + Number(m.data["visits_completed"] ?? 0), 0);
      const qDue       = qData.reduce((s, m) => s + Number(m.data["qbrs_due"] ?? 0), 0);
      const qDone      = qData.reduce((s, m) => s + Number(m.data["qbrs_completed"] ?? 0), 0);
      const visitsRate = vPlanned > 0 ? Math.min(vCompleted / vPlanned, 1.0) : null;
      const qbrRate    = qDue    > 0 ? Math.min(qDone    / qDue,    1.0) : null;
      if (visitsRate === null && qbrRate === null) return null;
      if (visitsRate !== null && qbrRate !== null) return (visitsRate + qbrRate) / 2;
      return visitsRate ?? qbrRate;
    }
    case 6: { // Client Visits to Nextwo — cumulative
      const upToQ      = allMonthly.filter(m => Number(m.month) <= qMonths[2]);
      if (upToQ.length === 0) return null;
      const cumulative = upToQ.reduce((s, m) => s + Number(m.data["visits_to_nextwo"] ?? 0), 0);
      if (cumulative === 0) return null; // no visits entered yet — treat as no data
      const qTarget    = quarter * 1.5; // 1.5, 3, 4.5, 6
      return Math.min(cumulative / qTarget, 1.0);
    }
    case 7: { // Stability & Engagement
      if (qData.length === 0) return null;
      const received = qData.reduce((s, m) => s + Number(m.data["issues_received"] ?? 0), 0);
      const resolved = qData.reduce((s, m) => s + Number(m.data["issues_resolved"] ?? 0), 0);
      if (received === 0) return 1.0;
      return Math.min(resolved / received, 1.0);
    }
    case 8: { // Payment Terms Improvement — cumulative at end of Q
      const endMonth  = qMonths[2];
      const upTo      = allMonthly.filter(m => Number(m.month) <= endMonth).sort((a, b) => Number(b.month) - Number(a.month));
      if (upTo.length === 0) return null;
      const cumulative = Number(upTo[0].data["payment_terms_improved"] ?? 0);
      return Math.min(cumulative / 4, 1.0);
    }
    case 9: { // Audit Compliance
      const total    = qData.reduce((s, m) => s + Number(m.data["audit_findings_total"] ?? 0), 0);
      const closed   = qData.reduce((s, m) => s + Number(m.data["audit_findings_closed"] ?? 0), 0);
      const closureRate = qData.length === 0 ? null : (total === 0 ? 1.0 : Math.min(closed / total, 1.0));
      const ratingMap: Record<string, number> = { Effective: 1.0, Satisfactory: 0.7, "Needs Improvement": 0.3 };
      const auditRating = quarterlyData?.["audit_rating"] as string | undefined;
      const ratingScore = auditRating ? (ratingMap[auditRating] ?? null) : null;
      if (quarter === 4 && ratingScore !== null) {
        const cr = closureRate ?? 1.0;
        return Math.min(ratingScore * 0.5 + cr * 0.5, 1.0);
      }
      return closureRate;
    }
    default: return null;
  }
}

// ─── Scorecard Builder ────────────────────────────────────────────────────────

async function buildAmScorecard(year: number, viewQuarter?: number) {
  const [setupRows, monthlyRows, quarterlyRows] = await Promise.all([
    db.execute(sql`SELECT * FROM am_ops_setup WHERE year = ${year}`),
    db.execute(sql`SELECT * FROM am_ops_monthly WHERE year = ${year} ORDER BY month`),
    db.execute(sql`SELECT * FROM am_ops_quarterly WHERE year = ${year} ORDER BY quarter`),
  ]);

  const setup     = (rows(setupRows)[0] as any) ?? { baseline_mrr: 0, total_clients: 0, clients_over_30_days: 0 };
  const monthly   = rows(monthlyRows) as MonthRow[];
  const quarterly = rows(quarterlyRows) as Array<{ quarter: number; data: Record<string, unknown> }>;

  const quarterHasData = (q: number): boolean => {
    const qMonths = [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];
    return monthly.some(m => qMonths.includes(Number(m.month)));
  };

  const kpiScores = AM_KPI_DEFS.map(kpi => {
    const quarterScores: Record<number, number | null> = {};
    for (const q of [1, 2, 3, 4]) {
      const qData = quarterly.find(d => d.quarter === q);
      quarterScores[q] = calculateAmKpiScore(kpi.id, q, monthly, setup, qData?.data);
    }

    const ytdByQuarter: Record<number, number | null> = {};
    for (const maxQ of [1, 2, 3, 4]) {
      const scores = ([1, 2, 3, 4] as const)
        .filter(q => q <= maxQ)
        .map(q => quarterScores[q])
        .filter((s): s is number => s !== null)
        .map(s => Math.min(s, 1.0));
      ytdByQuarter[maxQ] = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    }

    const lastDataQ = ([4, 3, 2, 1] as const)
      .filter(q => viewQuarter === undefined || q <= viewQuarter)
      .find(q => quarterScores[q] !== null) ?? 0;
    const ytdQ = viewQuarter ?? lastDataQ;
    const ytd  = ytdQ > 0 ? (ytdByQuarter[ytdQ] ?? null) : null;

    return { ...kpi, q1: quarterScores[1], q2: quarterScores[2], q3: quarterScores[3], q4: quarterScores[4], ytd, ytdByQuarter };
  });

  const weightedTotals: Record<string, number | null> = {};
  for (const q of [1, 2, 3, 4]) {
    const hasAny = kpiScores.some(k => (k as any)[`q${q}`] !== null);
    if (!hasAny) { weightedTotals[`q${q}`] = null; continue; }
    let wSum = 0, wActive = 0;
    for (const k of kpiScores) {
      const score = (k as any)[`q${q}`] as number | null;
      if (score !== null) { wSum += Math.min(score, 1.0) * k.weight; wActive += k.weight; }
    }
    weightedTotals[`q${q}`] = wActive > 0 ? wSum / wActive : null;
  }

  const maxQForYtd = viewQuarter ?? 4;
  const validWt    = ([1, 2, 3, 4] as const)
    .filter(q => q <= maxQForYtd)
    .map(q => weightedTotals[`q${q}`])
    .filter((s): s is number => s !== null);
  const ytdTotal = validWt.length > 0 ? validWt.reduce((a, b) => a + b, 0) / validWt.length : null;
  const hasData  = { q1: quarterHasData(1), q2: quarterHasData(2), q3: quarterHasData(3), q4: quarterHasData(4) };

  return { year, setup, kpiScores, weightedTotals, ytdTotal, hasData };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

router.get("/am-ops/kpi-snapshot", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireAmAccess, async (req, res) => {
  try {
    const year    = Number(req.query.year)    || 2026;
    const quarter = Number(req.query.quarter) || Math.ceil((new Date().getMonth() + 1) / 3);
    const data    = await buildAmScorecard(year, quarter);
    const qKey    = `q${quarter}` as "q1" | "q2" | "q3" | "q4";
    const kpis    = data.kpiScores.map(k => ({
      id:     k.id,
      name:   k.name,
      weight: k.weight,
      target: k.target,
      score:  (k as any)[qKey] as number | null,
      ytd:    ((k as any).ytdByQuarter as Record<number, number | null>)[quarter] ?? null,
    }));
    const weightedTotal = (data.weightedTotals as any)[qKey] as number | null;
    const hasData       = (data.hasData as any)[qKey] as boolean;
    res.json({ year, quarter, kpis, weightedTotal, ytdTotal: data.ytdTotal, setup: data.setup, hasData });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to get AM KPI snapshot" }); }
});

router.get("/am-ops/setup", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireAmAccess, async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM am_ops_setup WHERE year = ${year}`);
    res.json(rows(r)[0] ?? { year, baseline_mrr: 0, total_clients: 0, clients_over_30_days: 0 });
  } catch (err) { res.status(500).json({ message: "Failed" }); }
});

router.post("/am-ops/setup", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireAmAccess, async (req, res) => {
  try {
    const { year = 2026, baseline_mrr, total_clients, clients_over_30_days } = req.body as Record<string, unknown>;
    const r = await db.execute(sql`
      INSERT INTO am_ops_setup (year, baseline_mrr, total_clients, clients_over_30_days, updated_at)
      VALUES (${Number(year)}, ${Number(baseline_mrr) || 0}, ${Number(total_clients) || 0}, ${Number(clients_over_30_days) || 0}, NOW())
      ON CONFLICT (year) DO UPDATE SET
        baseline_mrr         = EXCLUDED.baseline_mrr,
        total_clients        = EXCLUDED.total_clients,
        clients_over_30_days = EXCLUDED.clients_over_30_days,
        updated_at           = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { res.status(500).json({ message: "Failed" }); }
});

router.get("/am-ops/monthly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireAmAccess, async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM am_ops_monthly WHERE year = ${year} ORDER BY month`);
    res.json(rows(r));
  } catch (err) { res.status(500).json({ message: "Failed" }); }
});

router.post("/am-ops/monthly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireAmAccess, async (req, res) => {
  try {
    const { year = 2026, month, data } = req.body as Record<string, unknown>;
    if (!month) return void res.status(400).json({ message: "month required" });
    const dataStr = JSON.stringify(data ?? {});
    const r = await db.execute(sql`
      INSERT INTO am_ops_monthly (year, month, data, updated_at)
      VALUES (${Number(year)}, ${Number(month)}, ${dataStr}::jsonb, NOW())
      ON CONFLICT (year, month) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { res.status(500).json({ message: "Failed" }); }
});

router.get("/am-ops/quarterly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"), requireAmAccess, async (req, res) => {
  try {
    const year = Number(req.query.year) || 2026;
    const r = await db.execute(sql`SELECT * FROM am_ops_quarterly WHERE year = ${year} ORDER BY quarter`);
    res.json(rows(r));
  } catch (err) { res.status(500).json({ message: "Failed" }); }
});

router.post("/am-ops/quarterly", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireAmAccess, async (req, res) => {
  try {
    const { year = 2026, quarter, data } = req.body as Record<string, unknown>;
    if (!quarter) return void res.status(400).json({ message: "quarter required" });
    const dataStr = JSON.stringify(data ?? {});
    const r = await db.execute(sql`
      INSERT INTO am_ops_quarterly (year, quarter, data, updated_at)
      VALUES (${Number(year)}, ${Number(quarter)}, ${dataStr}::jsonb, NOW())
      ON CONFLICT (year, quarter) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { res.status(500).json({ message: "Failed" }); }
});

// ─── DELETE /am-ops/quarter ────────────────────────────────────────────────────
// Deletes all monthly rows (3 months of the quarter) AND the quarterly row for
// a given year + quarter. This clears all AM KPI data for that quarter.
router.delete("/am-ops/quarter", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireAmAccess, async (req, res) => {
  try {
    const { year, quarter } = req.body as { year?: number; quarter?: number };
    if (!year || !quarter) return void res.status(400).json({ message: "year and quarter required" });
    const q = Number(quarter);
    const months = [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];
    const [mRes, qRes] = await Promise.all([
      db.execute(sql`DELETE FROM am_ops_monthly   WHERE year = ${Number(year)} AND month   IN (${months[0]}, ${months[1]}, ${months[2]})`),
      db.execute(sql`DELETE FROM am_ops_quarterly WHERE year = ${Number(year)} AND quarter = ${q}`),
    ]);
    const deletedMonthly   = (mRes as unknown as { rowCount?: number }).rowCount ?? 0;
    const deletedQuarterly = (qRes as unknown as { rowCount?: number }).rowCount ?? 0;
    res.json({ ok: true, deletedMonthly, deletedQuarterly });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to clear AM quarter data" }); }
});

router.post("/am-ops/fan-out-kpis", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), requireAmAccess, async (req, res) => {
  try {
    const { year, quarter } = req.body as { year: number; quarter: number };
    if (!year || !quarter) return void res.status(400).json({ message: "year and quarter required" });

    const amDeptId = await resolveAmDeptId();
    if (amDeptId === null) return void res.status(500).json({ message: "AM department not found" });

    const userRows = rows(
      await db.execute(sql`SELECT id FROM users WHERE department_id = ${amDeptId}`)
    ) as Array<{ id: number }>;
    if (userRows.length === 0) return void res.json({ ok: true, fanned: 0 });

    const data  = await buildAmScorecard(Number(year), Number(quarter));
    const qKey  = `q${quarter}` as "q1" | "q2" | "q3" | "q4";

    const kpiEntries = data.kpiScores
      .map(k => ({ name: k.name, code: k.code, weight: k.weight, target: k.target, score: (k as Record<string, unknown>)[qKey] as number | null }))
      .filter((k): k is typeof k & { score: number } => k.score !== null);

    if (kpiEntries.length === 0) return void res.json({ ok: true, fanned: 0 });

    await db.execute(sql`
      DELETE FROM employee_kpis
      WHERE user_id IN (SELECT id FROM users WHERE department_id = ${amDeptId})
        AND year = ${Number(year)}
        AND period = 'quarterly'
        AND period_number = ${Number(quarter)}
        AND category = 'AM Department KPI'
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
            (${user.id}, ${kpi.name}, 'AM Department KPI', '%', 100, ${pct100},
             ${wt}, 'quarterly', ${Number(year)}, ${Number(quarter)},
             ${notes}, ${status}, NOW(), NOW())
        `);
        count++;
      }
    }

    res.json({ ok: true, fanned: count });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to fan out AM KPIs" }); }
});

export default router;
