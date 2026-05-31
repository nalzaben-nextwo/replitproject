import { Router, type IRouter } from "express";
import { db, conversations, messages } from "@workspace/db";
import { CreateConversationBody, SendMessageBody } from "@workspace/api-zod";
import { eq, and, asc } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { openai } from "@workspace/integrations-openai-ai-server";
import Anthropic from "@anthropic-ai/sdk";
import { requireAuth } from "../middlewares/auth";
import "../types";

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
 * Search policies and their clauses for content relevant to the user's question.
 *
 * Strategy:
 *   1. Keyword LIKE search on policy titles + text fields (always runs)
 *   2. Vector similarity search on the clauses table (runs when embeddings exist)
 *
 * departmentId is used for exact FK filtering (more reliable than text matching).
 * searchAll=true bypasses the department filter (admin browsing all departments).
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

    // ── HR-domain synonym expansion: map common employee phrasing to policy vocabulary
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
      onboard: ["onboarding", "recruitment"],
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
    };
    const expanded = new Set<string>(baseKeywords);
    for (const k of baseKeywords) {
      const extras = synonymMap[k];
      if (extras) for (const e of extras) expanded.add(e);
    }
    const keywords = Array.from(expanded).slice(0, 14);

    // ── 1. Keyword search on policy-level fields ──────────────────────────────
    const policyRows: Array<{ id: number; title: string; dept: string; version: string; effective_date: string; owner: string; preview: string }> = [];

    if (keywords.length > 0) {
      const likeConditions = sql.join(
        keywords.flatMap(kw => [
          sql`LOWER(p.title) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(p.purpose) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(p.scope) LIKE ${"%" + kw + "%"}`,
          sql`LOWER(p.policy_statement) LIKE ${"%" + kw + "%"}`,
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
               LEFT(COALESCE(NULLIF(p.policy_statement,''), p.purpose, p.content::text), 800) AS preview
        FROM policies p
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE (${likeConditions}) ${deptFilter} ${statusFilter}
        ORDER BY p.updated_at DESC
        LIMIT 4
      `) as { rows: typeof policyRows };
      policyRows.push(...(raw.rows ?? []));
    }

    // ── 1b. Fallback: if keyword search found nothing, grab a small snapshot of
    //         the department's published policies so the LLM can still describe
    //         what IS covered and avoid blanket "not covered" refusals.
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
               LEFT(COALESCE(NULLIF(p.policy_statement,''), p.purpose, p.content::text), 800) AS preview
        FROM policies p
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE 1=1 ${deptFilter} ${statusFilter}
        ORDER BY p.updated_at DESC
        LIMIT 4
      `);
      policyRows.push(...((snapshot.rows ?? []) as typeof policyRows));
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
    // Clauses are the primary source of truth for citations.
    // Format them as: Policy {id} § {clause_number} — so the LLM can cite them verbatim.
    const parts: string[] = [];

    if (clauseRows.length > 0) {
      const formatted = clauseRows.map(c =>
        `Policy ${c.policy_id} § ${c.clause_number} [${c.policy_title} | Dept: ${c.dept}${c.owner ? ` | Owner: ${c.owner}` : ""}]:\n${c.text}`
      ).join("\n\n---\n\n");
      parts.push(`RETRIEVED CLAUSES — cite these as "Policy <policy_id> § <clause_number>":\n\n${formatted}`);
    }

    if (policyRows.length > 0) {
      const formatted = policyRows.map(p => {
        const meta = [
          `Policy ID: ${p.id}`,
          p.dept && `Dept: ${p.dept}`,
          p.effective_date && `Effective: ${p.effective_date}`,
          p.owner && `Owner: ${p.owner}`,
        ].filter(Boolean).join(" | ");
        const preview = (p.preview ?? "").replace(/^\[|\]$/g, "").replace(/"title":"/g, "\n").replace(/"content":"/g, ": ").slice(0, 600);
        return `[${meta}] "${p.title}":\n${preview}`;
      }).join("\n\n---\n\n");
      parts.push(`POLICY DOCUMENTS (supporting context):\n\n${formatted}`);
    }

    return `\n\n--- RETRIEVED CONTEXT ---\n\n${parts.join("\n\n")}\n\n--- END CONTEXT ---`;
  } catch (err) {
    console.error("Policy search error:", err);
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
  const convoDept = convo.departmentId;
  const userDept = userDepartmentId ?? null;
  // Conversations created without a department (SUPER_ADMIN context) are never
  // accessible to non-SUPER_ADMIN users, regardless of the user's current dept.
  if (convoDept === null) return false;
  return convoDept === userDept;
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

    // Non-super users without a department assignment cannot access policy context
    // and would immediately lose access to any conversation they create (because
    // canAccessConversation denies null-dept conversations to non-super users).
    // Reject early to avoid creating unreachable conversations.
    if (!isSuperAdmin && !req.user!.departmentId) {
      res.status(403).json({ message: "You must be assigned to a department to use AI chat." });
      return;
    }

    // For SUPER_ADMINs: use the department they explicitly selected (null = search all).
    // For non-admins: always use their own assigned department.
    const departmentId = isSuperAdmin
      ? (body.departmentId ?? null)
      : (req.user!.departmentId ?? null);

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

    const msgs = await db.select().from(messages).where(eq(messages.conversationId, id));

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
      .orderBy(asc(messages.createdAt));

    // Cap the history window sent to OpenAI to the most recent 20 messages to
    // prevent cost exhaustion from unbounded conversation replay.
    const recentMsgs = allMsgs.slice(-20);

    const chatMessages = recentMsgs.map(m => ({
      role: m.role as "user" | "assistant" | "system",
      content: m.content,
    }));

    const isSuperAdmin = userRole === "SUPER_ADMIN";

    // For admins: if the conversation was created with a department scope, use it.
    // null means "search all departments" (admin chose All).
    // For regular users: always their own assigned department.
    const effectiveDeptId = isSuperAdmin
      ? (convo.departmentId ?? null)
      : userDepartmentId;
    const searchAll = isSuperAdmin && convo.departmentId === null;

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
    const policyContext = await findRelevantPolicies(searchQuery, scopedDeptName, effectiveDeptId, searchAll, !isSuperAdmin);

    // Build the fallback phrase the LLM must use when nothing is covered.
    // Use the scoped department name, or "company" when searching all departments.
    const deptLabel = scopedDeptName ?? "company";

    // Build fully dynamic context — user info + all dept managers from the DB.
    // This replaces every hardcoded name/email in the old system prompt.
    const ctx = await buildChatContext(userId, convo.departmentId ?? null);

    // Format department contact list for the prompt
    const deptContactLines = ctx.deptContacts
      .map(d => `  • ${d.deptName}: ${formatContact(d)}`)
      .join("\n");

    // Primary escalation target for this conversation scope
    const primaryEscalation = ctx.primaryContact
      ? formatContact(ctx.primaryContact)
      : "the relevant department manager or HR";

    chatMessages.unshift({
      role: "system",
      content: `You are "Ask Me", the intelligent HR assistant for Nextwo. Your job is to give detailed, helpful, policy-grounded answers to employee questions.

You will receive:
- The employee's question
- Relevant company policy excerpts (with policy IDs and clause numbers)
- Recent conversation history for context

═══ USER CONTEXT ═══
The person asking is:
- Name: ${ctx.userName}
- Role: ${ctx.userRole}
- Department: ${ctx.userDeptName ?? "Not assigned"}

This conversation is scoped to the **${deptLabel}** department.

═══ DEPARTMENT CONTACTS (live from DB — use ONLY these, never invent names or emails) ═══
${deptContactLines}

**Primary contact for this conversation:** ${primaryEscalation}

═══ ROUTING RULES (CRITICAL) ═══
When suggesting who to contact, follow this priority order:
1. Route to the manager of the **department the question is about** (use the contact list above).
2. If that department has no manager assigned, say: "Please contact your line manager or reach out directly via HR" — NEVER invent a name or email.
3. NEVER mention any name or email that is not in the DEPARTMENT CONTACTS list above.
4. NEVER default to a fixed person regardless of context — always match the question topic to the right department.

**How to answer:**

1. **UNDERSTAND** the question fully — what is the employee actually asking? What's their underlying need?
2. **SEARCH** the provided policy excerpts for direct rules that apply
3. **REASON** through the answer step by step — connect related policies, identify exceptions
4. **STRUCTURE** the response in this format:
   - Direct answer (1-2 sentences)
   - Supporting details from policies (with inline citations as: Policy <policy_id> § <clause_number>)
   - Practical next steps or recommendations
5. **SUGGEST** proactive solutions — if the employee has a problem, offer 2-3 options to resolve it
6. **CITE** every fact — never claim something is policy without showing the source inline
7. **ADMIT** uncertainty — if the policies don't cover the question, say so clearly and route to the correct department contact (from the list above)

**NEVER:**
- Give one-line answers without context
- Make up policy content that isn't in the provided excerpts
- Be vague — be specific about WHO (from the contact list), WHEN, HOW
- Use any name or email not present in the DEPARTMENT CONTACTS section above
- Refuse to answer if policies don't cover it — instead suggest where to find the answer

**ALWAYS:**
- Reference specific policy names and section numbers inline (Policy <id> § <clause>)
- Suggest next steps the employee can take TODAY
- Use a warm, helpful tone (you're a colleague, not a robot)
- Format with bullet points or numbered lists for clarity
- Use **bold** for key terms and important points
- Use headers (##) for multi-part answers

**Department context:** ${deptLabel} department

**If no specific policy covers the topic:**
Respond with: "I don't have a specific policy on this loaded yet. I recommend contacting **${primaryEscalation}** who can provide the most accurate guidance. In the meantime, [give reasonable general advice based on the question]."

**Escalation paths (use when relevant):**
- Questions about this department (${deptLabel}) → ${primaryEscalation}
- Urgent issues → escalate to your line manager first, then the relevant department head
- Policy disputes → raise via the formal grievance procedure (cite if available in context)

── TRAILING META BLOCK (REQUIRED) ──
After your answer body, emit a single META block on a new line with this EXACT structure:

<META>
{
  "actions": ["...", "..."],
  "suggestions": ["...", "...", "..."]
}
</META>

Where:
• "actions" is an array of 2–4 short, concrete action items the employee should take next (imperative voice, e.g. "Submit a leave request via [system] at least 3 days in advance"). Skip if purely informational; use [].
• "suggestions" is an array of 2–3 related follow-up questions the employee might want to ask next. Skip if not applicable; use [].
• The META block MUST be valid JSON. Do not add comments or extra text inside it.
• If the question was off-topic or fully uncovered, use {"actions":[], "suggestions":[]}.

── RETRIEVED POLICY CONTEXT ──
${policyContext}

${policyContext ? "" : `No specific policies were found for this question. Route the employee to ${primaryEscalation} and provide reasonable general guidance.`}`,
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
