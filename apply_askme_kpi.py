#!/usr/bin/env python3
# ============================================================================
# Deploys 2 features to the Nextwo KPI portal:
#   1. Data-source badge  (HR dashboard shows: Live Odoo / Manual / Sync error)
#   2. KPI-aware "Ask Me"  (assistant can analyse retention + dept problems,
#                           negotiate, and propose ideas using live Odoo data)
#
# SAFE + IDEMPOTENT: each edit is skipped if already applied. If an anchor is
# not found it prints SKIP/❌ for that edit and changes nothing else.
#
# RUN in the Replit Shell:   python3 apply_askme_kpi.py
# Then republish.
# ============================================================================
import os, sys

# Find the repo root (the folder that contains artifacts/api-server).
CANDS = [".", "replitproject", "replitproject/replitproject"]
ROOT = next((c for c in CANDS if os.path.isfile(os.path.join(c, "artifacts/api-server/src/routes/openai.ts"))), None)
if not ROOT:
    print("❌ Could not locate artifacts/api-server. Run this from the project root."); sys.exit(1)
print(f"repo root: {os.path.abspath(ROOT)}\n")

def edit(relpath, marker, old, new, label):
    p = os.path.join(ROOT, relpath)
    if not os.path.isfile(p):
        print(f"❌ {label}: file missing ({relpath})"); return
    s = open(p, encoding="utf-8").read()
    if marker in s:
        print(f"✓  {label}: already applied — skipped"); return
    if old not in s:
        print(f"❌ {label}: ANCHOR NOT FOUND — tell Claude (nothing changed in this file)"); return
    open(p, "w", encoding="utf-8").write(s.replace(old, new, 1))
    print(f"✅ {label}: applied")

# ── 1. odoo.ts — per-branch retention function ──────────────────────────────
edit("artifacts/api-server/src/lib/odoo.ts", "getHrKpiByBranch",
"""  return { year, branchIds, asOf: today.toISOString(), quarters };
}""",
"""  return { year, branchIds, asOf: today.toISOString(), quarters };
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
  const today = new Date();
  let quarter = 1;
  for (const q of [1, 2, 3, 4]) { const [m1] = HR_KPI_QUARTERS[q]; if (new Date(Date.UTC(year, m1 - 1, 1)) <= today) quarter = q; }
  const [m1, m2] = HR_KPI_QUARTERS[quarter];
  const start = new Date(Date.UTC(year, m1 - 1, 1));
  const end = new Date(Date.UTC(year, m2, 0));

  type E = { join: Date | null; resign: Date | null; active: boolean; isManager: boolean };
  const byBranch = new Map<number, { name: string; emps: E[] }>();
  for (const r of rows) {
    if (!r.branch_id) continue;
    const [bid, bname] = r.branch_id;
    let resign = _d(r.resign_date);
    if (!resign && !r.active && r.write_date) resign = _d(String(r.write_date).slice(0, 10));
    const e: E = { join: _d(r.joining_date), resign, active: !!r.active, isManager: !!r.is_manager };
    if (!byBranch.has(bid)) byBranch.set(bid, { name: bname, emps: [] });
    byBranch.get(bid)!.emps.push(e);
  }
  const employedOn = (emps: E[], dt: Date) => emps.filter(e => e.join && e.join <= dt && (e.active || (e.resign && e.resign >= dt)));
  const leftInQ = (e: E) => !!(e.resign && e.resign >= start && e.resign <= end);

  const branches: HrKpiBranchRow[] = [];
  for (const [bid, b] of byBranch) {
    const existing = employedOn(b.emps, start).filter(e => e.join && e.join < start);
    const hr1 = _pct(existing.length, existing.filter(e => !leftInQ(e)).length);
    const lead = employedOn(b.emps, start).filter(e => e.isManager);
    const hr4 = _pct(lead.length, lead.filter(e => !leftInQ(e)).length);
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
}""",
"odoo.ts getHrKpiByBranch")

# ── 2a. hr-ops.ts — overlay source tracking ─────────────────────────────────
edit("artifacts/api-server/src/routes/hr-ops.ts", "let odooSource:",
"""  let odooOverlay: Record<number, Record<number, number | null>> | null = null;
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
    }
  } catch (err) {
    console.error("Odoo HR KPI overlay failed; using manual values", err);
    odooOverlay = null;
  }""",
"""  let odooOverlay: Record<number, Record<number, number | null>> | null = null;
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
  }""",
"hr-ops.ts overlay source")

