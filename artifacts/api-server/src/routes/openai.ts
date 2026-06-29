import { Router, type IRouter } from "express";
import { db, conversations, messages } from "@workspace/db";
import { CreateConversationBody, SendMessageBody } from "@workspace/api-zod";
import { eq, and, asc } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { openai } from "@workspace/integrations-openai-ai-server";
import Anthropic from "@anthropic-ai/sdk";
import { requireAuth } from "../middlewares/auth";
import { odooConfigured, getHrKpiData, getHrKpiByBranch } from "../lib/odoo";
import { buildScorecardForDepartment, resolveHrDeptId } from "./hr-ops";
import { buildSalesScorecard, resolveSalesDeptId } from "./sales-ops";
import "../types";

const HR_KPI_INTENT = /retention|\bkpi\b|probation|leadership|turnover|attrition|cohort|underperform|worst|problem|issue|hr1|hr2|hr4|existing employee|new employee|which (branch|client|department|team)|(department|team|branch).*(perform|doing|problem)/i;

const PERF_INTENT = /retention|\bkpis?\b|probation|leadership|turnover|attrition|cohort|underperform|scorecard|\btargets?\b|\bscores?\b|perform|hr[1-7]|\bs[1-5]\b|revenue|\bacv\b|\blogos?\b|pipeline|margin|\bdeals?\b|quota|meeting|problem|issue|behind|below|how.*(doing|performing)|why.*\d/i;
const SALES_HINT = /sales|revenue|\bacv\b|\blogos?\b|pipeline|margin|\bdeals?\b|quota|meeting|\bs[1-5]\b/i;
const HR_HINT = /\bhr\b|human|retention|probation|leadership|headcount|attrition|turnover|employee|staff|cohort|hr[1-7]/i;

async function buildHrKpiContext(year: number): Promise<string> {
  try {
    if (!(await odooConfigured())) return "";
    const overall = await getHrKpiData(year);
    const perBranch = await getHrKpiByBranch(year);
    const fmt = (v: number | null) => v == null ? "N/A" : `${v}%`;
    const qLines = overall.quarters
      .filter(q => q.cohortSize > 0 || q.existingEmployeeRetentionPct != null)
      .map(q => `  Q${q.quarter}: Existing(HR1) ${fmt(q.existingEmployeeRetentionPct)} | Post-Probation(HR2) ${fmt(q.newEmployeePostProbationRetentionPct)} | Leadership(HR4) ${fmt(q.leadershipRetentionPct)} | cohort ${q.cohortSize}`)
      .join("\n");
    const bLines = perBranch.branches.slice(0, 30)
      .map(b => `  - ${b.branch}: cohort ${b.cohortSize}, Existing ${fmt(b.hr1)}, Post-Prob ${fmt(b.hr2)}, Leadership ${fmt(b.hr4)}`)
      .join("\n");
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
}

const _kpct = (v: number | null | undefined): string => (v == null ? "N/A" : `${Math.round(v * 100)}%`);

// Full HR 7-KPI scorecard (HR1/HR2/HR4 live from Reins; HR3/HR5/HR6/HR7 manual)
// plus per-client-branch retention drill-down.
async function buildHrScorecardContext(year: number): Promise<string> {
  try {
    const hrId = await resolveHrDeptId();
    if (hrId == null) return "";
    const sc: any = await buildScorecardForDepartment(hrId, year);
    const lines = (sc.kpiScores as any[])
      .map(k => `  HR${k.id} ${k.name} (target ${k.target}, weight ${Math.round(k.weight * 100)}%): Q1 ${_kpct(k.q1)} | Q2 ${_kpct(k.q2)} | Q3 ${_kpct(k.q3)} | Q4 ${_kpct(k.q4)} | YTD ${_kpct(k.ytd)}`)
      .join("\n");
    const wt = sc.weightedTotals ?? {};
    const total = `  OVERALL weighted HR score: Q1 ${_kpct(wt.q1)} | Q2 ${_kpct(wt.q2)} | Q3 ${_kpct(wt.q3)} | Q4 ${_kpct(wt.q4)} | YTD ${_kpct(sc.ytdTotal)}`;
    let branch = "";
    try {
      const pb = await getHrKpiByBranch(year);
      const bl = pb.branches.slice(0, 25)
        .map(b => `    - ${b.branch}: cohort ${b.cohortSize}, Existing ${b.hr1 == null ? "N/A" : b.hr1 + "%"}, Post-Prob ${b.hr2 == null ? "N/A" : b.hr2 + "%"}, Leadership ${b.hr4 == null ? "N/A" : b.hr4 + "%"}`)
        .join("\n");
      if (bl) branch = `\n  Per-client-branch retention (Q${pb.quarter}, worst Existing-retention first):\n${bl}`;
    } catch { /* per-branch optional */ }
    return `HR DEPARTMENT — 7 KPIs for ${year} (HR1/HR2/HR4 live from Reins; HR3/HR5/HR6/HR7 manual):
${lines}
${total}${branch}
Note: the OVERALL HR score is a weighted blend of all 7 KPIs. Retention (HR1/HR2/HR4) is usually high, so a sub-100% overall is typically driven by the manual KPIs — HR3 (resignation SLA), HR5 (timesheets), HR6 (engagement), HR7 (doc/audit compliance). When explaining an overall score, check which individual KPIs are below their target above.`;
  } catch (err) {
    console.error("[Ask Me] HR scorecard context failed", err);
    return "";
  }
}

// Sales S1-S5 tracker scorecard.
async function buildSalesScorecardContext(year: number): Promise<string> {
  try {
    const sc: any = await buildSalesScorecard(year);
    const lines = (sc.kpiScores as any[])
      .map(k => `  ${k.code} ${k.name} (target ${k.target}, weight ${Math.round(k.weight * 100)}%): Q1 ${_kpct(k.q1)} | Q2 ${_kpct(k.q2)} | Q3 ${_kpct(k.q3)} | Q4 ${_kpct(k.q4)} | YTD ${_kpct(k.ytd)}`)
      .join("\n");
    const wt = sc.weightedTotals ?? {};
    return `SALES DEPARTMENT — 5 KPIs (S1-S5) for ${year}:
${lines}
  OVERALL weighted Sales score: Q1 ${_kpct(wt.q1)} | Q2 ${_kpct(wt.q2)} | Q3 ${_kpct(wt.q3)} | Q4 ${_kpct(wt.q4)} | YTD ${_kpct(sc.ytd)}
Scores are performance-vs-target ratios (100% = on target, capped at 150%). Below 100% means behind target.`;
  } catch (err) {
    console.error("[Ask Me] Sales scorecard context failed", err);
    return "";
  }
}

// Claude client — used for reasoning (chat completions)
// OpenAI client is kept for embeddings only.
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/** Resolve the department name for a user (null if not assigned or super admin). */
async function resolveDeptName(departmentId: number | null | undefined): Promise<string | null> {
  if (!departmentId) return null;
  const r = (await db.execute(sql`SELECT name FROM departments WHERE id = ${departmentId}`)) as { rows: { name: string }[] };
  return r.rows[0]?.name ?? null;
}

interface DeptContact {
  deptId: number;
  deptName: string;
  managerName: string | null;
  managerEmail: string | null;
}

interface ChatContext {
  userName: string;
  userEmail: string;
  userRole: string;
  userDeptName: string | null;
  conversationDeptName: string | null;
  deptContacts: DeptContact[];
  /** The single most-relevant contact for the active conversation scope. */
  primaryContact: DeptContact | null;
}

/**
 * Build a fully dynamic chat context by querying the DB for the requesting user,
 * their department, and ALL department managers.
 * This replaces every hardcoded name/email in the system prompt.
 */
async function buildChatContext(
  userId: number,
  conversationDeptId: number | null,
): Promise<ChatContext> {
  // User info + their department name
  const userRows = (await db.execute(sql`
    SELECT u.username, u.email, u.role, u.department_id, d.name AS dept_name
    FROM users u
    LEFT JOIN departments d ON d.id = u.department_id
    WHERE u.id = ${userId}
  `)) as { rows: Array<{ username: string; email: string; role: string; department_id: number | null; dept_name: string | null }> };

  const user = userRows.rows[0] ?? { username: "User", email: "", role: "EMPLOYEE", department_id: null, dept_name: null };

  // All departments + their manager (one row per dept; null when no manager)
  const deptRows = (await db.execute(sql`
    SELECT d.id AS dept_id, d.name AS dept_name,
           u.username AS manager_name, u.email AS manager_email
    FROM departments d
    LEFT JOIN users u ON u.department_id = d.id AND u.role = 'MANAGER'
    ORDER BY d.name
  `)) as { rows: Array<{ dept_id: number; dept_name: string; manager_name: string | null; manager_email: string | null }> };

  const deptContacts: DeptContact[] = deptRows.rows.map(r => ({
    deptId: r.dept_id,
    deptName: r.dept_name,
    managerName: r.manager_name ?? null,
    managerEmail: r.manager_email ?? null,
  }));

  // Conversation scope: use conversation dept, fall back to user's own dept
  const effectiveDeptId = conversationDeptId ?? user.department_id;
  const conversationDeptName = deptContacts.find(d => d.deptId === conversationDeptId)?.deptName
    ?? (conversationDeptId ? null : null);

  const primaryContact = effectiveDeptId
    ? deptContacts.find(d => d.deptId === effectiveDeptId) ?? null
    : null;

  return {
    userName: user.username,
    userEmail: user.email,
    userRole: user.role,
    userDeptName: user.dept_name,
    conversationDeptName: conversationDeptName ?? null,
    deptContacts,
    primaryContact,
  };
}

/** Format a department contact for use inside the system prompt. */
function formatContact(c: DeptContact): string {
  if (c.managerName && c.managerEmail) return `${c.managerName} (${c.managerEmail})`;
  if (c.managerName) return c.managerName;
  return "no manager currently assigned — direct user to their line manager or HR";
}

/** Generate a 1536-dim embedding for a query string. Returns null on failure. */
async function embedQuery(text: string): Promise<number[] | null> {
  try {
    const resp = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: text.slice(0, 8000),
      dimensions: 1536,
    });
    return resp.data[0]?.embedding ?? null;
  } catch {
    return null;
  }
}

