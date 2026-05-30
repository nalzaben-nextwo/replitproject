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

// ─── Parsed policy shape returned by document import ─────────────────────────
interface ParsedPolicy {
  title?: string;
  doc_id?: string;
  version?: string;
  effective_date?: string;
  owner?: string;
  review_date?: string;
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

// ─── HTML utilities ────────────────────────────────────────────────────────────

function htmlDecode(s: string): string {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&#x27;/g, "'").replace(/&#x2F;/g, "/");
}

function stripHtml(html: string): string {
  return htmlDecode(
    html
      .replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n")
      .replace(/<\/div>/gi, "\n").replace(/<\/li>/gi, "\n")
      .replace(/<\/tr>/gi, "\n").replace(/<[^>]+>/g, "")
  ).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function parseTables(html: string): string[][][] {
  const tables: string[][][] = [];
  const tableRe = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tableRe.exec(html)) !== null) {
    const rows: string[][] = [];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(tm[1])) !== null) {
      const cells: string[] = [];
      const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        cells.push(stripHtml(cm[1]).replace(/\s+/g, " ").trim());
      }
      if (cells.some(c => c.trim())) rows.push(cells);
    }
    if (rows.length > 0) tables.push(rows);
  }
  return tables;
}

// ─── Section detection ─────────────────────────────────────────────────────────

type PolicyField =
  | "purpose" | "scope" | "definitions" | "policy_statement"
  | "procedures" | "roles_responsibilities" | "compliance_exceptions"
  | "references" | "revision_history" | "unknown";

const FIELD_MATCHERS: Array<{ field: PolicyField; re: RegExp }> = [
  { field: "purpose",                re: /\b(purpose|objective|aim|goal|overview)\b/i },
  { field: "scope",                  re: /\b(scope|applicability|applies?\s*(to)?)\b/i },
  { field: "definitions",            re: /\b(definitions?|terminology|abbreviations?|glossary)\b/i },
  { field: "procedures",             re: /\b(procedures?|processes?|workflow|steps?|how\s*(to)?)\b/i },
  // Note: trailing \b is omitted on partial stems (responsibilit-, penalt-) because the
  // full word contains more characters; \b would fail on "responsibilities" / "penalties".
  { field: "roles_responsibilities", re: /\b(roles?\s*(and|&)?\s*responsibilit|governance|organization|raci|stakeholder)/i },
  { field: "compliance_exceptions",  re: /\b(compliance|kpis?|exceptions?|enforcement|audit|penalt|violation)\b/i },
  { field: "references",             re: /\b(references?|related\s*doc|see\s*also|appendix)\b/i },
  { field: "revision_history",       re: /\b(revision\s*history|change\s*log|version\s*history|document\s*history)/i },
  { field: "policy_statement",       re: /\b(policy(\s*statement)?|rules|principles)\b/i },
];

function normalizeHeading(h: string): string {
  return h
    .replace(/^(\d+\.)+\d*\.?\s*/g, "")
    .replace(/^section\s+\d+\s*[:\-]?\s*/i, "")
    .trim();
}

function detectField(heading: string): PolicyField {
  const norm = normalizeHeading(heading);
  for (const { field, re } of FIELD_MATCHERS) {
    if (re.test(norm)) return field;
  }
  return "unknown";
}

// ─── Document structure splitting ─────────────────────────────────────────────

interface DocSegment {
  heading: string;
  level: number;
  field: PolicyField;
  htmlContent: string;
}

function splitByHeadings(html: string): { preamble: string; segments: DocSegment[] } {
  const headingRe = /<(h[1-6])([^>]*)>([\s\S]*?)<\/\1>/gi;
  const segments: DocSegment[] = [];
  let preamble = "";
  let lastIndex = 0;
  let pending: { heading: string; level: number; field: PolicyField; startIndex: number } | null = null;

  let m: RegExpExecArray | null;
  while ((m = headingRe.exec(html)) !== null) {
    const between = html.slice(lastIndex, m.index);
    if (pending) {
      segments.push({ ...pending, htmlContent: between });
    } else {
      preamble = between;
    }
    const level = parseInt(m[1][1], 10);
    const headingText = stripHtml(m[3]).trim();
    const field = detectField(headingText);
    pending = { heading: headingText, level, field, startIndex: m.index + m[0].length };
    lastIndex = pending.startIndex;
  }
  if (pending) segments.push({ ...pending, htmlContent: html.slice(lastIndex) });
  else preamble = html;

  return { preamble, segments };
}