# ── 2b. hr-ops.ts — expose fields on the scorecard ──────────────────────────
edit("artifacts/api-server/src/routes/hr-ops.ts", "odooSource, odooError, odooAsOf, odooCohort };",
"  return { year, setup, kpiScores, weightedTotals, ytdTotal, kpiDefs: KPI_DEFS, hasData };",
"  return { year, setup, kpiScores, weightedTotals, ytdTotal, kpiDefs: KPI_DEFS, hasData, odooSource, odooError, odooAsOf, odooCohort };",
"hr-ops.ts scorecard fields")

# ── 3a. openai.ts — import + KPI context builder ────────────────────────────
edit("artifacts/api-server/src/routes/openai.ts", "buildHrKpiContext",
"""import { requireAuth } from "../middlewares/auth";
import "../types";""",
"""import { requireAuth } from "../middlewares/auth";
import { odooConfigured, getHrKpiData, getHrKpiByBranch } from "../lib/odoo";
import "../types";

const HR_KPI_INTENT = /retention|\\bkpi\\b|probation|leadership|turnover|attrition|cohort|underperform|worst|problem|issue|hr1|hr2|hr4|existing employee|new employee|which (branch|client|department|team)|(department|team|branch).*(perform|doing|problem)/i;

async function buildHrKpiContext(year: number): Promise<string> {
  try {
    if (!(await odooConfigured())) return "";
    const overall = await getHrKpiData(year);
    const perBranch = await getHrKpiByBranch(year);
    const fmt = (v: number | null) => v == null ? "N/A" : `${v}%`;
    const qLines = overall.quarters
      .filter(q => q.cohortSize > 0 || q.existingEmployeeRetentionPct != null)
      .map(q => `  Q${q.quarter}: Existing(HR1) ${fmt(q.existingEmployeeRetentionPct)} | Post-Probation(HR2) ${fmt(q.newEmployeePostProbationRetentionPct)} | Leadership(HR4) ${fmt(q.leadershipRetentionPct)} | cohort ${q.cohortSize}`)
      .join("\\n");
    const bLines = perBranch.branches.slice(0, 30)
      .map(b => `  - ${b.branch}: cohort ${b.cohortSize}, Existing ${fmt(b.hr1)}, Post-Prob ${fmt(b.hr2)}, Leadership ${fmt(b.hr4)}`)
      .join("\\n");
    return `Overall client-cohort retention for ${year} (live from Odoo):
${qLines || "  (no data yet)"}

Per-client retention for Q${perBranch.quarter} (sorted worst Existing-retention first):
${bLines || "  (no branch data)"}

Targets: Existing Retention Q1>=97% / Q2>=95% / Q3>=92% / Q4>=90%; Post-Probation Q2>=95% / Q3>=92% / Q4>=90%; Leadership Retention 100%.
Definitions: HR1 = Existing Employee Retention, HR2 = New Employee (Post-Probation) Retention, HR4 = Leadership Retention. Cohort = client-deployed payroll staff (internal Nextwo/T2 entities excluded).`;
  } catch (err) {
    console.error("[Ask Me] KPI context failed", err);
    return "";
  }
}""",
"openai.ts KPI builder")

# ── 3b. openai.ts — compute kpiSection in the message handler ───────────────
edit("artifacts/api-server/src/routes/openai.ts", "let kpiSection = \"\";",
"""    const ctx = await buildChatContext(userId, convo.departmentId ?? null);

    // Primary escalation contact for this conversation's scoped department.""",
"""    const ctx = await buildChatContext(userId, convo.departmentId ?? null);

    let kpiSection = "";
    if (HR_KPI_INTENT.test(body.content) && (searchAll || /hr|human/i.test(scopedDeptName ?? ""))) {
      const kctx = await buildHrKpiContext(new Date().getFullYear());
      if (kctx) {
        kpiSection = `

═══ LIVE HR RETENTION KPIs — analyse, don't just quote policy ═══
${kctx}

When the user asks about retention, KPIs, branch/department performance, "what's the problem", or for ideas:
- Use the numbers above. Name which KPIs and which branches are BELOW target, with the actual figures.
- Briefly explain the likely drivers, then ask 1-2 sharp diagnostic questions back to narrow the cause (negotiate with the user).
- Propose 3-5 concrete, prioritised improvement ideas / a short action plan.
- Be a proactive HR advisor here. You MAY give analytical recommendations without a policy citation for performance/KPI questions (this overrides the "answer only from policy" rule for THIS topic). Still cite HR policies where they reinforce a recommendation.`;
      }
    }

    // Primary escalation contact for this conversation's scoped department.""",
"openai.ts kpiSection compute")