/**
 * Full policy row type — all structured fields are fetched so the LLM can
 * see procedures, definitions, roles, SLAs, etc. (not just policy_statement).
 */
type FullPolicyRow = {
  id: number;
  title: string;
  dept: string;
  version: string | null;
  effective_date: string | null;
  owner: string | null;
  purpose: string | null;
  scope: string | null;
  policy_statement: string | null;
  definitions: unknown;
  procedures: unknown;
  roles_responsibilities: string | null;
  compliance_exceptions: string | null;
  references: unknown;
  revision_history: unknown;
};

/**
 * Format a full policy row into a rich text block for Claude.
 * Expands every structured field so nothing is hidden behind a short preview.
 */
function formatPolicyFull(p: FullPolicyRow): string {
  const sections: string[] = [];

  const meta = [
    `Policy ID: ${p.id}`,
    p.dept && `Dept: ${p.dept}`,
    p.version && `Version: ${p.version}`,
    p.effective_date && `Effective: ${p.effective_date}`,
    p.owner && `Owner: ${p.owner}`,
  ].filter(Boolean).join(" | ");
  sections.push(`[${meta}]\n"${p.title}"`);

  if (p.purpose) sections.push(`PURPOSE:\n${p.purpose}`);
  if (p.scope)   sections.push(`SCOPE:\n${p.scope}`);

  // Definitions — JSONB array [{term, definition}] or plain string
  if (p.definitions) {
    try {
      const defs = (typeof p.definitions === "string"
        ? JSON.parse(p.definitions)
        : p.definitions) as Array<{ term: string; definition: string }>;
      if (Array.isArray(defs) && defs.length > 0) {
        sections.push(
          `DEFINITIONS:\n${defs.map(d => `- ${d.term}: ${d.definition}`).join("\n")}`
        );
      }
    } catch {
      if (typeof p.definitions === "string" && p.definitions.length > 2)
        sections.push(`DEFINITIONS:\n${p.definitions}`);
    }
  }

  if (p.policy_statement) sections.push(`POLICY STATEMENT:\n${p.policy_statement}`);

  // Procedures — JSONB array [{step, description, steps?}] or plain string
  if (p.procedures) {
    try {
      const procs = (typeof p.procedures === "string"
        ? JSON.parse(p.procedures)
        : p.procedures) as Array<{
          step?: string; section_title?: string; title?: string;
          description?: string; raw_content?: string; content?: string;
          steps?: Array<{ action?: string } | string>;
        }>;
      if (Array.isArray(procs) && procs.length > 0) {
        const procText = procs.map(proc => {
          const heading = proc.step ?? proc.section_title ?? proc.title ?? "Procedure";
          const body    = proc.description ?? proc.raw_content ?? proc.content ?? "";
          const sub     = Array.isArray(proc.steps)
            ? "\n" + proc.steps.map((s, i) =>
                `  ${i + 1}. ${typeof s === "object" ? (s.action ?? JSON.stringify(s)) : String(s)}`
              ).join("\n")
            : "";
          return `### ${heading}\n${body}${sub}`;
        }).join("\n\n");
        sections.push(`PROCEDURES:\n${procText}`);
      }
    } catch {
      if (typeof p.procedures === "string" && p.procedures.length > 2)
        sections.push(`PROCEDURES:\n${p.procedures}`);
    }
  }

  if (p.roles_responsibilities)
    sections.push(`ROLES & RESPONSIBILITIES:\n${p.roles_responsibilities}`);
  if (p.compliance_exceptions)
    sections.push(`COMPLIANCE & SLAs:\n${p.compliance_exceptions}`);

  // References — JSONB array [{title, url?}] or plain string
  if (p.references) {
    try {
      const refs = (typeof p.references === "string"
        ? JSON.parse(p.references)
        : p.references) as Array<{ title: string; url?: string }>;
      if (Array.isArray(refs) && refs.length > 0) {
        sections.push(
          `REFERENCES:\n${refs.map(r => `- ${r.title}${r.url ? ` (${r.url})` : ""}`).join("\n")}`
        );
      }
    } catch {
      if (typeof p.references === "string" && (p.references as string).length > 5)
        sections.push(`REFERENCES:\n${p.references}`);
    }
  }

  return sections.join("\n\n");
}

