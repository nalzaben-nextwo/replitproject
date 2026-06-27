import { Router, type IRouter } from "express";
import type { Request, Response, NextFunction } from "express";
import { db, departmentsTable } from "@workspace/db";
import { sql, eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function rows(r: unknown): unknown[] { return (r as { rows?: unknown[] }).rows ?? []; }

export async function resolveSalesDeptId(): Promise<number | null> {
  const [byCode] = await db.select({ id: departmentsTable.id }).from(departmentsTable).where(eq(departmentsTable.code, "SALES")).limit(1);
  if (byCode) return byCode.id;
  const fallback = await db.execute(sql`SELECT id FROM departments WHERE LOWER(name) = 'sales' LIMIT 1`);
  return (fallback as unknown as { rows?: Array<{ id: number }> }).rows?.[0]?.id ?? null;
}

async function requireSalesAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: "Unauthorized" });
  if (req.user.role === "SUPER_ADMIN") return next();
  try {
    const salesDeptId = await resolveSalesDeptId();
    if (salesDeptId === null || req.user.departmentId !== salesDeptId) return void res.status(403).json({ error: "Sales department access only" });
    return next();
  } catch { return void res.status(500).json({ error: "Failed to verify department access" }); }
}

const SALES_KPI_DEFS = [
  { id: 1, code: "S1", name: "New Sales Revenue (ACV)", weight: 0.30, target: "Annual ACV 750,000 JOD" },
  { id: 2, code: "S2", name: "New Logos Acquired",      weight: 0.20, target: "6 logos / year (cumulative)" },
  { id: 3, code: "S3", name: "Average Deal Margin",     weight: 0.10, target: ">= 15%" },
  { id: 4, code: "S4", name: "T2 Qualified Meetings",   weight: 0.20, target: "6 / month (Mar-Dec)" },
  { id: 5, code: "S5", name: "Pipeline Health",         weight: 0.20, target: "Coverage >=3x, Opps >=15, Conv >=20%" },
];

const ACV_TARGET: Record<number, number>     = { 1: 0, 2: 112500, 3: 262500, 4: 375000 };
const LOGO_TARGET: Record<number, number>    = { 1: 0, 2: 1, 3: 3, 4: 6 };
const MEETING_TARGET: Record<number, number> = { 1: 6, 2: 18, 3: 18, 4: 18 };
const MARGIN_TARGET = 0.15, COVERAGE_TARGET = 3, OPPS_TARGET = 15, CONVERSION_TARGET = 0.20, CAP = 1.5;

type MonthRow = {
  month: number; acv_signed: number; employees_requested: number;
  logos_signed: number; logos_fintech: number; logos_enterprise: number; logos_semigov: number;
  deal_count: number; sum_margin_pct: number; t2_meetings: number;
  pipeline_acv: number; remaining_target: number; qualified_opps: number;
  proposals_cum: number; signed_from_proposals_cum: number;
};

function qMonthsOf(q: number) { return [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3]; }

function calculateSalesKpiScore(kpiId: number, quarter: number, allMonthly: MonthRow[]): number | null {
  const qms = qMonthsOf(quarter);
  const qData = allMonthly.filter(m => qms.includes(Number(m.month)));
  if (qData.length === 0) return null;
  const sum = <K extends keyof MonthRow>(k: K) => qData.reduce((s, m) => s + Number(m[k] ?? 0), 0);
  const lastInQ = [...qData].sort((a, b) => Number(b.month) - Number(a.month))[0];
  switch (kpiId) {
    case 1: { const v = sum("acv_signed"); const t = ACV_TARGET[quarter]; return t === 0 ? (v === 0 ? 1 : CAP) : Math.min(v / t, CAP); }
    case 2: {
      const upto = qms[qms.length - 1];
      const cum = allMonthly.filter(m => Number(m.month) <= upto).reduce((s, m) => s + Number(m.logos_signed ?? 0), 0);
      const t = LOGO_TARGET[quarter]; return t === 0 ? (cum === 0 ? 1 : CAP) : Math.min(cum / t, CAP);
    }
    case 3: { const deals = sum("deal_count"); if (!deals) return null; const avg = sum("sum_margin_pct") / deals; return Math.min((avg / 100) / MARGIN_TARGET, CAP); }
    case 4: { const v = sum("t2_meetings"); const t = MEETING_TARGET[quarter]; return t === 0 ? 1 : Math.min(v / t, CAP); }
    case 5: {
      const pa = Number(lastInQ.pipeline_acv ?? 0), opps = Number(lastInQ.qualified_opps ?? 0), prop = Number(lastInQ.proposals_cum ?? 0);
      if (!pa && !opps && !prop) return null;
      const rt = Number(lastInQ.remaining_target ?? 0);
      const coverageScore = Math.min((rt === 0 ? 1 : pa / rt) / COVERAGE_TARGET, CAP);
      const oppsScore = Math.min(opps / OPPS_TARGET, CAP);
      let convScore: number | null = null;
      if (quarter !== 1 && prop > 0) convScore = Math.min((Number(lastInQ.signed_from_proposals_cum ?? 0) / prop) / CONVERSION_TARGET, CAP);
      if (quarter === 1 || convScore === null) return coverageScore * 0.5 + oppsScore * 0.5;
      return coverageScore * 0.333 + oppsScore * 0.333 + convScore * 0.334;
    }
    default: return null;
  }
}