# ── 3c. openai.ts — inject kpiSection into the system prompt ─────────────────
edit("artifacts/api-server/src/routes/openai.ts", "${contactSection}\n${kpiSection}",
"""${contactSection}

═══ STRICT DEPARTMENT ISOLATION — NON-NEGOTIABLE ═══""",
"""${contactSection}
${kpiSection}

═══ STRICT DEPARTMENT ISOLATION — NON-NEGOTIABLE ═══""",
"openai.ts prompt injection")

# ── 4a. HR dashboard — interface fields + SourceBadge component ─────────────
edit("artifacts/portal/src/pages/hr-kpis/HRKpiDashboardPage.tsx", "function SourceBadge",
"""  setup: { cohort_size: number; leadership_count: number };
}""",
"""  setup: { cohort_size: number; leadership_count: number };
  odooSource?: "odoo" | "manual" | "error" | "unconfigured";
  odooError?: string | null;
  odooAsOf?: string | null;
  odooCohort?: number | null;
}

function SourceBadge({ scorecard }: { scorecard: ScorecardData }) {
  const src = scorecard.odooSource ?? "manual";
  const when = scorecard.odooAsOf ? new Date(scorecard.odooAsOf).toLocaleString() : null;
  const map: Record<string, { label: string; cls: string; title: string }> = {
    odoo:         { label: "● Live · Odoo",     cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30", title: when ? `HR1/HR2/HR4 from Odoo, as of ${when}` : "HR1/HR2/HR4 from Odoo" },
    manual:       { label: "● Manual entry",     cls: "bg-amber-500/15 text-amber-400 border-amber-500/30",       title: "Odoo not applied - showing manually-entered values" },
    unconfigured: { label: "● Manual (no Odoo)", cls: "bg-amber-500/15 text-amber-400 border-amber-500/30",       title: "Odoo integration not configured" },
    error:        { label: "● Sync error",       cls: "bg-rose-500/15 text-rose-400 border-rose-500/30",          title: scorecard.odooError ? `Odoo sync failed: ${scorecard.odooError}` : "Odoo sync failed - showing manual values" },
  };
  const b = map[src] ?? map.manual;
  return (
    <span title={b.title} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black border whitespace-nowrap ${b.cls}`}>
      {b.label}
    </span>
  );
}""",
"dashboard SourceBadge component")

# ── 4b. HR dashboard — render badge in header ───────────────────────────────
edit("artifacts/portal/src/pages/hr-kpis/HRKpiDashboardPage.tsx", "SourceBadge scorecard={scorecard}",
"""            Human Resources Operations · 7 KPIs · {year}
          </p>
        </div>""",
"""            Human Resources Operations · 7 KPIs · {year}
          </p>
          {scorecard && <div className="mt-2"><SourceBadge scorecard={scorecard} /></div>}
        </div>""",
"dashboard header badge")

# ── 4c. HR dashboard — Cohort Size tile uses live Odoo cohort ───────────────
edit("artifacts/portal/src/pages/hr-kpis/HRKpiDashboardPage.tsx", "scorecard.odooCohort ?? scorecard.setup.cohort_size",
'                  { label: "Cohort Size", val: scorecard.setup.cohort_size ? String(scorecard.setup.cohort_size) : "—",',
'                  { label: "Cohort Size", val: (scorecard.odooCohort ?? scorecard.setup.cohort_size) ? String(scorecard.odooCohort ?? scorecard.setup.cohort_size) : "—",',
"dashboard cohort tile")

print("\nDone. Now click Republish, then open the HR dashboard.")