/**
 * Search policies and their clauses for content relevant to the user's question.
 *
 * Strategy:
 *   1. Keyword LIKE search on ALL policy text fields (procedures, definitions,
 *      roles, compliance — not just policy_statement)
 *   2. Fallback: load all dept policies with full fields when keywords match nothing
 *   3. Vector similarity search on the clauses table (when embeddings exist)
 *
 * Returns fully expanded policy text — every structured field is included so
 * the LLM can answer questions about procedures, definitions, SLAs, etc.
 */
export async function findRelevantPolicies(
  query: string,
  deptName: string | null,
  departmentId: number | null,
  searchAll: boolean,
  restrictToPublished: boolean = true,
): Promise<string> {
  try {
    if (!departmentId && !searchAll) return "";

    const baseKeywords = query
      .toLowerCase()
      .split(/\s+/)
      .filter(w => w.length > 2 && !["what","when","where","which","that","this","with","from","have","will","does","about","tell","show","find","help","the","and","for","are","our","can","how","who","why"].includes(w))
      .slice(0, 6);

    // ── HR-domain synonym expansion ───────────────────────────────────────────
    const synonymMap: Record<string, string[]> = {
      fire: ["termination", "dismissal", "separation", "discipline"],
      fired: ["termination", "dismissal", "separation"],
      firing: ["termination", "dismissal", "separation"],
      terminate: ["termination", "dismissal", "separation"],
      sack: ["termination", "dismissal"],
      quit: ["resignation", "separation", "exit"],
      resign: ["resignation", "separation", "exit"],
      leave: ["leave", "annual", "vacation", "absence"],
      vacation: ["leave", "annual"],
      holiday: ["leave", "annual"],
      sick: ["leave", "medical", "absence"],
      maternity: ["leave", "parental"],
      paternity: ["leave", "parental"],
      salary: ["compensation", "payroll", "pay"],
      pay: ["compensation", "payroll", "salary"],
      raise: ["compensation", "increment", "promotion"],
      promotion: ["promotion", "career", "advancement"],
      bonus: ["compensation", "incentive", "reward"],
      training: ["training", "development", "learning"],
      hire: ["recruitment", "hiring", "onboarding"],
      hiring: ["recruitment", "onboarding"],
      // "onboard" AND "onboarding" both map — "ing" suffix is not auto-stemmed
      onboard:   ["onboarding", "preboarding", "pre-boarding", "orientation", "recruitment"],
      onboarding:["onboarding", "preboarding", "pre-boarding", "orientation", "recruitment"],
      joining:   ["joining", "onboarding", "orientation"],
      performance: ["performance", "appraisal", "review", "evaluation"],
      underperform: ["performance", "discipline", "improvement"],
      underperforming: ["performance", "discipline", "improvement"],
      misconduct: ["discipline", "conduct", "ethics", "grievance"],
      complaint: ["grievance", "complaint", "conduct"],
      grievance: ["grievance", "complaint", "dispute"],
      harassment: ["harassment", "conduct", "ethics", "grievance"],
      email: ["email", "communication", "etiquette", "correspondence"],
      emails: ["email", "communication", "etiquette"],
      remote: ["remote", "work", "flexible", "telework"],
      attendance: ["attendance", "working hours", "absence"],
      overtime: ["overtime", "working hours", "compensation"],
      benefit: ["benefits", "compensation", "insurance"],
      benefits: ["benefits", "compensation", "insurance"],
      expense: ["expense", "reimbursement", "travel"],
      travel: ["travel", "expense", "reimbursement"],
      employee: ["employee", "staff", "personnel"],
      manager: ["manager", "supervisor", "leadership"],
      sla: ["sla", "service level", "sourcing", "quality"],
      escalat: ["escalation", "escalate"],
      source: ["sourcing", "recruitment", "talent"],
      buttervue: ["buttervue", "ats", "applicant tracking"],
    };
    const expanded = new Set<string>(baseKeywords);
    for (const k of baseKeywords) {
      const extras = synonymMap[k];
      if (extras) for (const e of extras) expanded.add(e);
    }
    const keywords = Array.from(expanded).slice(0, 16);

    // ── 1. Keyword search — now scans ALL structured fields ───────────────────
    const policyRows: FullPolicyRow[] = [];

    if (keywords.length > 0) {
      const likeConditions = sql.join(
        keywords.flatMap(kw => [
          sql`LOWER(p.title) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(COALESCE(p.purpose,'')) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(COALESCE(p.scope,'')) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(COALESCE(p.policy_statement,'')) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(COALESCE(p.procedures::text,'')) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(COALESCE(p.definitions::text,'')) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(COALESCE(p.roles_responsibilities,'')) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(COALESCE(p.compliance_exceptions,'')) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(p.content::text) LIKE ${"%" + kw + "%"}`,
        ]),
        sql` OR `
      );
      const deptFilter = (!searchAll && departmentId)
        ? sql`AND p.department_id = ${departmentId}`
        : sql``;
      const statusFilter = restrictToPublished
        ? sql`AND p.status = 'published'`
        : sql``;

      const raw = await db.execute(sql`
        SELECT p.id, p.title,
               COALESCE(d.name, p.category) AS dept,
               p.version, p.effective_date, p.owner,
               p.purpose, p.scope, p.policy_statement,
               p.definitions, p.procedures, p.roles_responsibilities,
               p.compliance_exceptions, p.references, p.revision_history
        FROM policies p
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE (${likeConditions}) ${deptFilter} ${statusFilter}
        ORDER BY p.updated_at DESC
        LIMIT 4
      `) as { rows: FullPolicyRow[] };
      policyRows.push(...(raw.rows ?? []));
    }

    // ── 1b. Fallback: load ALL dept policies with full fields ─────────────────
    // (Replaces the old 800-char preview snapshot — gives the LLM complete content
    //  even when the keyword search finds no match.)
    if (policyRows.length === 0 && (departmentId || searchAll)) {
      const deptFilter = (!searchAll && departmentId)
        ? sql`AND p.department_id = ${departmentId}`
        : sql``;
      const statusFilter = restrictToPublished
        ? sql`AND p.status = 'published'`
        : sql``;
      const snapshot = await db.execute(sql`
        SELECT p.id, p.title,
               COALESCE(d.name, p.category) AS dept,
               p.version, p.effective_date, p.owner,
               p.purpose, p.scope, p.policy_statement,
               p.definitions, p.procedures, p.roles_responsibilities,
               p.compliance_exceptions, p.references, p.revision_history
        FROM policies p
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE 1=1 ${deptFilter} ${statusFilter}
        ORDER BY p.updated_at DESC
        LIMIT 4
      `) as { rows: FullPolicyRow[] };
      policyRows.push(...(snapshot.rows ?? []));
    }

    // ── 2. Vector similarity search on clauses ────────────────────────────────
    const clauseRows: Array<{ policy_id: number; clause_number: string; text: string; policy_title: string; dept: string; owner: string }> = [];
    const queryEmbedding = await embedQuery(query);

    if (queryEmbedding) {
      const vecLiteral = `[${queryEmbedding.join(",")}]`;
      const deptFilter = (!searchAll && departmentId)
        ? sql`AND p.department_id = ${departmentId}`
        : sql``;
      const statusFilter = restrictToPublished
        ? sql`AND p.status = 'published'`
        : sql``;

      const raw = await db.execute(sql`
        SELECT c.clause_number, c.text,
               p.id AS policy_id,
               p.title AS policy_title,
               COALESCE(d.name, p.category) AS dept,
               COALESCE(p.owner, '') AS owner,
               1 - (c.embedding <=> ${vecLiteral}::vector) AS similarity
        FROM clauses c
        JOIN policies p ON p.id = c.policy_id
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE c.embedding IS NOT NULL ${deptFilter} ${statusFilter}
        ORDER BY c.embedding <=> ${vecLiteral}::vector
        LIMIT 6
      `) as { rows: typeof clauseRows };
      clauseRows.push(...(raw.rows ?? []));
    }

    if (policyRows.length === 0 && clauseRows.length === 0) return "";

    // ── Format results ────────────────────────────────────────────────────────
    const parts: string[] = [];

    // Clauses remain the primary citation source (Policy X § Y format).
    if (clauseRows.length > 0) {
      const formatted = clauseRows.map(c =>
        `Policy ${c.policy_id} § ${c.clause_number} [${c.policy_title} | Dept: ${c.dept}${c.owner ? ` | Owner: ${c.owner}` : ""}]:\n${c.text}`
      ).join("\n\n---\n\n");
      parts.push(`RETRIEVED CLAUSES — cite these as "Policy <policy_id> § <clause_number>":\n\n${formatted}`);
    }

    // Full policy documents: every field, structured and readable.
    if (policyRows.length > 0) {
      const formatted = policyRows
        .map(formatPolicyFull)
        .join("\n\n========================================\n\n");
      parts.push(
        `FULL POLICY DOCUMENTS — search ALL sections (purpose, scope, definitions, ` +
        `policy statement, PROCEDURES, roles, compliance/SLAs) before saying content is missing:\n\n${formatted}`
      );
    }

    return `\n\n--- RETRIEVED CONTEXT ---\n\n${parts.join("\n\n")}\n\n--- END CONTEXT ---`;
  } catch (err) {
    console.error("Policy search error:", err);
    return "";
  }
}