export async function buildSalesScorecard(year: number, viewQuarter?: number) {
  const [setupRows, monthlyRows] = await Promise.all([
    db.execute(sql`SELECT * FROM sales_ops_setup WHERE year = ${year}`),
    db.execute(sql`SELECT * FROM sales_ops_monthly WHERE year = ${year} ORDER BY month`),
  ]);
  const defaultSetup = { annual_acv_target: 750000, annual_employee_target: 60, annual_logo_target: 6, t2_monthly_meeting_target: 6 };
  const setup = (rows(setupRows)[0] as typeof defaultSetup) ?? defaultSetup;
  const monthly = rows(monthlyRows) as MonthRow[];
  const quarterHasData = (q: number) => { const qms = qMonthsOf(q); return monthly.some(m => qms.includes(Number(m.month))); };
  const kpiScores = SALES_KPI_DEFS.map(kpi => {
    const quarterScores: Record<number, number | null> = {};
    for (const q of [1, 2, 3, 4]) quarterScores[q] = quarterHasData(q) ? calculateSalesKpiScore(kpi.id, q, monthly) : null;
    const ytdByQuarter: Record<number, number | null> = {};
    for (const maxQ of [1, 2, 3, 4]) {
      const scores = ([1, 2, 3, 4] as const).filter(q => q <= maxQ).map(q => quarterScores[q]).filter((s): s is number => s !== null).map(s => Math.min(s, CAP));
      ytdByQuarter[maxQ] = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    }
    const lastDataQ = ([4, 3, 2, 1] as const).filter(q => viewQuarter === undefined || q <= viewQuarter).find(q => quarterScores[q] !== null) ?? 0;
    const ytdQ = viewQuarter ?? lastDataQ;
    const ytd = ytdQ > 0 ? (ytdByQuarter[ytdQ] ?? null) : null;
    return { ...kpi, q1: quarterScores[1], q2: quarterScores[2], q3: quarterScores[3], q4: quarterScores[4], ytd, ytdByQuarter };
  });
  const weightedTotals: Record<string, number | null> = {};
  for (const q of [1, 2, 3, 4]) {
    const hasAny = kpiScores.some(k => (k as any)[`q${q}`] !== null);
    if (!hasAny) { weightedTotals[`q${q}`] = null; continue; }
    let wSum = 0, wActive = 0;
    for (const k of kpiScores) { const score = (k as any)[`q${q}`] as number | null; if (score !== null) { wSum += Math.min(score, CAP) * k.weight; wActive += k.weight; } }
    weightedTotals[`q${q}`] = wActive > 0 ? wSum / wActive : null;
  }
  const ytdQ = viewQuarter ?? ([4, 3, 2, 1].find(q => weightedTotals[`q${q}`] !== null) ?? 0);
  return { year, setup, kpiDefs: SALES_KPI_DEFS, kpiScores, weightedTotals, ytd: ytdQ > 0 ? weightedTotals[`q${ytdQ}`] : null, ytdQ, quarterHasData: { 1: quarterHasData(1), 2: quarterHasData(2), 3: quarterHasData(3), 4: quarterHasData(4) } };
}

router.get("/sales-ops/scorecard", requireAuth, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const quarter = req.query.quarter ? Number(req.query.quarter) : undefined;
    res.json(await buildSalesScorecard(year, quarter));
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to build scorecard" }); }
});

router.get("/sales-ops/setup", requireAuth, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const r = await db.execute(sql`SELECT * FROM sales_ops_setup WHERE year = ${year}`);
    res.json(rows(r)[0] ?? null);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to fetch setup" }); }
});

router.put("/sales-ops/setup", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const year = Number(b.year ?? new Date().getFullYear());
    const r = await db.execute(sql`
      INSERT INTO sales_ops_setup (year, annual_acv_target, annual_employee_target, annual_logo_target, t2_monthly_meeting_target, updated_at)
      VALUES (${year}, ${Number(b.annual_acv_target ?? 750000)}, ${Number(b.annual_employee_target ?? 60)}, ${Number(b.annual_logo_target ?? 6)}, ${Number(b.t2_monthly_meeting_target ?? 6)}, NOW())
      ON CONFLICT (year) DO UPDATE SET annual_acv_target = EXCLUDED.annual_acv_target, annual_employee_target = EXCLUDED.annual_employee_target, annual_logo_target = EXCLUDED.annual_logo_target, t2_monthly_meeting_target = EXCLUDED.t2_monthly_meeting_target, updated_at = NOW()
      RETURNING *`);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to save setup" }); }
});

router.get("/sales-ops/monthly", requireAuth, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const r = await db.execute(sql`SELECT * FROM sales_ops_monthly WHERE year = ${year} ORDER BY month`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to fetch monthly data" }); }
});