/**
 * Level-based field inheritance: a subsection (h2, h3) that doesn't
 * match any section pattern inherits the parent heading's field.
 * E.g. "5.1 Travel Arrangements" under "5. Procedures" → field: procedures
 */
function resolveFields(segments: DocSegment[]): DocSegment[] {
  const fieldByLevel: Record<number, PolicyField> = {};
  return segments.map(seg => {
    if (seg.field !== "unknown") {
      fieldByLevel[seg.level] = seg.field;
      return seg;
    }
    for (let l = seg.level - 1; l >= 1; l--) {
      if (fieldByLevel[l] && fieldByLevel[l] !== "unknown") {
        return { ...seg, field: fieldByLevel[l] };
      }
    }
    return seg;
  });
}

// ─── Metadata extraction from header tables ────────────────────────────────────

type MetaMap = Pick<ParsedPolicy, "doc_id" | "version" | "effective_date" | "owner" | "review_date">;

const META_KEY_MAP: Array<{ keywords: string[]; field: keyof MetaMap }> = [
  { keywords: ["document id", "doc id", "policy no", "policy number", "document no", "reference no"], field: "doc_id" },
  { keywords: ["version", "revision no", "issue no"], field: "version" },
  { keywords: ["effective date", "issued date", "issue date", "date issued", "created date"], field: "effective_date" },
  { keywords: ["document owner", "policy owner", "owner", "prepared by", "author", "responsible"], field: "owner" },
  { keywords: ["review date", "next review", "review cycle", "expiry date"], field: "review_date" },
];

function extractMetadata(tables: string[][][]): MetaMap {
  const meta: Partial<MetaMap> = {};
  for (const table of tables.slice(0, 3)) {
    for (const row of table) {
      if (row.length < 2) continue;
      const key = row[0].toLowerCase().trim();
      const val = row[1].trim();
      if (!val) continue;
      for (const { keywords, field } of META_KEY_MAP) {
        if (!meta[field] && keywords.some(kw => key.includes(kw))) {
          meta[field] = val;
        }
      }
    }
  }
  return meta as MetaMap;
}

// ─── Per-field structured parsers ─────────────────────────────────────────────

function parseDefinitions(segs: DocSegment[]): Array<{ term: string; definition: string }> | undefined {
  const list: Array<{ term: string; definition: string }> = [];
  for (const seg of segs) {
    const tables = parseTables(seg.htmlContent);
    if (tables.length > 0) {
      for (const table of tables) {
        const startRow = /term|definition|abbreviation/i.test(table[0]?.[0] ?? "") ? 1 : 0;
        for (const row of table.slice(startRow)) {
          if (row.length >= 2 && row[0].trim()) {
            list.push({ term: row[0].trim(), definition: row.slice(1).join(" ").trim() });
          }
        }
      }
    } else {
      for (const line of stripHtml(seg.htmlContent).split("\n")) {
        const t = line.trim().replace(/^[-•·*]\s*/, "");
        const mm = t.match(/^(.{1,60}?)\s*[:\u2014\u2013\-]\s+(.+)/);
        if (mm) list.push({ term: mm[1].trim(), definition: mm[2].trim() });
      }
    }
  }
  return list.length > 0 ? list : undefined;
}