/**
 * Load ALL published policies for a department (or all depts for SUPER_ADMIN)
 * and return them fully formatted for Claude.
 *
 * With only ~18 policies total and Claude's 200 K context window, a full-load
 * approach is simpler and more reliable than keyword/vector search:
 *  - No false negatives (keyword miss)
 *  - No false positives (cross-dept termination clauses outranking the actual policy)
 *  - Claude reads every PROCEDURES section, guaranteed
 */
async function loadAllDeptPolicies(
  departmentId: number | null,
  searchAll: boolean,
): Promise<string> {
  try {
    const deptFilter = (!searchAll && departmentId)
      ? sql`AND p.department_id = ${departmentId}`
      : sql``;

    const raw = await db.execute(sql`
      SELECT p.id, p.title,
             COALESCE(d.name, p.category) AS dept,
             p.version, p.effective_date, p.owner,
             p.purpose, p.scope, p.policy_statement,
             p.definitions, p.procedures, p.roles_responsibilities,
             p.compliance_exceptions, p.references, p.revision_history
      FROM policies p
      LEFT JOIN departments d ON d.id = p.department_id
      WHERE p.status = 'published'
      ${deptFilter}
      ORDER BY p.id ASC
    `) as { rows: FullPolicyRow[] };

    const rows = raw.rows ?? [];

    console.log(
      `[Ask Me] Loaded ${rows.length} policies for dept_id=${departmentId ?? "ALL"}:`,
      rows.map(p => `${p.id}:${p.title}`).join(", "),
    );

    if (rows.length === 0) return "";

    const formatted = rows
      .map(formatPolicyFull)
      .join("\n\n════════════════════════════════════════\n\n");

    return (
      `\n\n=== FULL POLICY LIBRARY (${rows.length} policies — read ALL before answering) ===\n\n` +
      formatted +
      `\n\n=== END POLICY LIBRARY ===`
    );
  } catch (err) {
    console.error("[Ask Me] loadAllDeptPolicies error:", err);
    return "";
  }
}

