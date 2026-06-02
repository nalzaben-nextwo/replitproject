import { Router, type IRouter } from "express";
import type { Request, Response, NextFunction } from "express";
import { db, departmentsTable } from "@workspace/db";
import { sql, eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function rows(r: unknown): unknown[] {
  return (r as { rows?: unknown[] }).rows ?? [];
}

async function resolveSalesDeptId(): Promise<number | null> {
  const [byCode] = await db
    .select({ id: departmentsTable.id })
    .from(departmentsTable)
    .where(eq(departmentsTable.code, "SALES"))
    .limit(1);
  if (byCode) return byCode.id;

  const fallback = await db.execute(sql`
    SELECT id FROM departments
    WHERE LOWER(name) = 'sales'
    LIMIT 1
  `);
  const row = (fallback as unknown as { rows?: Array<{ id: number }> }).rows?.[0];
  return row?.id ?? null;
}

async function requireSalesAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: "Unauthorized" });
  if (req.user.role === "SUPER_ADMIN") return next();

  try {
    const salesDeptId = await resolveSalesDeptId();
    if (salesDeptId === null || req.user.departmentId !== salesDeptId) {
      return void res.status(403).json({ error: "Sales department access only" });
    }
    return next();
  } catch {
    return void res.status(500).json({ error: "Failed to verify department access" });
  }
}

// ─── KPI Definitions ─────────────────────────────────────────────────────────

const SALES_KPI_DEFS = [
  { id: 1, code: "S1", name: "Pipeline Coverage Ratio",          weight: 0.15, target: "≥3× quarterly target" },
  { id: 2, code: "S2", name: "Lead-to-Opportunity Conversion",   weight: 0.10, target: "≥25%" },
  { id: 3, code: "S3", name: "Opportunity-to-Win Conversion",    weight: 0.15, target: "≥30%" },
  { id: 4, code: "S4", name: "Average Deal Size",                weight: 0.10, target: "≥ baseline +5%" },
  { id: 5, code: "S5", name: "Sales Cycle Length",               weight: 0.10, target: "≤45 days" },
  { id: 6, code: "S6", name: "Quota Attainment",                 weight: 0.20, target: "100%" },
  { id: 7, code: "S7", name: "New Logo Acquisition",             weight: 0.10, target: "≥3 per quarter" },
  { id: 8, code: "S8", name: "Forecast Accuracy",                weight: 0.10, target: "±10% variance" },
];

// ─── Score Calculation ────────────────────────────────────────────────────────

type MonthRow = {
  month: number;
  new_leads: number;
  qualified_opportunities: number;
  pipeline_value: number;
  opportunities_won: number;
  opportunities_lost: number;
  closed_won_revenue: number;
  new_logos: number;
  forecast_revenue: number;
  avg_sales_cycle_days: number;
};

function qMonthsOf(q: number) { return [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3]; }