function parseProcedures(segs: DocSegment[]): Array<{ step: string; description?: string }> | undefined {
  const steps: Array<{ step: string; description?: string }> = [];
  for (const seg of segs) {
    const tables = parseTables(seg.htmlContent);
    const bodyText = stripHtml(seg.htmlContent).trim();

    if (tables.length > 0) {
      for (const table of tables) {
        const header = table[0] ?? [];
        const isHeader = header.some(h => /step|no\.?|#|action|description|owner|task|activity/i.test(h));
        const dataRows = isHeader ? table.slice(1) : table;
        const actionIdx = header.findIndex(h => /action|description|task|activity|procedure/i.test(h));
        const ownerIdx  = header.findIndex(h => /owner|responsible|who\b|by\b/i.test(h));
        const numIdx    = header.findIndex(h => /^(step|no\.?|#)$/i.test(h.trim()));
        for (const row of dataRows) {
          if (!row.some(c => c.trim())) continue;
          const num    = numIdx >= 0 ? row[numIdx].trim() : "";
          const action = (actionIdx >= 0 ? row[actionIdx] : row[0])?.trim() ?? "";
          const owner  = ownerIdx >= 0 ? row[ownerIdx].trim() : "";
          if (!action) continue;
          const label  = num ? `${num}. ${action}` : action;
          steps.push({ step: label, description: owner ? `Owner: ${owner}` : undefined });
        }
      }
    }

    // Always preserve each subsection heading + text to capture numbered lists
    if (bodyText) {
      steps.push({ step: seg.heading, description: bodyText });
    }
  }
  return steps.length > 0 ? steps : undefined;
}

function parseRoles(segs: DocSegment[]): string | undefined {
  const list: Array<{ role: string; responsibilities: string }> = [];
  const textParts: string[] = [];
  for (const seg of segs) {
    const tables = parseTables(seg.htmlContent);
    const text = stripHtml(seg.htmlContent).trim();
    if (text) textParts.push((seg.heading ? seg.heading + "\n" : "") + text);
    for (const table of tables) {
      const header = table[0] ?? [];
      const isHeader = header.some(h => /role|position|title|responsibilit/i.test(h));
      const dataRows = isHeader ? table.slice(1) : table;
      const roleIdx = Math.max(0, header.findIndex(h => /role|position|title|function|who/i.test(h)));
      const respIdx = header.findIndex(h => /responsibilit|duties|task|description/i.test(h));
      for (const row of dataRows) {
        if (!row.some(c => c.trim())) continue;
        const role = (row[roleIdx] ?? "").trim();
        const resp = (respIdx >= 0 ? row[respIdx] : row.slice(1).join(" "))?.trim() ?? "";
        if (role) list.push({ role, responsibilities: resp });
      }
    }
  }
  if (list.length > 0) return JSON.stringify(list);
  return textParts.join("\n\n").trim() || undefined;
}

function parseRevisionHistory(segs: DocSegment[]): Array<{ version: string; date: string; author: string; changes: string }> | undefined {
  const history: Array<{ version: string; date: string; author: string; changes: string }> = [];
  for (const seg of segs) {
    for (const table of parseTables(seg.htmlContent)) {
      const header = table[0] ?? [];
      const isHeader = header.some(h => /version|date|author|change/i.test(h));
      const dataRows = isHeader ? table.slice(1) : table;
      const vIdx = Math.max(0, header.findIndex(h => /version|ver\b|rev\b/i.test(h)));
      const dIdx = header.findIndex(h => /date/i.test(h));
      const aIdx = header.findIndex(h => /author|by\b|owner|prepared|approver/i.test(h));
      const cIdx = header.findIndex(h => /change|description|reason|notes?|summary/i.test(h));
      for (const row of dataRows) {
        if (!row.some(c => c.trim())) continue;
        history.push({
          version: (row[vIdx] ?? "").trim() || "—",
          date:    (dIdx >= 0 ? row[dIdx] : row[Math.min(1, row.length - 1)])?.trim() ?? "—",
          author:  aIdx >= 0 ? (row[aIdx]?.trim() ?? "—") : "—",
          changes: cIdx >= 0 ? (row[cIdx]?.trim() ?? "—") : (row.slice(isHeader ? 2 : 1).join(" ").trim() || "—"),
        });
      }
    }
  }
  return history.length > 0 ? history : undefined;
}

function parseReferences(segs: DocSegment[]): Array<{ title: string; url?: string }> | undefined {
  const refs: Array<{ title: string; url?: string }> = [];
  for (const seg of segs) {
    for (const line of stripHtml(seg.htmlContent).split("\n")) {
      const t = line.trim().replace(/^[-•*·]\s*/, "").replace(/^\d+[\.\)]\s*/, "");
      if (t.length > 3 && !/^(references?|related|see also)/i.test(t)) {
        refs.push({ title: t });
      }
    }
  }
  return refs.length > 0 ? refs : undefined;
}

// ─── Main deterministic DOCX parser ───────────────────────────────────────────

function parseDocxHtml(html: string, filename: string): ParsedPolicy {
  const result: ParsedPolicy = {};
  result.title = filename.replace(/\.[^.]+$/, "").replace(/[_\-]+/g, " ").trim();

  const { preamble, segments: raw } = splitByHeadings(html);
  const segments = resolveFields(raw);

  // Metadata from preamble tables (first tables are usually the header block)
  const preambleTables = parseTables(preamble);
  Object.assign(result, extractMetadata(preambleTables));

  const byField = new Map<PolicyField, DocSegment[]>();
  for (const seg of segments) {
    if (!byField.has(seg.field)) byField.set(seg.field, []);
    byField.get(seg.field)!.push(seg);
  }

  const textOf = (segs: DocSegment[]) =>
    segs.map(s => [s.heading, stripHtml(s.htmlContent).trim()].filter(Boolean).join("\n"))
      .join("\n\n").trim();

  const purposeSegs = byField.get("purpose") ?? [];
  if (purposeSegs.length) result.purpose = textOf(purposeSegs);

  const scopeSegs = byField.get("scope") ?? [];
  if (scopeSegs.length) result.scope = textOf(scopeSegs);

  const defSegs = byField.get("definitions") ?? [];
  if (defSegs.length) result.definitions = parseDefinitions(defSegs);

  // Policy statement — includes any sections not matched to a specific field
  const stmtSegs = [...(byField.get("policy_statement") ?? []), ...(byField.get("unknown") ?? [])];
  if (stmtSegs.length) result.policy_statement = textOf(stmtSegs);
  else if (segments.length === 0) result.policy_statement = stripHtml(preamble).trim();

  const procSegs = byField.get("procedures") ?? [];
  if (procSegs.length) result.procedures = parseProcedures(procSegs);

  const rolesSegs = byField.get("roles_responsibilities") ?? [];
  if (rolesSegs.length) result.roles_responsibilities = parseRoles(rolesSegs);

  const compSegs = byField.get("compliance_exceptions") ?? [];
  if (compSegs.length) result.compliance_exceptions = textOf(compSegs);

  const refSegs = byField.get("references") ?? [];
  if (refSegs.length) result.references = parseReferences(refSegs);

  const histSegs = byField.get("revision_history") ?? [];
  if (histSegs.length) result.revision_history = parseRevisionHistory(histSegs);

  return result;
}

// ─── AI parser (PDF / plain text) ────────────────────────────────────────────
// Context bumped to 30 000 chars; prompt is much more explicit about routing
// sections correctly instead of dumping everything into policy_statement.

async function parseWithAI(text: string, filename: string): Promise<ParsedPolicy> {
  const truncated = text.slice(0, 30000);
  const systemPrompt = `You are a document analysis assistant for a company policy management system.
Extract information from the provided document and map it to the following policy template fields.
Return ONLY a valid JSON object — no markdown, no explanation, no code fences.

CRITICAL RULES:
- "procedures" MUST capture ALL step-by-step content, including every numbered subsection (5.1, 5.2, 5.3 …). Each subsection becomes one array item: "step" = section heading, "description" = full verbatim text of that subsection.
- "roles_responsibilities" MUST list EVERY named role with their FULL specific duties, not a 2-sentence summary.
- "revision_history" MUST be extracted from any version/change-history table.
- "references" MUST include all listed reference documents and related policies.
- Do NOT dump unrelated content into "policy_statement". Route each section to its correct field.

Required JSON shape (omit any key that has no relevant content):
{
  "title": "string",
  "purpose": "string",
  "scope": "string",
  "definitions": [{"term": "string", "definition": "string"}],
  "policy_statement": "string — ONLY the core policy rules/principles, with numbered clauses preserved",
  "procedures": [{"step": "string — subsection heading or step number", "description": "string — full verbatim content"}],
  "roles_responsibilities": "string — full text of ALL roles and their specific responsibilities",
  "compliance_exceptions": "string — compliance, KPIs, enforcement, exception-handling content",
  "references": [{"title": "string", "url": "string (optional)"}],
  "revision_history": [{"version": "string", "date": "string", "author": "string", "changes": "string"}],
  "tags": ["string — 3-7 short topic tags, 1-3 words each"]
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
    if (!parsed.title) parsed.title = filename.replace(/\.[^.]+$/, "");
    return parsed;
  } catch (err) {
    console.error("AI import parse error:", err);
    return { title: filename.replace(/\.[^.]+$/, ""), policy_statement: text.trim() };
  }
}

// ─── POST /policies/import — extract + parse uploaded file ────────────────────
router.post("/policies/import", requireAuth, requireRole("MANAGER", "SUPER_ADMIN"), upload.single("file"), async (req, res) => {
  try {
    const file = req.file;
    if (!file) return void res.status(400).json({ message: "No file uploaded" });

    const ext  = (file.originalname.split(".").pop() ?? "").toLowerCase();
    const mime = file.mimetype.toLowerCase();

    // ── DOCX: deterministic HTML-based parser ─────────────────────────────
    if (ext === "docx" || mime.includes("wordprocessingml") || mime.includes("word")) {
      const zipErr = inspectZipBomb(file.buffer);
      if (zipErr) return void res.status(422).json({ message: `File rejected: ${zipErr}` });

      const mammoth = (await import("mammoth")).default;
      const { value: html } = await mammoth.convertToHtml({ buffer: file.buffer });
      if (!html.trim()) return void res.status(422).json({ message: "No readable content found in the file." });
      if (html.length > 2_000_000) return void res.status(422).json({ message: "File content is too large to process." });

      const parsed = parseDocxHtml(html, file.originalname);
      return void res.json({ filename: file.originalname, parsed });
    }

    // ── Everything else: extract text then use AI ─────────────────────────
    let text = "";

    if (ext === "txt" || mime === "text/plain") {
      text = file.buffer.toString("utf-8");

    } else if (ext === "xlsx" || mime.includes("spreadsheet") || mime.includes("excel")) {
      const zipErr = inspectZipBomb(file.buffer);
      if (zipErr) return void res.status(422).json({ message: `File rejected: ${zipErr}` });

      const ExcelJS = await import("exceljs");
      const wb = new ExcelJS.Workbook();
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-expect-error exceljs Buffer type predates Node generic Buffer
      await wb.xlsx.load(file.buffer);
      const lines: string[] = [];
      const MAX_SHEETS = 10, MAX_ROWS_PER_SHEET = 2000, MAX_EXTRACTED_CHARS = 500_000;
      let sheetCount = 0, totalChars = 0, bombed = false;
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
      if (bombed) return void res.status(422).json({ message: "File content is too large to process." });
      text = lines.join("\n\n");

    } else if (ext === "xls") {
      return void res.status(400).json({ message: "Legacy .xls format is not supported. Please save as .xlsx." });

    } else if (ext === "pdf" || mime === "application/pdf") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdfMod = await import("pdf-parse") as any;
      const pdfParse = pdfMod.default ?? pdfMod;
      const data = await pdfParse(file.buffer, { max: 100 });
      if (data.text.length > 500_000) return void res.status(422).json({ message: "File content is too large to process." });
      text = data.text;

    } else {
      return void res.status(400).json({ message: `Unsupported file type: .${ext}` });
    }

    if (!text.trim()) return void res.status(422).json({ message: "No readable text found in the file." });

    const parsed = await parseWithAI(text.trim(), file.originalname);
    res.json({ filename: file.originalname, parsed });
  } catch (err) {
    console.error("Policy import error:", err);
    res.status(500).json({ message: "Failed to extract content from file" });
  }
});

export default router;