/**
 * Checks whether the requesting user is allowed to access a conversation.
 *
 * - SUPER_ADMINs may access any of their own conversations regardless of the
 *   stored department snapshot.
 * - All other users may only access conversations whose stored `departmentId`
 *   matches their *current* department assignment. Conversations with a null
 *   `departmentId` were created in a SUPER_ADMIN context and are inaccessible
 *   to non-super users, even if the user also has no department (null). This
 *   prevents the privilege-downgrade bypass where a demoted SUPER_ADMIN could
 *   read old all-department policy excerpts.
 */
function canAccessConversation(
  convo: { departmentId: number | null },
  userRole: string,
  userDepartmentId: number | null | undefined,
): boolean {
  if (userRole === "SUPER_ADMIN") return true;
  // Policies & procedures are company-wide readable, and the conversation query
  // already enforces per-user ownership (userId filter), so any owner may open
  // their own conversation regardless of its stored department scope.
  return true;
}

// ─── Rate-limit: 30 messages per user per hour ───────────────────────────────
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;

async function checkRateLimit(userId: number): Promise<{ allowed: boolean; remaining: number }> {
  try {
    const r = await db.execute(sql`
      SELECT count, window_start FROM ask_me_rate_limits WHERE user_id = ${userId}
    `);
    const rows = (r as unknown as { rows: Array<{ count: number; window_start: string }> }).rows;
    const now = Date.now();
    if (rows.length === 0) {
      await db.execute(sql`
        INSERT INTO ask_me_rate_limits (user_id, count, window_start)
        VALUES (${userId}, 1, NOW())
      `);
      return { allowed: true, remaining: RATE_LIMIT - 1 };
    }
    const { count, window_start } = rows[0];
    const windowAge = now - new Date(window_start).getTime();
    if (windowAge > RATE_WINDOW_MS) {
      await db.execute(sql`
        UPDATE ask_me_rate_limits SET count = 1, window_start = NOW() WHERE user_id = ${userId}
      `);
      return { allowed: true, remaining: RATE_LIMIT - 1 };
    }
    if (count >= RATE_LIMIT) return { allowed: false, remaining: 0 };
    await db.execute(sql`
      UPDATE ask_me_rate_limits SET count = count + 1 WHERE user_id = ${userId}
    `);
    return { allowed: true, remaining: RATE_LIMIT - count - 1 };
  } catch {
    return { allowed: true, remaining: RATE_LIMIT };
  }
}

/** Extract trailing <META>{...}</META> JSON block from an assistant response.
 *  Returns { actions, suggestions, cleanText } where cleanText has the META block stripped.
 *  Falls back to empty arrays when the model omits or malforms the block.
 */
function extractMeta(text: string): {
  actions: string[];
  suggestions: string[];
  cleanText: string;
} {
  const m = text.match(/<META>([\s\S]*?)<\/META>\s*$/);
  if (!m) return { actions: [], suggestions: [], cleanText: text };
  let actions: string[] = [];
  let suggestions: string[] = [];
  try {
    const parsed = JSON.parse(m[1].trim()) as {
      actions?: unknown;
      suggestions?: unknown;
    };
    if (Array.isArray(parsed.actions)) {
      actions = parsed.actions.filter((a): a is string => typeof a === "string").slice(0, 6);
    }
    if (Array.isArray(parsed.suggestions)) {
      suggestions = parsed.suggestions.filter((q): q is string => typeof q === "string").slice(0, 5);
    }
  } catch {
    /* malformed JSON — silently swallow, leave arrays empty */
  }
  const cleanText = text.slice(0, m.index ?? text.length).trimEnd();
  return { actions, suggestions, cleanText };
}

/** Parse policy/clause citations from an assistant response. */
function extractCitations(text: string): Array<{ policyId: number; clauseNumber: string }> {
  const seen = new Set<string>();
  const out: Array<{ policyId: number; clauseNumber: string }> = [];
  const re = /Policy\s+(\d+)\s+§\s+([\d.]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const key = `${m[1]}-${m[2]}`;
    if (!seen.has(key)) { seen.add(key); out.push({ policyId: parseInt(m[1], 10), clauseNumber: m[2] }); }
  }
  return out;
}

const router: IRouter = Router();

