import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import { logActivity } from "./activityLogs";
import { openai } from "@workspace/integrations-openai-ai-server";
import multer from "multer";
import "../types";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const router: IRouter = Router();

function rows<T = unknown>(r: unknown): T[] {
  return (r as { rows?: T[] }).rows ?? [];
}

/** Resolve the department name for a user (null if not assigned). */
async function getUserDeptName(departmentId: number | null | undefined): Promise<string | null> {
  if (!departmentId) return null;
  const r = rows<{ name: string }>(
    await db.execute(sql`SELECT name FROM departments WHERE id = ${departmentId}`)
  );
  return r[0]?.name ?? null;
}

/** Verify that a given policy belongs to the requesting MANAGER's department. */
async function managerOwnsDept(policyId: number, deptId: number | null): Promise<boolean> {
  if (!deptId) return false;
  const r = rows<{ department_id: number | null }>(
    await db.execute(sql`SELECT department_id FROM policies WHERE id = ${policyId}`)
  );
  if (!r[0]) return false;
  return r[0].department_id === deptId;
}

// ─── Clause helpers ──────────────────────────────────────────────────────────

/** Parse numbered clauses (e.g. "1.", "1.1", "4.2.3") from a policy_statement text. */
function parseClauseNumbers(text: string): Array<{ number: string; text: string }> {
  if (!text.trim()) return [];
  const lines = text.split(/\r?\n/);
  const clauses: Array<{ number: string; lines: string[] }> = [];
  let current: { number: string; lines: string[] } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Match patterns: "1 text", "1. text", "1.1 text", "1.2.3 text"
    const m = trimmed.match(/^(\d+(?:\.\d+)*)\.?\s+(.+)/);
    if (m) {
      if (current) clauses.push(current);
      current = { number: m[1], lines: [m[2]] };
    } else if (current) {
      current.lines.push(trimmed);
    }
  }
  if (current) clauses.push(current);

  return clauses.map(c => ({ number: c.number, text: c.lines.join(" ").trim() }));
}

/** Generate a 1536-dim embedding for a text snippet via OpenAI. Returns null on failure. */
async function generateEmbedding(text: string): Promise<number[] | null> {
  try {
    const resp = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: text.slice(0, 8000),
      dimensions: 1536,
    });
    return resp.data[0]?.embedding ?? null;
  } catch (err) {
    console.error("Embedding error:", err);
    return null;
  }
}

/**
 * Rebuild the clauses table for a policy.
 * Parses policy_statement into numbered clauses, generates embeddings, and upserts.
 * Runs asynchronously — callers should not await unless they need to block.
 */
async function syncClauses(policyId: number, policyStatement: string): Promise<void> {
  const parsed = parseClauseNumbers(policyStatement);
  // Remove old clauses for this policy
  await db.execute(sql`DELETE FROM clauses WHERE policy_id = ${policyId}`);
  if (parsed.length === 0) return;

  for (const clause of parsed) {
    const embedding = await generateEmbedding(clause.text);
    if (embedding) {
      const vecLiteral = `[${embedding.join(",")}]`;
      await db.execute(sql`
        INSERT INTO clauses (policy_id, clause_number, text, embedding, created_at, updated_at)
        VALUES (${policyId}, ${clause.number}, ${clause.text}, ${vecLiteral}::vector, NOW(), NOW())
      `);
    } else {
      await db.execute(sql`
        INSERT INTO clauses (policy_id, clause_number, text, created_at, updated_at)
        VALUES (${policyId}, ${clause.number}, ${clause.text}, NOW(), NOW())
      `);
    }
  }
}

// ─── GET /policies ─────────────────────────────────────────────────────────────
// SUPER_ADMIN → all policies
// Everyone else → only policies whose department_id matches their department
router.get("/policies", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    if (user.role === "SUPER_ADMIN") {
      const r = await db.execute(sql`
        SELECT p.*, d.name AS department_name
        FROM policies p
        LEFT JOIN departments d ON d.id = p.department_id
        ORDER BY d.name, p.created_at
      `);
      return void res.json(rows(r));
    }
    if (!user.departmentId) return void res.json([]);
    const r = await db.execute(sql`
      SELECT p.*, d.name AS department_name
      FROM policies p
      LEFT JOIN departments d ON d.id = p.department_id
      WHERE p.department_id = ${user.departmentId}
      ORDER BY p.created_at
    `);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to fetch policies" }); }
});

