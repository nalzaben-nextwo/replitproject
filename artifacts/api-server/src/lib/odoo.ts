import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { getIntegrationConfig, type IntegrationConfig } from "./integrationSettings";
import { buildAuthedJar, type CookieJar } from "./authentik";

let _cfg: IntegrationConfig | null = null;
let _jar: CookieJar | null = null;

async function ensureCfg(): Promise<IntegrationConfig> {
  _cfg = await getIntegrationConfig();
  return _cfg;
}
async function ensureJar(cfg: IntegrationConfig): Promise<CookieJar> {
  if (!_jar) _jar = await buildAuthedJar(cfg);
  return _jar;
}
export function resetOdooConnection(): void { _cfg = null; _jar = null; cachedUid = null; }

const dbName = () => _cfg?.odooDb ?? process.env.ODOO_DB ?? "";
const user = () => _cfg?.odooUser ?? process.env.ODOO_USER ?? "";
const password = () => _cfg?.odooPassword ?? process.env.ODOO_PASSWORD ?? "";

export async function odooConfigured(): Promise<boolean> {
  const cfg = await ensureCfg();
  return Boolean(cfg.odooUrl && cfg.odooDb && cfg.odooUser && cfg.odooPassword);
}

interface OdooRpcError {
  message?: string;
  data?: { message?: string };
}