function calculateSalesKpiScore(
  kpiId: number,
  quarter: number,
  allMonthly: MonthRow[],
  setup: { q1_target: number; q2_target: number; q3_target: number; q4_target: number; baseline_deal_size: number },
): number | null {
  const qms = qMonthsOf(quarter);
  const qData = allMonthly.filter(m => qms.includes(Number(m.month)));
  if (qData.length === 0) return null;

  const sum = <K extends keyof MonthRow>(k: K) =>
    qData.reduce((s, m) => s + Number(m[k] ?? 0), 0);

  const qTargetKey = `q${quarter}_target` as keyof typeof setup;
  const qTarget = Number(setup[qTargetKey] ?? 0);

  switch (kpiId) {
    case 1: { // Pipeline Coverage ≥3× quarterly target
      if (!qTarget) return null;
      const pipeline = sum("pipeline_value");
      return Math.min(pipeline / (3 * qTarget), 1.0);
    }
    case 2: { // Lead-to-Opportunity Conversion ≥25%
      const leads = sum("new_leads");
      const opps  = sum("qualified_opportunities");
      if (!leads) return null;
      const rate = opps / leads;
      return Math.min(rate / 0.25, 1.0);
    }
    case 3: { // Opportunity-to-Win Conversion ≥30%
      const won  = sum("opportunities_won");
      const lost = sum("opportunities_lost");
      const total = won + lost;
      if (!total) return null;
      const rate = won / total;
      return Math.min(rate / 0.30, 1.0);
    }
    case 4: { // Avg Deal Size ≥ baseline * 1.05
      const won     = sum("opportunities_won");
      const revenue = sum("closed_won_revenue");
      if (!won || !setup.baseline_deal_size) return null;
      const avgDeal  = revenue / won;
      const target   = setup.baseline_deal_size * 1.05;
      return Math.min(avgDeal / target, 1.0);
    }
    case 5: { // Sales Cycle Length ≤45 days (lower = better)
      const validDays = qData.filter(m => Number(m.avg_sales_cycle_days) > 0);
      if (!validDays.length) return null;
      const avgCycle = validDays.reduce((s, m) => s + Number(m.avg_sales_cycle_days), 0) / validDays.length;
      return Math.min(45 / avgCycle, 1.0);
    }
    case 6: { // Quota Attainment: revenue / q_target
      if (!qTarget) return null;
      const revenue = sum("closed_won_revenue");
      return Math.min(revenue / qTarget, 1.0);
    }
    case 7: { // New Logo Acquisition ≥3 per quarter
      const logos = sum("new_logos");
      return Math.min(logos / 3, 1.0);
    }
    case 8: { // Forecast Accuracy ±10%
      const actual   = sum("closed_won_revenue");
      const forecast = sum("forecast_revenue");
      if (actual === 0) return null;
      const variancePct = Math.abs(forecast - actual) / actual;
      if (variancePct === 0) return 1.0;
      return Math.min(0.10 / variancePct, 1.0);
    }
    default: return null;
  }
}

// ─── Scorecard Builder ────────────────────────────────────────────────────────