// ─── GET /policies/:id ────────────────────────────────────────────────────────
router.get("/policies/:id", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);
    const r = rows<Record<string, unknown>>(
      await db.execute(sql`
        SELECT p.*, d.name AS department_name
        FROM policies p
        LEFT JOIN departments d ON d.id = p.department_id
        WHERE p.id = ${id}
      `)
    );
    const policy = r[0];
    if (!policy) return void res.status(404).json({ message: "Not found" });

    if (user.role !== "SUPER_ADMIN") {
      if (!user.departmentId || policy.department_id !== user.departmentId) {
        return void res.status(403).json({ message: "Not authorized" });
      }
    }
    res.json(policy);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── GET /policies/:id/clauses ────────────────────────────────────────────────
router.get("/policies/:id/clauses", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);

    // Verify access
    const pr = rows<{ department_id: number | null }>(
      await db.execute(sql`SELECT department_id FROM policies WHERE id = ${id}`)
    );
    if (!pr[0]) return void res.status(404).json({ message: "Policy not found" });
    if (user.role !== "SUPER_ADMIN" && pr[0].department_id !== user.departmentId) {
      return void res.status(403).json({ message: "Not authorized" });
    }

    const r = await db.execute(sql`
      SELECT id, policy_id, clause_number, text, created_at, updated_at
      FROM clauses WHERE policy_id = ${id}
      ORDER BY clause_number
    `);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to fetch clauses" }); }
});

// ─── POST /policies ────────────────────────────────────────────────────────────
router.post("/policies", requireAuth, async (req, res) => {
  try {
    const user = req.user!;

    // Only SUPER_ADMIN and MANAGER (department owners) may create policies.
    if (user.role !== "SUPER_ADMIN" && user.role !== "MANAGER") {
      return void res.status(403).json({ message: "Only admins and department owners can create policies" });
    }

    const {
      title, doc_id, category, department_id,
      version, effective_date, review_date, owner, status,
      purpose, scope, content,
      definitions, policy_statement, procedures,
      roles_responsibilities, compliance_exceptions,
      references: refs, revision_history, tags,
    } = req.body as Record<string, unknown>;

    if (!title) return void res.status(400).json({ message: "title required" });

    // Resolve effective department_id
    let resolvedDeptId: number | null = null;
    if (user.role === "SUPER_ADMIN") {
      resolvedDeptId = department_id ? Number(department_id) : null;
    } else {
      // Non-admins: dept is always their own
      if (!user.departmentId) return void res.status(403).json({ message: "No department assigned" });
      resolvedDeptId = user.departmentId;
    }

    // Derive category from department name if not admin-supplied
    let resolvedCategory = String(category ?? "General");
    if (resolvedDeptId) {
      const deptName = await getUserDeptName(resolvedDeptId);
      if (deptName) resolvedCategory = deptName;
    }

    const contentStr   = JSON.stringify(content ?? []);
    const defsStr      = JSON.stringify(definitions ?? []);
    const procsStr     = JSON.stringify(procedures ?? []);
    const refsStr      = JSON.stringify(refs ?? []);
    const revHistStr   = JSON.stringify(revision_history ?? []);
    const tagsArr      = Array.isArray(tags) ? tags as string[] : [];
    const tagsLiteral  = `{${tagsArr.map(t => `"${String(t).replace(/"/g, '\\"')}"`).join(",")}}`;

    const r = await db.execute(sql`
      INSERT INTO policies (
        title, doc_id, category, department_id,
        version, effective_date, review_date, owner, status,
        purpose, scope, content,
        definitions, policy_statement, procedures,
        roles_responsibilities, compliance_exceptions,
        "references", revision_history, tags,
        created_at, updated_at
      ) VALUES (
        ${String(title)},
        ${String(doc_id ?? "")},
        ${resolvedCategory},
        ${resolvedDeptId},
        ${String(version ?? "1.0")},
        ${String(effective_date ?? "")},
        ${String(review_date ?? "")},
        ${String(owner ?? "")},
        ${String(status ?? "draft")},
        ${String(purpose ?? "")},
        ${String(scope ?? "")},
        ${contentStr}::jsonb,
        ${defsStr}::jsonb,
        ${String(policy_statement ?? "")},
        ${procsStr}::jsonb,
        ${String(roles_responsibilities ?? "")},
        ${String(compliance_exceptions ?? "")},
        ${refsStr}::jsonb,
        ${revHistStr}::jsonb,
        ${tagsLiteral}::text[],
        NOW(), NOW()
      )
      RETURNING *
    `);
    const saved = rows(r)[0] as Record<string, unknown>;
    res.status(201).json(saved);

    logActivity({
      userId: user.id,
      action: "POLICY_CREATE",
      entityId: Number(saved.id),
      entityTitle: String(saved.title ?? ""),
      metadata: { status: String(saved.status ?? "draft"), department_id: resolvedDeptId },
      ipAddress: req.ip ?? null,
    });

    // Auto-generate clauses in the background (don't block the response)
    const policyId = Number(saved.id);
    const stmt = String(policy_statement ?? "");
    if (stmt.trim()) {
      syncClauses(policyId, stmt).catch(e => console.error("syncClauses error:", e));
    }
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to create policy" }); }
});