async function upsertMonth(year: number, m: Record<string, unknown>) {
  const month = Number(m.month);
  if (!month || month < 1 || month > 12) return false;
  const n = (k: string) => Number(m[k] ?? 0);
  await db.execute(sql`
    INSERT INTO sales_ops_monthly (year, month, acv_signed, employees_requested, logos_signed, logos_fintech, logos_enterprise, logos_semigov, deal_count, sum_margin_pct, t2_meetings, pipeline_acv, remaining_target, qualified_opps, proposals_cum, signed_from_proposals_cum, updated_at)
    VALUES (${year}, ${month}, ${n("acv_signed")}, ${n("employees_requested")}, ${n("logos_signed")}, ${n("logos_fintech")}, ${n("logos_enterprise")}, ${n("logos_semigov")}, ${n("deal_count")}, ${n("sum_margin_pct")}, ${n("t2_meetings")}, ${n("pipeline_acv")}, ${n("remaining_target")}, ${n("qualified_opps")}, ${n("proposals_cum")}, ${n("signed_from_proposals_cum")}, NOW())
    ON CONFLICT (year, month) DO UPDATE SET acv_signed=EXCLUDED.acv_signed, employees_requested=EXCLUDED.employees_requested, logos_signed=EXCLUDED.logos_signed, logos_fintech=EXCLUDED.logos_fintech, logos_enterprise=EXCLUDED.logos_enterprise, logos_semigov=EXCLUDED.logos_semigov, deal_count=EXCLUDED.deal_count, sum_margin_pct=EXCLUDED.sum_margin_pct, t2_meetings=EXCLUDED.t2_meetings, pipeline_acv=EXCLUDED.pipeline_acv, remaining_target=EXCLUDED.remaining_target, qualified_opps=EXCLUDED.qualified_opps, proposals_cum=EXCLUDED.proposals_cum, signed_from_proposals_cum=EXCLUDED.signed_from_proposals_cum, updated_at=NOW()`);
  return true;
}

router.post("/sales-ops/monthly", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const ok = await upsertMonth(Number(b.year ?? new Date().getFullYear()), b);
    if (!ok) return void res.status(400).json({ error: "valid month (1-12) is required" });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to save monthly data" }); }
});

router.post("/sales-ops/import", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const b = req.body as { year?: unknown; months?: Array<Record<string, unknown>> };
    const year = Number(b.year ?? new Date().getFullYear());
    const months = Array.isArray(b.months) ? b.months : [];
    if (!months.length) return void res.status(400).json({ error: "months array is required" });
    let saved = 0;
    for (const m of months) { if (await upsertMonth(year, m)) saved++; }
    res.json({ ok: true, saved });
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to import monthly data" }); }
});

router.get("/sales-ops/pipeline", requireAuth, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const quarter = Number(req.query.quarter) || undefined;
    const r = quarter
      ? await db.execute(sql`SELECT * FROM sales_ops_pipeline WHERE year = ${year} AND quarter = ${quarter} ORDER BY id`)
      : await db.execute(sql`SELECT * FROM sales_ops_pipeline WHERE year = ${year} ORDER BY quarter, id`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to fetch pipeline" }); }
});

router.post("/sales-ops/pipeline", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    if (!b.quarter) return void res.status(400).json({ error: "quarter is required" });
    const r = await db.execute(sql`
      INSERT INTO sales_ops_pipeline (year, quarter, client_name, stage, deal_value, expected_close_date, owner, updated_at)
      VALUES (${Number(b.year ?? new Date().getFullYear())}, ${Number(b.quarter)}, ${String(b.client_name ?? "")}, ${String(b.stage ?? "Lead")}, ${Number(b.deal_value ?? 0)}, ${String(b.expected_close_date ?? "")}, ${String(b.owner ?? "")}, NOW())
      RETURNING *`);
    res.status(201).json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to create pipeline entry" }); }
});

router.put("/sales-ops/pipeline/:id", requireAuth, requireSalesAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const r = await db.execute(sql`
      UPDATE sales_ops_pipeline SET
        client_name = COALESCE(${b.client_name !== undefined ? String(b.client_name) : null}, client_name),
        stage = COALESCE(${b.stage !== undefined ? String(b.stage) : null}, stage),
        deal_value = COALESCE(${b.deal_value !== undefined ? Number(b.deal_value) : null}, deal_value),
        expected_close_date = COALESCE(${b.expected_close_date !== undefined ? String(b.expected_close_date) : null}, expected_close_date),
        owner = COALESCE(${b.owner !== undefined ? String(b.owner) : null}, owner), updated_at = NOW()
      WHERE id = ${id} RETURNING *`);
    const saved = rows(r)[0];
    if (!saved) return void res.status(404).json({ error: "Not found" });
    res.json(saved);
  } catch (err) { console.error(err); res.status(500).json({ error: "Failed to update pipeline entry" }); }
});

router.delete("/sales-ops/pipeline/:id", requireAuth, requireSalesAccess, async (req, res) => {
  try { await db.execute(sql`DELETE FROM sales_ops_pipeline WHERE id = ${Number(req.params.id)}`); res.json({ ok: true }); }
  catch (err) { console.error(err); res.status(500).json({ error: "Failed to delete pipeline entry" }); }
});

export default router;