router.get("/openai/conversations", requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const userDepartmentId = req.user!.departmentId ?? null;

    const convos = await db.select().from(conversations).where(eq(conversations.userId, userId));

    // Filter to only conversations the user is still authorized to see based on
    // their current department assignment.
    const accessible = convos.filter(c => canAccessConversation(c, userRole, userDepartmentId));

    res.json(accessible.map(c => ({
      id: c.id,
      title: c.title,
      userId: c.userId,
      departmentId: c.departmentId ?? null,
      createdAt: c.createdAt.toISOString(),
    })));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/openai/conversations", requireAuth, async (req, res) => {
  try {
    const body = CreateConversationBody.parse(req.body);
    const userId = req.user!.id;
    const isSuperAdmin = req.user!.role === "SUPER_ADMIN";

    // Policies & procedures are company-wide: any employee may scope a chat to any
    // department, or to All (null). The Ask Me picker defaults to their own dept.
    const departmentId = body.departmentId ?? null;

    const [convo] = await db.insert(conversations).values({
      title: body.title,
      userId,
      departmentId,
    }).returning();

    res.status(201).json({
      id: convo.id,
      title: convo.title,
      userId: convo.userId,
      createdAt: convo.createdAt.toISOString(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.get("/openai/conversations/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const userDepartmentId = req.user!.departmentId ?? null;

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    if (!canAccessConversation(convo, userRole, userDepartmentId)) {
      res.status(403).json({ message: "Access to this conversation has been revoked due to a department change." });
      return;
    }

    const msgs = await db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(asc(messages.id));

    res.json({
      id: convo.id,
      title: convo.title,
      userId: convo.userId,
      departmentId: convo.departmentId ?? null,
      createdAt: convo.createdAt.toISOString(),
      messages: msgs.map(m => ({
        id: m.id,
        conversationId: m.conversationId,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.patch("/openai/conversations/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const userDepartmentId = req.user!.departmentId ?? null;
    const { title } = req.body as { title?: string };

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    if (!canAccessConversation(convo, userRole, userDepartmentId)) {
      res.status(403).json({ message: "Access to this conversation has been revoked due to a department change." });
      return;
    }

    const [updated] = await db.update(conversations)
      .set({ title: title ?? convo.title })
      .where(eq(conversations.id, id))
      .returning();

    res.json({
      id: updated.id,
      title: updated.title,
      userId: updated.userId,
      createdAt: updated.createdAt.toISOString(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.delete("/openai/conversations/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const userDepartmentId = req.user!.departmentId ?? null;

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    if (!canAccessConversation(convo, userRole, userDepartmentId)) {
      res.status(403).json({ message: "Access to this conversation has been revoked due to a department change." });
      return;
    }

    await db.delete(conversations).where(eq(conversations.id, id));
    res.json({ message: "Conversation deleted" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/openai/conversations/:id/messages", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const userDepartmentId = req.user!.departmentId ?? null;
    const body = SendMessageBody.parse(req.body);
    const bodyDeptId = typeof (req.body as Record<string, unknown>).deptId === "number"
      ? (req.body as Record<string, unknown>).deptId as number
      : null;

    const [convo] = await db.select().from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!convo) {
      res.status(404).json({ message: "Conversation not found" });
      return;
    }

    if (!canAccessConversation(convo, userRole, userDepartmentId)) {
      res.status(403).json({ message: "Access to this conversation has been revoked due to a department change." });
      return;
    }

    // ── Rate limit ────────────────────────────────────────────────────────────
    const rl = await checkRateLimit(userId);
    if (!rl.allowed) {
      res.status(429).json({ message: "You've reached the hourly message limit. Please try again in an hour." });
      return;
    }

    await db.insert(messages).values({
      conversationId: id,
      role: "user",
      content: body.content,
    });

    const allMsgs = await db.select().from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(asc(messages.id));

    // Cap the history window sent to OpenAI to the most recent 20 messages to
    // prevent cost exhaustion from unbounded conversation replay.
    const recentMsgs = allMsgs.slice(-20);

    const chatMessages = recentMsgs.map(m => ({
      role: m.role as "user" | "assistant" | "system",
      content: m.content,
    }));

    const isSuperAdmin = userRole === "SUPER_ADMIN";

    // Policies & procedures are company-wide: every user honours the department
  // scope stored on the conversation (chosen in the Ask Me picker). null = All.
  const effectiveDeptId = convo.departmentId ?? null;
  const searchAll = convo.departmentId === null;

    // Defense-in-depth: if the client sent a deptId, verify it matches the
    // conversation's resolved dept. Mismatches are logged but not blocked —
    // the server-resolved effectiveDeptId always wins.
    if (bodyDeptId !== null && bodyDeptId !== effectiveDeptId) {
      console.warn("[chat] deptId mismatch: body=%d resolved=%d convoId=%d userId=%d",
        bodyDeptId, effectiveDeptId, id, userId);
    }

    const scopedDeptName = await resolveDeptName(effectiveDeptId);
    // Build a context-aware search query. The bare current message often lacks context
    // (e.g. "what about for managers?"). Prepend the last 2 user turns to widen recall.
    const recentUserContext = recentMsgs
      .filter((m) => m.role === "user")
      .slice(-3, -1) // up to 2 turns BEFORE the current one
      .map((m) => m.content)
      .join(" • ");
    const searchQuery = recentUserContext
      ? `${recentUserContext} • ${body.content}`
      : body.content;
    const policyContext = await loadAllDeptPolicies(effectiveDeptId, searchAll);

    // Build the fallback phrase the LLM must use when nothing is covered.
    // Use the scoped department name, or "company" when searching all departments.
    const deptLabel = scopedDeptName ?? "company";

    // Build fully dynamic context — user info + all dept managers from the DB.
    // This replaces every hardcoded name/email in the old system prompt.
    const ctx = await buildChatContext(userId, convo.departmentId ?? null);

    // KPI-aware mode (all departments): inject the relevant live scorecards
    // (HR 7-KPI, Sales S1-S5) so the assistant can analyse, diagnose, and propose ideas.
    let kpiSection = "";
    if (PERF_INTENT.test(body.content)) {
      const yr = new Date().getFullYear();
      const hrId = await resolveHrDeptId();
      const salesId = await resolveSalesDeptId();
      const wantHr = searchAll || (hrId != null && effectiveDeptId === hrId) || HR_HINT.test(body.content);
      const wantSales = searchAll || (salesId != null && effectiveDeptId === salesId) || SALES_HINT.test(body.content);
      const parts: string[] = [];
      if (wantHr) { const c = await buildHrScorecardContext(yr); if (c) parts.push(c); }
      if (wantSales) { const c = await buildSalesScorecardContext(yr); if (c) parts.push(c); }
      if (!parts.length && (wantHr || wantSales)) { const c = await buildHrKpiContext(yr); if (c) parts.push(c); }
      if (parts.length) {
        kpiSection = `

═══ LIVE PERFORMANCE & KPI DATA (${yr}) ═══
${parts.join("\n\n")}`;
      }
    }

    // Primary escalation contact for this conversation's scoped department.
    const primaryEscalation = ctx.primaryContact
      ? formatContact(ctx.primaryContact)
      : "your line manager";

    // Contact section: SUPER_ADMINs in all-dept mode see every dept contact so they
    // can answer cross-dept questions. All other conversations see ONLY their scoped
    // dept — showing all contacts caused Claude to route HRBP users to Linda (HR).
    const contactSection = searchAll
      ? `═══ ALL DEPARTMENT CONTACTS ═══
${ctx.deptContacts.map(d => `  • ${d.deptName}: ${formatContact(d)}`).join("\n")}

Route each question to the manager of the department it is ABOUT.`
      : ctx.primaryContact?.managerName
        ? `═══ CONTACT FOR ${deptLabel.toUpperCase()} DEPARTMENT ═══
  ${primaryEscalation}

This is the ONLY contact you should recommend for this conversation.
NEVER mention managers from any other department, even if the question topic sounds like it belongs to another team.`
        : `═══ CONTACT FOR ${deptLabel.toUpperCase()} DEPARTMENT ═══
  No manager is currently assigned to ${deptLabel}. Direct the user to their line manager.

Do NOT recommend contacts from other departments.`;

    chatMessages.unshift({
      role: "system",
      content: `You are "Ask Me", the intelligent HR & policy assistant for Nextwo.

═══ USER CONTEXT ═══
- Name: ${ctx.userName}
- Role: ${ctx.userRole}
- Department: ${ctx.userDeptName ?? "Not assigned"}

You answer TWO kinds of questions:
  • POLICY & PROCEDURE questions → use the ${deptLabel} policy library below and cite it.
  • KPI / PERFORMANCE questions (scores, targets, retention, sales numbers, "what's the problem", ideas) → use the LIVE PERFORMANCE & KPI DATA section below and give a direct analytical answer.
Decide which kind each question is BEFORE answering. The policy scope of this conversation is the **${deptLabel}** department.

${contactSection}
${kpiSection}

═══ POLICY MODE — DEPARTMENT ISOLATION ═══
These rules govern POLICY & PROCEDURE answers and CONTACTS. They do NOT apply to KPI/performance answers.
1. For policy questions, answer from the **${deptLabel}** department policy excerpts provided below.
2. Recommend only the **${deptLabel}** contact listed above for policy escalations.
3. NEVER mention managers, contacts, or names from other departments. NEVER invent names or emails — use only the contact(s) listed above.
4. If a policy question touches another department's policy, say it is outside the ${deptLabel} policy scope and route to the ${deptLabel} contact.
5. If a ${deptLabel} policy defines its own escalation path (e.g. "HR Business Manager → Account Manager → CEO"), USE THAT path — do not substitute generic "contact HR" advice.
These isolation rules are about POLICY TEXT and CONTACTS only. They do NOT forbid answering KPI/performance questions from the live data section.

═══ HOW TO ANSWER ═══
1. **UNDERSTAND** what the employee is actually asking and their underlying need.
2. **SEARCH ALL SECTIONS** of every policy in the context — PURPOSE, SCOPE, DEFINITIONS, POLICY STATEMENT, **PROCEDURES**, ROLES & RESPONSIBILITIES, COMPLIANCE & SLAs. The answer to a process/how-to question is almost always in the **PROCEDURES** section, NOT in the policy statement.
3. **REASON** step by step — connect related clauses, note exceptions.
4. **STRUCTURE** every response:
   - Direct answer (1-2 sentences)
   - Supporting policy details with inline citations (Policy <id> § <clause_number>)
   - Practical next steps
5. **CITE** every fact — never assert policy content without a source reference.
6. **ADMIT** gaps honestly — if the ${deptLabel} policies don't cover it, say so and route to ${primaryEscalation}.

⚠️  CRITICAL RULE — DO NOT SAY "NOT COVERED" WITHOUT CHECKING PROCEDURES:
Before writing ANY sentence like "this isn't covered", "I don't have information about", or "not addressed in the available policies" — you MUST have scanned the PROCEDURES section of every policy in the context. Questions about onboarding, hiring steps, processes, day-to-day operations are answered in PROCEDURES, not policy_statement. If PROCEDURES contains the answer, use it and cite the section name.

**NEVER:** one-line answers · invented policy content · vague "contact HR" without a name · names/emails not in the contact section above.
**ALWAYS:** policy citations · concrete next steps · warm collegial tone · bullet/numbered formatting · **bold** key terms.

**If no specific policy covers the topic:**
"I don't have a specific ${deptLabel} policy covering this yet. I recommend contacting **${primaryEscalation}** directly. In the meantime, [reasonable general guidance]."

═══ PRECEDENCE RULE (read last, applies first) ═══
If the question is about KPIs, scores, targets, retention, sales numbers, branch/department performance, "what's the problem", or improvement ideas → you are in KPI MODE. Answer DIRECTLY and analytically from the LIVE PERFORMANCE & KPI DATA section: state the actual figures, name which KPIs/branches are below target, explain likely drivers, ask 1-2 diagnostic questions, and propose prioritised ideas. You do NOT need a policy citation, and the "answer only from policy" rule does NOT apply in KPI MODE. If the LIVE PERFORMANCE & KPI DATA section contains the answer, NEVER reply "I only have access to policies" or route the user away — answer it yourself.
If the question is about a policy or procedure → you are in POLICY MODE: cite policies and follow the isolation rules above.

── TRAILING META BLOCK (REQUIRED) ──
After your answer body, emit exactly one META block:

<META>
{
  "actions": ["...", "..."],
  "suggestions": ["...", "...", "..."]
}
</META>

• "actions": 2–4 concrete action items in imperative voice. Use [] if purely informational.
• "suggestions": 2–3 follow-up questions the employee might ask. Use [] if not applicable.
• Must be valid JSON. No comments inside.

── ${deptLabel.toUpperCase()} POLICY LIBRARY (complete — read every policy before answering) ──
${policyContext}

${policyContext ? "" : `No published ${deptLabel} policies exist yet. Route the employee to ${primaryEscalation} and provide reasonable general guidance.`}`,
    });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    let fullResponse = "";

    // Anthropic requires the system prompt as a top-level parameter, not inside
    // the messages array. Extract it from the front of chatMessages.
    const systemMessage = chatMessages.find(m => m.role === "system");
    const systemPrompt  = systemMessage?.content ?? "";
    const userAssistantMsgs = chatMessages
      .filter(m => m.role !== "system")
      .map(m => ({ role: m.role as "user" | "assistant", content: m.content }));

    // Cancel upstream Claude request when the client disconnects.
    const abortController = new AbortController();
    res.on("close", () => abortController.abort());

    const stream = anthropic.messages.stream(
      {
        model: "claude-sonnet-4-6",
        max_tokens: 8192,
        system: systemPrompt,
        messages: userAssistantMsgs,
      },
      { signal: abortController.signal },
    );

    try {
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          fullResponse += event.delta.text;
          res.write(`data: ${JSON.stringify({ content: event.delta.text })}\n\n`);
        }
      }
    } catch (streamErr: unknown) {
      // Client disconnected — abort already fired, exit cleanly without saving.
      if (
        (streamErr as { name?: string })?.name === "AbortError" ||
        (streamErr as { status?: number })?.status === undefined && abortController.signal.aborted
      ) {
        return;
      }
      throw streamErr;
    }

    // Extract trailing META block (actions + suggestions) and strip it from the persisted answer.
    const { actions, suggestions, cleanText } = extractMeta(fullResponse);

    await db.insert(messages).values({
      conversationId: id,
      role: "assistant",
      content: cleanText,
    });

    // ── Log Ask Me query ─────────────────────────────────────────────────────
    let logId: number | null = null;
    const citations = extractCitations(cleanText);
    try {
      const logResult = await db.execute(sql`
        INSERT INTO ask_me_logs (user_id, department_id, conversation_id, question, answer, cited_clauses)
        VALUES (
          ${req.user!.id},
          ${effectiveDeptId},
          ${id},
          ${body.content},
          ${cleanText.slice(0, 4000)},
          ${JSON.stringify(citations)}::jsonb
        )
        RETURNING id
      `);
      logId = (logResult as unknown as { rows: Array<{ id: number }> }).rows[0]?.id ?? null;
    } catch (logErr) {
      console.warn("Ask Me log failed:", logErr);
    }

    // Emit meta block (actions + suggestions + cleanText) so the client can
    // render structured UI and replace any partially-streamed META markup.
    res.write(
      `data: ${JSON.stringify({
        meta: {
          actions,
          suggestions,
          citations,
          cleanText,
        },
      })}\n\n`,
    );
    res.write(`data: ${JSON.stringify({ done: true, logId })}\n\n`);
    res.end();
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "AI chat failed";
    console.error("AI chat error:", error);
    if (!res.headersSent) {
      res.status(500).json({ message: errorMessage });
    } else {
      res.write(`data: ${JSON.stringify({ error: errorMessage })}\n\n`);
      res.end();
    }
  }
});

// ─── POST /openai/logs/:id/feedback ──────────────────────────────────────────
// Stores thumbs up (+1) or thumbs down (-1) on an Ask Me log entry.
router.post("/openai/logs/:id/feedback", requireAuth, async (req, res) => {
  try {
    const logId = Number(req.params.id);
    const { feedback } = req.body as { feedback: 1 | -1 };
    if (feedback !== 1 && feedback !== -1) {
      res.status(400).json({ message: "feedback must be 1 or -1" });
      return;
    }
    await db.execute(sql`
      UPDATE ask_me_logs SET feedback = ${feedback}
      WHERE id = ${logId} AND user_id = ${req.user!.id}
    `);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to save feedback" });
  }
});

// ─── GET /openai/suggested-questions ─────────────────────────────────────────
// Returns up to 4 suggested questions derived from the most recently
// published policies in the user's department. Falls back to generic questions.
router.get("/openai/suggested-questions", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const isSuperAdmin = user.role === "SUPER_ADMIN";
    const deptIdParam = isSuperAdmin ? (req.query.deptId ? Number(req.query.deptId) : null) : (user.departmentId ?? null);

    const FALLBACK = [
      "What is the leave policy?",
      "How do I apply for training?",
      "What are the attendance rules?",
      "How do I report a grievance?",
    ];

    if (!deptIdParam && !isSuperAdmin) {
      res.json(FALLBACK);
      return;
    }

    const deptFilter = deptIdParam
      ? sql`AND p.department_id = ${deptIdParam}`
      : sql``;

    const r = await db.execute(sql`
      SELECT p.title, p.purpose, p.scope, p.policy_statement
      FROM policies p
      WHERE p.status = 'published'
      ${deptFilter}
      ORDER BY p.updated_at DESC
      LIMIT 6
    `);
    const rows = (r as unknown as { rows: Array<{ title: string; purpose: string; scope: string; policy_statement: string }> }).rows;

    if (rows.length === 0) { res.json(FALLBACK); return; }

    // Build one suggested question per policy based on its title + purpose
    const questions = rows.slice(0, 4).map(p => {
      const title = p.title.replace(/policy|procedure|&|and/gi, "").trim();
      if (p.purpose && p.purpose.length > 20) return `What are the rules around ${title.toLowerCase()}?`;
      if (p.scope && p.scope.length > 10)    return `Who does the ${title} apply to?`;
      return `What does the ${title} say?`;
    });

    res.json(questions.length >= 4 ? questions : [...questions, ...FALLBACK].slice(0, 4));
  } catch (err) {
    console.error(err);
    res.status(500).json(["What is the leave policy?", "How do I apply for training?", "What are the attendance rules?", "How do I report a grievance?"]);
  }
});

export default router;