// ─── PATCH /policies/:id ──────────────────────────────────────────────────────
router.patch("/policies/:id", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);

    // Fetch existing policy
    const existing = rows<Record<string, unknown>>(
      await db.execute(sql`SELECT * FROM policies WHERE id = ${id}`)
    )[0];
    if (!existing) return void res.status(404).json({ message: "Not found" });

    // Authorization — only SUPER_ADMIN and MANAGER (department owners) may edit policies.
    if (user.role !== "SUPER_ADMIN") {
      if (user.role !== "MANAGER") {
        return void res.status(403).json({ message: "Only admins and department owners can edit policies" });
      }
      const owns = await managerOwnsDept(id, user.departmentId ?? null);
      if (!owns) return void res.status(403).json({ message: "Not authorized to edit this policy" });
    }

    const {
      title, doc_id, category, department_id,
      version, effective_date, review_date, owner, status,
      purpose, scope, content,
      definitions, policy_statement, procedures,
      roles_responsibilities, compliance_exceptions,
      references: refs, revision_history, tags,
    } = req.body as Record<string, unknown>;

    // Admins may move a policy to a different department; non-admins cannot
    let newDeptId: number | null = existing.department_id as number | null;
    if (user.role === "SUPER_ADMIN" && department_id !== undefined) {
      newDeptId = department_id ? Number(department_id) : null;
    }

    // Sync category with new department name
    let newCategory: string = String(existing.category ?? "General");
    if (user.role === "SUPER_ADMIN" && department_id !== undefined) {
      const deptName = await getUserDeptName(newDeptId);
      newCategory = deptName ?? String(category ?? newCategory);
    }

    const contentStr  = content  !== undefined ? JSON.stringify(content)            : null;
    const defsStr     = definitions !== undefined ? JSON.stringify(definitions)     : null;
    const procsStr    = procedures  !== undefined ? JSON.stringify(procedures)      : null;
    const refsStr     = refs        !== undefined ? JSON.stringify(refs)            : null;
    const revHistStr  = revision_history !== undefined ? JSON.stringify(revision_history) : null;
    let tagsLiteral: string | null = null;
    if (tags !== undefined) {
      const tagsArr = Array.isArray(tags) ? tags as string[] : [];
      tagsLiteral = `{${tagsArr.map(t => `"${String(t).replace(/"/g, '\\"')}"`).join(",")}}`;
    }

    const r = await db.execute(sql`
      UPDATE policies SET
        title                  = COALESCE(${title  ? String(title)  : null}, title),
        doc_id                 = COALESCE(${doc_id !== undefined ? String(doc_id) : null}, doc_id),
        category               = COALESCE(${user.role === "SUPER_ADMIN" ? newCategory : null}, category),
        department_id          = COALESCE(${user.role === "SUPER_ADMIN" ? newDeptId : null}, department_id),
        version                = COALESCE(${version ? String(version) : null}, version),
        effective_date         = COALESCE(${effective_date !== undefined ? String(effective_date) : null}, effective_date),
        review_date            = COALESCE(${review_date  !== undefined ? String(review_date)  : null}, review_date),
        owner                  = COALESCE(${owner  !== undefined ? String(owner)  : null}, owner),
        status                 = COALESCE(${status !== undefined ? String(status) : null}, status),
        purpose                = COALESCE(${purpose !== undefined ? String(purpose) : null}, purpose),
        scope                  = COALESCE(${scope  !== undefined ? String(scope)  : null}, scope),
        content                = COALESCE(${contentStr  ? sql`${contentStr}::jsonb`  : sql`NULL`}, content),
        definitions            = COALESCE(${defsStr     ? sql`${defsStr}::jsonb`     : sql`NULL`}, definitions),
        policy_statement       = COALESCE(${policy_statement !== undefined ? String(policy_statement) : null}, policy_statement),
        procedures             = COALESCE(${procsStr    ? sql`${procsStr}::jsonb`    : sql`NULL`}, procedures),
        roles_responsibilities = COALESCE(${roles_responsibilities !== undefined ? String(roles_responsibilities) : null}, roles_responsibilities),
        compliance_exceptions  = COALESCE(${compliance_exceptions  !== undefined ? String(compliance_exceptions)  : null}, compliance_exceptions),
        "references"           = COALESCE(${refsStr     ? sql`${refsStr}::jsonb`     : sql`NULL`}, "references"),
        revision_history       = COALESCE(${revHistStr  ? sql`${revHistStr}::jsonb`  : sql`NULL`}, revision_history),
        tags                   = COALESCE(${tagsLiteral ? sql`${tagsLiteral}::text[]` : sql`NULL`}, tags),
        updated_at             = NOW()
      WHERE id = ${id}
      RETURNING *
    `);
    const saved = rows(r)[0];
    if (!saved) return void res.status(404).json({ message: "Not found" });
    res.json(saved);

    // Determine whether this edit is a publish event or a plain update.
    const savedRecord = saved as Record<string, unknown>;
    const isPublish =
      status !== undefined &&
      String(status) === "published" &&
      String(existing.status) !== "published";

    logActivity({
      userId: user.id,
      action: isPublish ? "POLICY_PUBLISH" : "POLICY_UPDATE",
      entityId: id,
      entityTitle: String(savedRecord.title ?? existing.title ?? ""),
      metadata: {
        status: String(savedRecord.status ?? ""),
        department_id: savedRecord.department_id ?? null,
        previous_status: isPublish ? String(existing.status) : undefined,
      },
      ipAddress: req.ip ?? null,
    });

    // Regenerate clauses if policy_statement changed
    const newStmt = policy_statement !== undefined ? String(policy_statement) : null;
    if (newStmt !== null) {
      syncClauses(id, newStmt).catch(e => console.error("syncClauses error:", e));
    }
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to update policy" }); }
});