async function rpc(service: string, method: string, args: unknown[]): Promise<unknown> {
  const cfg = await ensureCfg();
  const jar = await ensureJar(cfg);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const cookie = jar.header(new URL(cfg.odooUrl).host);
    if (cookie) headers["cookie"] = cookie;
  } catch { /* ignore */ }
  const res = await fetch(`${cfg.odooUrl}/jsonrpc`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: Date.now() }),
  });
  if (!res.ok) throw new Error(`Odoo HTTP ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: OdooRpcError };
  if (data.error) throw new Error(data.error.data?.message ?? data.error.message ?? "Odoo RPC error");
  return data.result;
}

let cachedUid: number | null = null;

export async function odooAuth(): Promise<number> {
  if (cachedUid) return cachedUid;
  await ensureCfg();
  const uid = (await rpc("common", "authenticate", [dbName(), user(), password(), {}])) as number | false;
  if (!uid) throw new Error("Odoo authentication failed - check ODOO_DB / ODOO_USER / ODOO_PASSWORD");
  cachedUid = uid;
  return uid;
}

export async function odooSearchRead<T = Record<string, unknown>>(
  model: string,
  domain: unknown[],
  fields: string[],
  extra: Record<string, unknown> = {},
): Promise<T[]> {
  const uid = await odooAuth();
  return (await rpc("object", "execute_kw", [
    dbName(), uid, password(), model, "search_read", [domain], { fields, ...extra },
  ])) as T[];
}

export async function odooCount(model: string, domain: unknown[]): Promise<number> {
  const uid = await odooAuth();
  return (await rpc("object", "execute_kw", [dbName(), uid, password(), model, "search_count", [domain]])) as number;
}

export interface OdooHrMetrics {
  headcount: number;
  newHires: number;
  departures: number;
  turnoverRatePct: number;
  attendanceRecords: number;
  workedHours: number;
  leaveCount: number;
  leaveDays: number;
  payslipCount: number;
  payslipDoneCount: number;
  payrollAvailable: boolean;
}

export async function runOdooHrSync(year: number, month: number): Promise<OdooHrMetrics> {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const end = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;

  const headcount = await odooCount("hr.employee", [["active", "=", true]]);
  const newHires = await odooCount("hr.employee", [["create_date", ">=", start], ["create_date", "<", end]]);
  const departures = await odooCount("hr.employee", [
    ["active", "=", false], ["write_date", ">=", start], ["write_date", "<", end],
  ]);

  const attendances = await odooSearchRead("hr.attendance",
    [["check_in", ">=", start], ["check_in", "<", end]], ["worked_hours"], { limit: 10000 });
  const workedHours = attendances.reduce((s, a) => s + (Number(a.worked_hours) || 0), 0);

  const leaves = await odooSearchRead("hr.leave",
    [["state", "=", "validate"], ["date_from", "<", end], ["date_to", ">=", start]],
    ["number_of_days"], { limit: 10000 });
  const leaveDays = leaves.reduce((s, l) => s + (Number(l.number_of_days) || 0), 0);

  let payslipCount = 0;
  let payslipDoneCount = 0;
  let payrollAvailable = true;
  try {
    const payslips = await odooSearchRead("hr.payslip",
      [["date_from", ">=", start], ["date_from", "<", end]], ["state"], { limit: 5000 });
    payslipCount = payslips.length;
    payslipDoneCount = payslips.filter((p) => p.state === "done").length;
  } catch {
    payrollAvailable = false;
  }

  const turnoverRatePct = headcount > 0 ? Math.round((departures / headcount) * 10000) / 100 : 0;

  const metrics: OdooHrMetrics = {
    headcount, newHires, departures, turnoverRatePct,
    attendanceRecords: attendances.length,
    workedHours: Math.round(workedHours * 100) / 100,
    leaveCount: leaves.length, leaveDays,
    payslipCount, payslipDoneCount, payrollAvailable,
  };

  await db.execute(sql`
    INSERT INTO odoo_hr_snapshots (year, month, metrics, synced_at)
    VALUES (${year}, ${month}, ${JSON.stringify(metrics)}::jsonb, NOW())
    ON CONFLICT (year, month)
    DO UPDATE SET metrics = EXCLUDED.metrics, synced_at = NOW()
  `);

  return metrics;
}

// ─── HR KPI retrieval (computed on this side from standard Odoo reads) ───
const HR_KPI_QUARTERS: Record<number, [number, number]> = { 1: [1, 3], 2: [4, 6], 3: [7, 9], 4: [10, 12] };
const INTERNAL_BRANCHES = ["Nextwo","T2 - Telecom","T2 - MOM","MOOLA","Serv By T2","شركة تطبيقات المنتجات لتقنية المعلومات","T2 - Hub","T2 - Holding"];

export interface HrKpiQuarter {
  quarter: number;
  cohortSize: number;
  existingEmployeeRetentionPct: number | null;
  newEmployeePostProbationRetentionPct: number | null;
  leadershipRetentionPct: number | null;
}

export interface HrKpiResult {
  year: number;
  branchIds: number[];
  asOf: string;
  quarters: HrKpiQuarter[];
}

export interface OdooBranch { id: number; name: string; clientCode: string | null; }

interface OdooEmpRow {
  id: number;
  joining_date: string | false;
  resign_date: string | false;
  active: boolean;
  is_manager: boolean;
  branch_id: [number, string] | false;
  write_date: string | false;
}

function _d(s: string | false): Date | null {
  if (!s) return null;
  const d = new Date(s + "T00:00:00Z");
  return Number.isNaN(d.getTime()) ? null : d;
}

function _pct(denom: number, retained: number): number | null {
  if (!denom) return null;
  return Math.round((retained / denom) * 1000) / 10;
}

// Employees whose departure is a company TERMINATION (not a voluntary resignation),
// read from the hr.resignation model (resignation_type = "termination"). Used to
// exclude terminations from retention KPIs (voluntary-retention basis).
async function getTerminatedEmployeeIds(): Promise<Set<number>> {
  try {
    const rows = await odooSearchRead<{ employee_id: [number, string] | false }>(
      "hr.resignation",
      [["resignation_type", "=", "termination"], ["state", "!=", "cancel"]],
      ["employee_id"],
      { limit: 20000 },
    );
    const s = new Set<number>();
    for (const r of rows) if (r.employee_id) s.add(r.employee_id[0]);
    return s;
  } catch (err) {
    console.error("getTerminatedEmployeeIds failed; counting all departures as resignations", err);
    return new Set<number>();
  }
}

export async function getClientBranches(): Promise<OdooBranch[]> {
  const rows = await odooSearchRead<{ id: number; name: string; client_code: string | false }>(
    "hr.branch", [["client_code", "!=", false]], ["name", "client_code"], { limit: 300 },
  );
  return rows.map((r) => ({ id: r.id, name: r.name, clientCode: r.client_code || null }));
}

export async function getHrKpiData(year: number, branchIds: number[] = []): Promise<HrKpiResult> {
  const domain: unknown[] = [["include_payroll", "=", "yes"]];
  if (branchIds.length) domain.push(["branch_id", "in", branchIds]);
  else { domain.push(["branch_id.client_code", "!=", false]); domain.push(["branch_id.name", "not in", INTERNAL_BRANCHES]); }
  domain.push(["branch_id.active", "=", true]); // exclude archived/closed client branches

  const rows = await odooSearchRead<OdooEmpRow>(
    "hr.employee", domain,
    ["joining_date", "resign_date", "active", "is_manager", "branch_id", "write_date"],
    { context: { active_test: false }, limit: 20000 },
  );

  const emps = rows.map((r) => {
    let resign = _d(r.resign_date);
    if (!resign && !r.active && r.write_date) resign = _d(String(r.write_date).slice(0, 10));
    return {
      id: r.id,
      join: _d(r.joining_date),
      resign,
      active: !!r.active,
      isManager: !!r.is_manager,
    };
  });

  const terminated = await getTerminatedEmployeeIds();
  const today = new Date();
  const quarters: HrKpiQuarter[] = [];
  for (const q of [1, 2, 3, 4]) {
    const [m1, m2] = HR_KPI_QUARTERS[q];
    const start = new Date(Date.UTC(year, m1 - 1, 1));
    const end = new Date(Date.UTC(year, m2, 0)); // last day of m2
    if (start > today) {
      quarters.push({ quarter: q, cohortSize: 0, existingEmployeeRetentionPct: null, newEmployeePostProbationRetentionPct: null, leadershipRetentionPct: null });
      continue;
    }
    const employedOn = (dt: Date) => emps.filter((e) => e.join && e.join <= dt && (e.active || (e.resign && e.resign >= dt)));
    const leftInQ = (e: { resign: Date | null }) => !!(e.resign && e.resign >= start && e.resign <= end);
    const leftTerminated = (e: { id: number; resign: Date | null }) => terminated.has(e.id) && leftInQ(e);

    const existing = employedOn(start).filter((e) => e.join && e.join < start);
    const hr1 = _pct(existing.filter((e) => !leftTerminated(e)).length, existing.filter((e) => !leftInQ(e)).length);

    const lead = employedOn(start).filter((e) => e.isManager);
    const hr4 = _pct(lead.filter((e) => !leftTerminated(e)).length, lead.filter((e) => !leftInQ(e)).length);

    let hr2: number | null = null;
    if (q !== 1) {
      const passed = emps.filter((e) => {
        if (!e.join) return false;
        const probEnd = new Date(Date.UTC(e.join.getUTCFullYear(), e.join.getUTCMonth() + 3, e.join.getUTCDate()));
        if (!(probEnd >= start && probEnd <= end)) return false;
        return !(e.resign && e.resign < probEnd);
      });
      hr2 = _pct(passed.length, passed.filter((e) => !(e.resign && e.resign <= end)).length);
    }

    quarters.push({
      quarter: q,
      cohortSize: existing.length,
      existingEmployeeRetentionPct: hr1,
      newEmployeePostProbationRetentionPct: hr2,
      leadershipRetentionPct: hr4,
    });
  }
  return { year, branchIds, asOf: today.toISOString(), quarters };
}

export interface HrKpiBranchRow {
  branchId: number; branch: string; cohortSize: number;
  hr1: number | null; hr2: number | null; hr4: number | null;
}

// Per-client-branch retention for the latest-started quarter — ONE Odoo read.
export async function getHrKpiByBranch(year: number): Promise<{ quarter: number; asOf: string; branches: HrKpiBranchRow[] }> {
  const domain: unknown[] = [
    ["include_payroll", "=", "yes"],
    ["branch_id.client_code", "!=", false],
    ["branch_id.name", "not in", INTERNAL_BRANCHES],
    ["branch_id.active", "=", true],
  ];
  const rows = await odooSearchRead<OdooEmpRow>(
    "hr.employee", domain,
    ["joining_date", "resign_date", "active", "is_manager", "branch_id", "write_date"],
    { context: { active_test: false }, limit: 20000 },
  );
  const terminated = await getTerminatedEmployeeIds();
  const today = new Date();
  let quarter = 1;
  for (const q of [1, 2, 3, 4]) { const [m1] = HR_KPI_QUARTERS[q]; if (new Date(Date.UTC(year, m1 - 1, 1)) <= today) quarter = q; }
  const [m1, m2] = HR_KPI_QUARTERS[quarter];
  const start = new Date(Date.UTC(year, m1 - 1, 1));
  const end = new Date(Date.UTC(year, m2, 0));

  type E = { id: number; join: Date | null; resign: Date | null; active: boolean; isManager: boolean };
  const byBranch = new Map<number, { name: string; emps: E[] }>();
  for (const r of rows) {
    if (!r.branch_id) continue;
    const [bid, bname] = r.branch_id;
    let resign = _d(r.resign_date);
    if (!resign && !r.active && r.write_date) resign = _d(String(r.write_date).slice(0, 10));
    const e: E = { id: r.id, join: _d(r.joining_date), resign, active: !!r.active, isManager: !!r.is_manager };
    if (!byBranch.has(bid)) byBranch.set(bid, { name: bname, emps: [] });
    byBranch.get(bid)!.emps.push(e);
  }
  const employedOn = (emps: E[], dt: Date) => emps.filter(e => e.join && e.join <= dt && (e.active || (e.resign && e.resign >= dt)));
  const leftInQ = (e: E) => !!(e.resign && e.resign >= start && e.resign <= end);
  const leftTerminated = (e: E) => terminated.has(e.id) && leftInQ(e); // company termination, removed from cohort

  const branches: HrKpiBranchRow[] = [];
  for (const [bid, b] of byBranch) {
    const existing = employedOn(b.emps, start).filter(e => e.join && e.join < start);
    const hr1 = _pct(existing.filter(e => !leftTerminated(e)).length, existing.filter(e => !leftInQ(e)).length);
    const lead = employedOn(b.emps, start).filter(e => e.isManager);
    const hr4 = _pct(lead.filter(e => !leftTerminated(e)).length, lead.filter(e => !leftInQ(e)).length);
    let hr2: number | null = null;
    if (quarter !== 1) {
      const passed = b.emps.filter(e => {
        if (!e.join) return false;
        const pe = new Date(Date.UTC(e.join.getUTCFullYear(), e.join.getUTCMonth() + 3, e.join.getUTCDate()));
        if (!(pe >= start && pe <= end)) return false;
        return !(e.resign && e.resign < pe);
      });
      hr2 = _pct(passed.length, passed.filter(e => !(e.resign && e.resign <= end)).length);
    }
    branches.push({ branchId: bid, branch: b.name, cohortSize: existing.length, hr1, hr2, hr4 });
  }
  branches.sort((a, b) => (a.hr1 ?? 101) - (b.hr1 ?? 101));
  return { quarter, asOf: today.toISOString(), branches };
}

// Joiners & Leavers report (per quarter, from Odoo)
export interface HeadcountPerson { id: number; name: string; branch: string; date: string; type?: "Resignation" | "Termination"; }
export interface HeadcountReport {
  year: number; quarter: number; scope: "cohort" | "all"; start: string; end: string; asOf: string;
  hires: HeadcountPerson[]; leavers: HeadcountPerson[];
  hiresCount: number; resignationsCount: number; terminationsCount: number; leftCount: number; net: number;
}

export async function getHeadcountReport(year: number, quarter: number, scope: "cohort" | "all", inPayroll = false): Promise<HeadcountReport> {
  const [m1, m2] = HR_KPI_QUARTERS[quarter] ?? [1, 3];
  const start    = `${year}-${String(m1).padStart(2, "0")}-01`;
  const endExcl  = m2 === 12 ? `${year + 1}-01-01` : `${year}-${String(m2 + 1).padStart(2, "0")}-01`;
  const endShown = new Date(Date.UTC(year, m2, 0)).toISOString().slice(0, 10);

  const cohort: unknown[] = scope === "all" ? [] : [
    ["include_payroll", "=", "yes"],
    ["branch_id.client_code", "!=", false],
    ["branch_id.name", "not in", INTERNAL_BRANCHES],
    ["branch_id.active", "=", true],
  ];
  const ctx = { context: { active_test: false }, limit: 20000 };

  type Row = { id: number; name: string; branch_id: [number, string] | false; joining_date?: string | false; resign_date?: string | false };
  // include_payroll is reliable for active employees (hires). For exited staff the
  // flag is wiped on resignation, so the leaver side approximates it by branch below.
  const payrollClause: unknown[] = inPayroll ? [["include_payroll", "=", "yes"]] : [];
  const hireRows = await odooSearchRead<Row>("hr.employee",
    [...cohort, ...payrollClause, ["joining_date", ">=", start], ["joining_date", "<", endExcl]],
    ["name", "branch_id", "joining_date"], ctx);
  // Leavers come from hr.resignation (expected_revealing_date = last working day).
  // hr.employee.resign_date is not reliably populated in this Odoo, so we read the
  // resignation workflow directly. resignation_type classifies Resignation vs Termination.
  type ResRow = { employee_id: [number, string] | false; branch_id: [number, string] | false; resignation_type: string; expected_revealing_date: string | false };
  const resRows = await odooSearchRead<ResRow>("hr.resignation",
    [["state", "!=", "cancel"], ["expected_revealing_date", ">=", start], ["expected_revealing_date", "<", endExcl]],
    ["employee_id", "branch_id", "resignation_type", "expected_revealing_date"], { limit: 20000 });

  // A leaver counts for the cohort if their resignation BRANCH is a client branch
  // (same client-branch criteria as the hire cohort). We key off the resignation
  // record's branch rather than the archived employee record, which often loses its
  // payroll/branch attributes on exit and would otherwise drop real cohort leavers.
  let cohortBranchIds: Set<number> | null = null;
  if (scope !== "all") {
    const cb = await odooSearchRead<{ id: number }>("hr.branch",
      [["client_code", "!=", false], ["name", "not in", INTERNAL_BRANCHES], ["active", "=", true]],
      ["id"], { limit: 1000 });
    cohortBranchIds = new Set(cb.map(b => b.id));
  }

  const hires = hireRows.filter(r => r.joining_date).map(r => ({
    id: r.id, name: r.name, branch: r.branch_id ? r.branch_id[1] : "-", date: String(r.joining_date),
  })).sort((a, b) => a.date.localeCompare(b.date));

  const seenLeaver = new Set<number>();
  const leavers = resRows
    .filter(r => r.employee_id && r.expected_revealing_date)
    .filter(r => !cohortBranchIds || (!!r.branch_id && cohortBranchIds.has((r.branch_id as [number, string])[0])))
    .filter(r => !inPayroll || (!!r.branch_id && !INTERNAL_BRANCHES.includes((r.branch_id as [number, string])[1])))
    .filter(r => { const eid = (r.employee_id as [number, string])[0]; if (seenLeaver.has(eid)) return false; seenLeaver.add(eid); return true; })
    .map(r => ({
      id: (r.employee_id as [number, string])[0],
      name: (r.employee_id as [number, string])[1],
      branch: r.branch_id ? r.branch_id[1] : "-",
      date: String(r.expected_revealing_date),
      type: (r.resignation_type === "termination" ? "Termination" : "Resignation") as "Termination" | "Resignation",
    })).sort((a, b) => a.date.localeCompare(b.date));

  const terminationsCount = leavers.filter(l => l.type === "Termination").length;
  return {
    year, quarter, scope, start, end: endShown, asOf: new Date().toISOString(),
    hires, leavers,
    hiresCount: hires.length, terminationsCount,
    resignationsCount: leavers.length - terminationsCount,
    leftCount: leavers.length, net: hires.length - leavers.length,
  };
}
