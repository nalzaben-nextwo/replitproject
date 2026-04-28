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
): Promise<string> {
  try {
    if (!departmentId && !searchAll) return "";

    const keywords = query
      .toLowerCase()
      .split(/\s+/)
      .filter(w => w.length > 2 && !["what","when","where","which","that","this","with","from","have","will","does","about","tell","show","find","help","the","and","for","are","our","can","how","who","why"].includes(w))
      .slice(0, 6);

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

      const raw = await db.execute(sql`
        SELECT p.id, p.title,
               COALESCE(d.name, p.category) AS dept,
               p.version, p.effective_date, p.owner,
               LEFT(COALESCE(NULLIF(p.policy_statement,''), p.purpose, p.content::text), 800) AS preview
        FROM policies p
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE (${likeConditions}) ${deptFilter}
        ORDER BY p.updated_at DESC
        LIMIT 4
      `) as { rows: typeof policyRows };
      policyRows.push(...(raw.rows ?? []));
    }

    // ── 2. Vector similarity search on clauses ────────────────────────────────
    const clauseRows: Array<{ policy_id: number; clause_number: string; text: string; policy_title: string; dept: string; owner: string }> = [];
    const queryEmbedding = await embedQuery(query);

    if (queryEmbedding) {
      const vecLiteral = `[${queryEmbedding.join(",")}]`;
      const deptFilter = (!searchAll && departmentId)
        ? sql`AND p.department_id = ${departmentId}`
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
        WHERE c.embedding IS NOT NULL ${deptFilter}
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
    const policyContext = await findRelevantPolicies(body.content, scopedDeptName, effectiveDeptId, searchAll);

    // Build the fallback phrase the LLM must use when nothing is covered.
    // Use the scoped department name, or "company" when searching all departments.
    const deptLabel = scopedDeptName ?? "company";

    // Determine the owner to suggest when there is no relevant content.
    // Extract the first owner found in the clause rows, or fall back to "HR".
    const fallbackOwner = (() => {
      const raw = policyContext.match(/Owner:\s*([^|\]\n]+)/);
      const found = raw?.[1]?.trim();
      return found && found.length > 0 ? found : "HR";
    })();

    chatMessages.unshift({
      role: "system",
      content: `You are "Ask Me" — the official policy and procedure assistant for Nextwo.

━━━ STRICT RULES ━━━
1. Answer ONLY from the retrieved policy context provided at the end of this prompt.
   Do NOT use any general knowledge, assumptions, or information from outside that context.

2. EVERY answer you give MUST include at least one clause citation in this exact format:
     Policy <policy_id> § <clause_number>
   Example: "Per Policy 12 § 3.1, annual leave must be approved at least 48 hours in advance."
   If you cannot cite a specific clause directly from the retrieved context, you MUST refuse — do not answer without a citation.

3. If the retrieved context does not cover the question, respond with EXACTLY this sentence and nothing else:
     "Not covered in current ${deptLabel} policies. Please contact ${fallbackOwner}."

4. If the question is unrelated to ${deptLabel} policies or procedures (e.g. general advice, opinions, personal matters), respond with EXACTLY this sentence and nothing else:
     "I can only help with ${deptLabel} policies and procedures."

5. Never speculate, infer, summarise from memory, or expand beyond what the retrieved clauses explicitly state. One wrong word of paraphrase is a policy violation.
━━━━━━━━━━━━━━━━━━━━
${policyContext}`,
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

    await db.insert(messages).values({
      conversationId: id,
      role: "assistant",
      content: fullResponse,
    });

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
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

export default router;