async function buildSalesScorecard(year: number, viewQuarter?: number) {
  const [setupRows, monthlyRows] = await Promise.all([
    db.execute(sql`SELECT * FROM sales_ops_setup WHERE year = ${year}`),
    db.execute(sql`SELECT * FROM sales_ops_monthly WHERE year = ${year} ORDER BY month`),
  ]);

  const defaultSetup = { q1_target: 0, q2_target: 0, q3_target: 0, q4_target: 0,
    annual_target: 0, active_sales_reps: 0, baseline_deal_size: 0 };
  const setup   = (rows(setupRows)[0] as typeof defaultSetup) ?? defaultSetup;
  const monthly = rows(monthlyRows) as MonthRow[];

  const quarterHasData = (q: number) => {
    const qms = qMonthsOf(q);
    return monthly.some(m => qms.includes(Number(m.month)));
  };

  const kpiScores = SALES_KPI_DEFS.map(kpi => {
    const quarterScores: Record<number, number | null> = {};
    for (const q of [1, 2, 3, 4]) {
      quarterScores[q] = quarterHasData(q)
        ? calculateSalesKpiScore(kpi.id, q, monthly, setup)
        : null;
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

  const ytdQ = viewQuarter ?? ([4, 3, 2, 1].find(q => weightedTotals[`q${q}`] !== null) ?? 0);

  return {
    year, setup, kpiDefs: SALES_KPI_DEFS, kpiScores, weightedTotals,
    ytd: ytdQ > 0 ? weightedTotals[`q${ytdQ}`] : null,
    ytdQ,
    quarterHasData: { 1: quarterHasData(1), 2: quarterHasData(2), 3: quarterHasData(3), 4: quarterHasData(4) },
  };
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// GET /api/sales-ops/scorecard
router.get("/sales-ops/scorecard", requireAuth, async (req, res) => {
  try {
    const year    = Number(req.query.year)    || new Date().getFullYear();
    const quarter = req.query.quarter ? Number(req.query.quarter) : undefined;
    const scorecard = await buildSalesScorecard(year, quarter);
    res.json(scorecard);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to build scorecard" }); }
});

// GET /api/sales-ops/setup
router.get("/sales-ops/setup", requireAuth, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const r = await db.execute(sql`SELECT * FROM sales_ops_setup WHERE year = ${year}`);
    res.json(rows(r)[0] ?? null);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to fetch setup" }); }
});

// PUT /api/sales-ops/setup
router.put("/sales-ops/setup", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const { year = new Date().getFullYear(), annual_target, q1_target, q2_target, q3_target, q4_target,
            active_sales_reps, baseline_deal_size } = req.body as Record<string, unknown>;
    const r = await db.execute(sql`
      INSERT INTO sales_ops_setup (year, annual_target, q1_target, q2_target, q3_target, q4_target, active_sales_reps, baseline_deal_size, updated_at)
      VALUES (${Number(year)}, ${Number(annual_target ?? 0)}, ${Number(q1_target ?? 0)},
              ${Number(q2_target ?? 0)}, ${Number(q3_target ?? 0)}, ${Number(q4_target ?? 0)},
              ${Number(active_sales_reps ?? 0)}, ${Number(baseline_deal_size ?? 0)}, NOW())
      ON CONFLICT (year) DO UPDATE SET
        annual_target      = EXCLUDED.annual_target,
        q1_target          = EXCLUDED.q1_target,
        q2_target          = EXCLUDED.q2_target,
        q3_target          = EXCLUDED.q3_target,
        q4_target          = EXCLUDED.q4_target,
        active_sales_reps  = EXCLUDED.active_sales_reps,
        baseline_deal_size = EXCLUDED.baseline_deal_size,
        updated_at         = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to save setup" }); }
});

// GET /api/sales-ops/monthly
router.get("/sales-ops/monthly", requireAuth, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const r = await db.execute(sql`SELECT * FROM sales_ops_monthly WHERE year = ${year} ORDER BY month`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to fetch monthly data" }); }
});

// POST /api/sales-ops/monthly
router.post("/sales-ops/monthly", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const {
      year = new Date().getFullYear(), month,
      new_leads = 0, qualified_opportunities = 0, pipeline_value = 0,
      opportunities_won = 0, opportunities_lost = 0, closed_won_revenue = 0,
      new_logos = 0, forecast_revenue = 0, avg_sales_cycle_days = 0,
    } = req.body as Record<string, unknown>;
    if (!month) return void res.status(400).json({ error: "month is required" });
    const r = await db.execute(sql`
      INSERT INTO sales_ops_monthly
        (year, month, new_leads, qualified_opportunities, pipeline_value,
         opportunities_won, opportunities_lost, closed_won_revenue,
         new_logos, forecast_revenue, avg_sales_cycle_days, updated_at)
      VALUES (${Number(year)}, ${Number(month)}, ${Number(new_leads)},
              ${Number(qualified_opportunities)}, ${Number(pipeline_value)},
              ${Number(opportunities_won)}, ${Number(opportunities_lost)},
              ${Number(closed_won_revenue)}, ${Number(new_logos)},
              ${Number(forecast_revenue)}, ${Number(avg_sales_cycle_days)}, NOW())
      ON CONFLICT (year, month) DO UPDATE SET
        new_leads               = EXCLUDED.new_leads,
        qualified_opportunities = EXCLUDED.qualified_opportunities,
        pipeline_value          = EXCLUDED.pipeline_value,
        opportunities_won       = EXCLUDED.opportunities_won,
        opportunities_lost      = EXCLUDED.opportunities_lost,
        closed_won_revenue      = EXCLUDED.closed_won_revenue,
        new_logos               = EXCLUDED.new_logos,
        forecast_revenue        = EXCLUDED.forecast_revenue,
        avg_sales_cycle_days    = EXCLUDED.avg_sales_cycle_days,
        updated_at              = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to save monthly data" }); }
});

// GET /api/sales-ops/quarterly
router.get("/sales-ops/quarterly", requireAuth, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const r = await db.execute(sql`SELECT * FROM sales_ops_quarterly WHERE year = ${year} ORDER BY quarter, kpi_id`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to fetch quarterly data" }); }
});

// POST /api/sales-ops/quarterly
router.post("/sales-ops/quarterly", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const { year = new Date().getFullYear(), quarter, kpi_id, data = {} } = req.body as Record<string, unknown>;
    if (!quarter || !kpi_id) return void res.status(400).json({ error: "quarter and kpi_id are required" });
    const dataStr = JSON.stringify(data);
    const r = await db.execute(sql`
      INSERT INTO sales_ops_quarterly (year, quarter, kpi_id, data, updated_at)
      VALUES (${Number(year)}, ${Number(quarter)}, ${Number(kpi_id)}, ${dataStr}::jsonb, NOW())
      ON CONFLICT (year, quarter, kpi_id) DO UPDATE SET
        data = EXCLUDED.data, updated_at = NOW()
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to save quarterly data" }); }
});

// GET /api/sales-ops/pipeline
router.get("/sales-ops/pipeline", requireAuth, async (req, res) => {
  try {
    const year    = Number(req.query.year)    || new Date().getFullYear();
    const quarter = Number(req.query.quarter) || undefined;
    const r = quarter
      ? await db.execute(sql`SELECT * FROM sales_ops_pipeline WHERE year = ${year} AND quarter = ${quarter} ORDER BY id`)
      : await db.execute(sql`SELECT * FROM sales_ops_pipeline WHERE year = ${year} ORDER BY quarter, id`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to fetch pipeline" }); }
});

// POST /api/sales-ops/pipeline
router.post("/sales-ops/pipeline", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const { year = new Date().getFullYear(), quarter, client_name = "", stage = "Lead",
            deal_value = 0, expected_close_date = "", owner = "" } = req.body as Record<string, unknown>;
    if (!quarter) return void res.status(400).json({ error: "quarter is required" });
    const r = await db.execute(sql`
      INSERT INTO sales_ops_pipeline (year, quarter, client_name, stage, deal_value, expected_close_date, owner, updated_at)
      VALUES (${Number(year)}, ${Number(quarter)}, ${String(client_name)}, ${String(stage)},
              ${Number(deal_value)}, ${String(expected_close_date)}, ${String(owner)}, NOW())
      RETURNING *
    `);
    res.status(201).json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to create pipeline entry" }); }
});

// PUT /api/sales-ops/pipeline/:id
router.put("/sales-ops/pipeline/:id", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { client_name, stage, deal_value, expected_close_date, owner } = req.body as Record<string, unknown>;
    const r = await db.execute(sql`
      UPDATE sales_ops_pipeline SET
        client_name         = COALESCE(${client_name !== undefined ? String(client_name) : null}, client_name),
        stage               = COALESCE(${stage       !== undefined ? String(stage)       : null}, stage),
        deal_value          = COALESCE(${deal_value  !== undefined ? Number(deal_value)  : null}, deal_value),
        expected_close_date = COALESCE(${expected_close_date !== undefined ? String(expected_close_date) : null}, expected_close_date),
        owner               = COALESCE(${owner       !== undefined ? String(owner)       : null}, owner),
        updated_at          = NOW()
      WHERE id = ${id}
      RETURNING *
    `);
    const saved = rows(r)[0];
    if (!saved) return void res.status(404).json({ error: "Not found" });
    res.json(saved);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to update pipeline entry" }); }
});

// DELETE /api/sales-ops/pipeline/:id
router.delete("/sales-ops/pipeline/:id", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.execute(sql`DELETE FROM sales_ops_pipeline WHERE id = ${id}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to delete pipeline entry" }); }
});

export default router;
