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

/** Maximum number of clauses processed per policy sync. */
const MAX_CLAUSES = 200;

/**
 * Rebuild the clauses table for a policy.
 * Parses policy_statement into numbered clauses, generates embeddings in a single
 * batched API call, and upserts. Clause count is capped to prevent cost exhaustion.
 * Runs asynchronously — callers should not await unless they need to block.
 */
async function syncClauses(policyId: number, policyStatement: string): Promise<void> {
  const allParsed = parseClauseNumbers(policyStatement);
  // Cap clause count to prevent unbounded embedding fan-out
  const parsed = allParsed.slice(0, MAX_CLAUSES);

  // Remove old clauses for this policy
  await db.execute(sql`DELETE FROM clauses WHERE policy_id = ${policyId}`);
  if (parsed.length === 0) return;

  // Batch all embedding inputs into a single API call
  let embeddings: (number[] | null)[] = parsed.map(() => null);
  try {
    const resp = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: parsed.map(c => c.text.slice(0, 8000)),
      dimensions: 1536,
    });
    embeddings = parsed.map((_, i) => resp.data[i]?.embedding ?? null);
  } catch (err) {
    console.error("Batch embedding error:", err);
  }

  for (let i = 0; i < parsed.length; i++) {
    const clause = parsed[i];
    const embedding = embeddings[i];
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
    const statusFilter = (user.role === "MANAGER")
      ? sql``
      : sql`AND p.status = 'published'`;
    const r = await db.execute(sql`
      SELECT p.*, d.name AS department_name
      FROM policies p
      LEFT JOIN departments d ON d.id = p.department_id
      WHERE p.department_id = ${user.departmentId} ${statusFilter}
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
      if (user.role !== "MANAGER" && policy.status !== "published") {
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
    const pr = rows<{ department_id: number | null; status: string | null }>(
      await db.execute(sql`SELECT department_id, status FROM policies WHERE id = ${id}`)
    );
    if (!pr[0]) return void res.status(404).json({ message: "Policy not found" });
    if (user.role !== "SUPER_ADMIN") {
      if (pr[0].department_id !== user.departmentId) {
        return void res.status(403).json({ message: "Not authorized" });
      }
      if (user.role !== "MANAGER" && pr[0].status !== "published") {
        return void res.status(403).json({ message: "Not authorized" });
      }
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

// ─── ZIP archive-bomb guard ───────────────────────────────────────────────────

/**
 * Inspect a ZIP buffer (OOXML .xlsx/.docx are ZIP containers) by reading the
 * central directory metadata WITHOUT decompressing any entry content.
 * Returns an error string if the archive looks like a bomb or is malformed,
 * or null if safe.
 *
 * This function is intentionally fail-closed: any inconsistency in the
 * central directory structure (missing entries, out-of-bounds offsets, wrong
 * signatures) results in rejection rather than a silent pass.
 *
 * Note: ZIP64 archives use 0xFFFF/0xFFFFFFFF sentinel values in the EOCD
 * header to indicate that the real counts/offsets live in a ZIP64 EOCD.
 * We detect and reject ZIP64 archives because the standard EOCD sentinel
 * values cannot be verified safely without a full ZIP64 parser.
 *
 * Limits:
 *  - maxEntries: maximum number of ZIP entries allowed
 *  - maxUncompressedBytes: maximum total uncompressed size across all entries
 */
function inspectZipBomb(
  buf: Buffer,
  maxEntries = 1000,
  maxUncompressedBytes = 50 * 1024 * 1024,
): string | null {
  if (buf.length < 22) return "File is too small to be a valid ZIP archive";

  const EOCD_SIG = 0x06054b50;

  // Scan backward from end of buffer to find the EOCD record (up to 64 KB comment)
  const scanStart = Math.max(0, buf.length - 65536 - 22);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= scanStart; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return "File is not a valid ZIP archive (EOCD record not found)";

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize       = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset     = buf.readUInt32LE(eocdOffset + 16);

  // Detect ZIP64 archives (sentinel values 0xFFFF / 0xFFFFFFFF indicate ZIP64 EOCD)
  if (totalEntries === 0xFFFF || cdSize === 0xFFFFFFFF || cdOffset === 0xFFFFFFFF) {
    return "ZIP64 archives are not supported for policy import";
  }

  if (totalEntries > maxEntries) {
    return `Archive contains too many entries (${totalEntries} > ${maxEntries} limit)`;
  }

  // Verify the central directory lies within the buffer
  if (cdOffset > buf.length || cdOffset + cdSize > buf.length) {
    return "Archive structure is invalid (central directory out of bounds)";
  }

  // Walk the central directory, accumulating uncompressed sizes — no decompression
  const CD_SIG = 0x02014b50;
  let pos = cdOffset;
  let totalUncompressed = 0;
  let entriesFound = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > buf.length) {
      // Fail closed: EOCD claimed N entries but central directory ran short
      return "Archive structure is invalid (central directory truncated)";
    }
    if (buf.readUInt32LE(pos) !== CD_SIG) {
      // Fail closed: unexpected signature where a central directory entry was expected
      return "Archive structure is invalid (unexpected signature in central directory)";
    }

    const uncompressedSize = buf.readUInt32LE(pos + 24);
    totalUncompressed += uncompressedSize;

    if (totalUncompressed > maxUncompressedBytes) {
      return `Archive total uncompressed size exceeds the ${Math.round(maxUncompressedBytes / 1024 / 1024)} MB safety limit`;
    }

    const fileNameLen = buf.readUInt16LE(pos + 28);
    const extraLen    = buf.readUInt16LE(pos + 30);
    const commentLen  = buf.readUInt16LE(pos + 32);
    pos += 46 + fileNameLen + extraLen + commentLen;
    entriesFound++;
  }

  // Fail closed: if fewer entries were found than declared, reject
  if (entriesFound !== totalEntries) {
    return "Archive structure is invalid (entry count mismatch)";
  }

  return null; // archive passed all checks
}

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
      // Pre-parse ZIP inspection — reject archive bombs before any decompression
      const zipErr = inspectZipBomb(file.buffer);
      if (zipErr) return void res.status(422).json({ message: `File rejected: ${zipErr}` });

      const ExcelJS = await import("exceljs");
      const wb = new ExcelJS.Workbook();
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error exceljs Buffer type predates Node generic Buffer
      await wb.xlsx.load(file.buffer);
      const lines: string[] = [];
      // Cap sheets and rows as a secondary defence layer
      const MAX_SHEETS = 10;
      const MAX_ROWS_PER_SHEET = 2000;
      const MAX_EXTRACTED_CHARS = 500_000;
      let sheetCount = 0;
      let totalChars = 0;
      let bombed = false;
      wb.eachSheet((ws) => {
        if (bombed || sheetCount >= MAX_SHEETS) return;
        sheetCount++;
        const csvRows: string[] = [];
        let rowCount = 0;
        ws.eachRow((row) => {
          if (rowCount >= MAX_ROWS_PER_SHEET) return;
          rowCount++;
          const vals = (row.values as unknown[]).slice(1).map((v) => {
            if (v === null || v === undefined) return "";
            if (typeof v === "object" && "text" in (v as object)) return String((v as { text: string }).text);
            return String(v);
          });
          csvRows.push(vals.join(","));
        });
        if (csvRows.length) {
          const chunk = `=== ${ws.name} ===\n${csvRows.join("\n")}`;
          totalChars += chunk.length;
          if (totalChars > MAX_EXTRACTED_CHARS) { bombed = true; return; }
          lines.push(chunk);
        }
      });
      if (bombed) {
        return void res.status(422).json({ message: "File content is too large to process. Please upload a smaller file." });
      }
      text = lines.join("\n\n");

    } else if (ext === "xls") {
      return void res.status(400).json({ message: "Legacy .xls format is not supported. Please save your file as .xlsx and try again." });

    } else if (ext === "docx" || mime.includes("wordprocessingml") || mime.includes("word")) {
      // Pre-parse ZIP inspection — reject archive bombs before any decompression
      const zipErr = inspectZipBomb(file.buffer);
      if (zipErr) return void res.status(422).json({ message: `File rejected: ${zipErr}` });

      const mammoth = (await import("mammoth")).default;
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      // Secondary cap on extracted text size
      const MAX_DOCX_CHARS = 500_000;
      if (result.value.length > MAX_DOCX_CHARS) {
        return void res.status(422).json({ message: "File content is too large to process. Please upload a smaller file." });
      }
      text = result.value;

    } else if (ext === "pdf" || mime === "application/pdf") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdfMod = await import("pdf-parse") as any;
      const pdfParse = pdfMod.default ?? pdfMod;
      const data = await pdfParse(file.buffer, { max: 100 });
      // Cap extracted text to prevent large PDF abuse
      const MAX_PDF_CHARS = 500_000;
      if (data.text.length > MAX_PDF_CHARS) {
        return void res.status(422).json({ message: "File content is too large to process. Please upload a smaller file." });
      }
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