// ─── DELETE /policies/:id ─────────────────────────────────────────────────────
router.delete("/policies/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);

    if (user.role !== "SUPER_ADMIN") {
      const owns = await managerOwnsDept(id, user.departmentId ?? null);
      if (!owns) return void res.status(403).json({ message: "Not authorized to delete this policy" });
    }

    await db.execute(sql`DELETE FROM policies WHERE id = ${id}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to delete policy" }); }
});

// ─── Parsed policy shape returned by AI import ────────────────────────────────
interface ParsedPolicy {
  title?: string;
  purpose?: string;
  scope?: string;
  definitions?: Array<{ term: string; definition: string }>;
  policy_statement?: string;
  procedures?: Array<{ step: string; description?: string }>;
  roles_responsibilities?: string;
  compliance_exceptions?: string;
  references?: Array<{ title: string; url?: string }>;
  revision_history?: Array<{ version: string; date: string; author: string; changes: string }>;
  tags?: string[];
}

/**
 * Use OpenAI to map raw document text to the policy template fields.
 * Falls back to putting everything in policy_statement if the call fails or
 * returns unparseable JSON.
 */
async function parseWithAI(text: string, filename: string): Promise<ParsedPolicy> {
  const truncated = text.slice(0, 14000);
  const systemPrompt = `You are a document analysis assistant for a company policy management system.
Extract information from the provided document and map it to the following policy template fields.
Return ONLY a valid JSON object — no markdown, no explanation, no code fences.

Required JSON shape (omit any key that has no relevant content in the document):
{
  "title": "string — the policy title (derive from filename if not stated)",
  "purpose": "string — why this policy exists",
  "scope": "string — who and what it applies to",
  "definitions": [{"term": "string", "definition": "string"}],
  "policy_statement": "string — main policy content; PRESERVE any numbered clause structure (e.g. 1., 1.1, 4.2.3) exactly as in the source",
  "procedures": [{"step": "string — step title or summary", "description": "string — detail (optional)"}],
  "roles_responsibilities": "string — who is responsible for what",
  "compliance_exceptions": "string — non-compliance consequences and exception handling",
  "references": [{"title": "string", "url": "string (optional)"}],
  "revision_history": [{"version": "string", "date": "string", "author": "string", "changes": "string"}],
  "tags": ["string — short topic tag, 1-3 words each, 3-7 total"]
}`;

  try {
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user",   content: `Filename: ${filename}\n\n---\n\n${truncated}` },
      ],
    });

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as ParsedPolicy;
    // Guarantee title falls back to filename stem
    if (!parsed.title) parsed.title = filename.replace(/\.[^.]+$/, "");
    return parsed;
  } catch (err) {
    console.error("AI import parse error:", err);
    // Graceful fallback: put everything into policy_statement
    return {
      title: filename.replace(/\.[^.]+$/, ""),
      policy_statement: text.trim(),
    };
  }
}

// ─── POST /policies/import — extract + AI-parse uploaded file ──────────────────
router.post("/policies/import", requireAuth, requireRole("MANAGER", "SUPER_ADMIN"), upload.single("file"), async (req, res) => {
  try {
    const file = req.file;
    if (!file) return void res.status(400).json({ message: "No file uploaded" });

    const ext = (file.originalname.split(".").pop() ?? "").toLowerCase();
    const mime = file.mimetype.toLowerCase();
    let text = "";

    if (ext === "txt" || mime === "text/plain") {
      text = file.buffer.toString("utf-8");

    } else if (ext === "xlsx" || mime.includes("spreadsheet") || mime.includes("excel")) {
      const ExcelJS = await import("exceljs");
      const wb = new ExcelJS.Workbook();
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error exceljs Buffer type predates Node generic Buffer
      await wb.xlsx.load(file.buffer);
      const lines: string[] = [];
      wb.eachSheet((ws) => {
        const csvRows: string[] = [];
        ws.eachRow((row) => {
          const vals = (row.values as unknown[]).slice(1).map((v) => {
            if (v === null || v === undefined) return "";
            if (typeof v === "object" && "text" in (v as object)) return String((v as { text: string }).text);
            return String(v);
          });
          csvRows.push(vals.join(","));
        });
        if (csvRows.length) lines.push(`=== ${ws.name} ===\n${csvRows.join("\n")}`);
      });
      text = lines.join("\n\n");

    } else if (ext === "xls") {
      return void res.status(400).json({ message: "Legacy .xls format is not supported. Please save your file as .xlsx and try again." });

    } else if (ext === "docx" || mime.includes("wordprocessingml") || mime.includes("word")) {
      const mammoth = (await import("mammoth")).default;
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      text = result.value;

    } else if (ext === "pdf" || mime === "application/pdf") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdfMod = await import("pdf-parse") as any;
      const pdfParse = pdfMod.default ?? pdfMod;
      const data = await pdfParse(file.buffer);
      text = data.text;

    } else {
      return void res.status(400).json({ message: `Unsupported file type: .${ext}` });
    }

    if (!text.trim()) {
      return void res.status(422).json({ message: "No readable text found in the file." });
    }

    // AI-powered mapping to template fields
    const parsed = await parseWithAI(text.trim(), file.originalname);
    res.json({ filename: file.originalname, parsed });
  } catch (err) {
    console.error("Policy import error:", err);
    res.status(500).json({ message: "Failed to extract content from file" });
  }
});

export default router;
