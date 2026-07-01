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

function escapePgArrayElement(s: string): string {
  return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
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
    const tagsLiteral  = `{${tagsArr.map(t => escapePgArrayElement(String(t))).join(",")}}`;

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
      tagsLiteral = `{${tagsArr.map(t => escapePgArrayElement(String(t))).join(",")}}`;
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

// ─── mammoth HTML extraction with heading promotion ───────────────────────────

/**
 * Extended style map for mammoth — covers standard Word heading styles PLUS
 * common custom variants (MdHeading*, Title, Section Heading, etc.).
 * The `:fresh` modifier prevents mammoth from merging adjacent headings.
 */
const MAMMOTH_STYLE_MAP = [
  "p[style-name='Heading 1'] => h1:fresh",
  "p[style-name='Heading 2'] => h2:fresh",
  "p[style-name='Heading 3'] => h3:fresh",
  "p[style-name='Heading 4'] => h4:fresh",
  "p[style-name='Heading 5'] => h5:fresh",
  "p[style-name='MdHeading1'] => h1:fresh",
  "p[style-name='MdHeading2'] => h2:fresh",
  "p[style-name='MdHeading3'] => h3:fresh",
  "p[style-name='MdHeading4'] => h4:fresh",
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Section Title'] => h2:fresh",
  "p[style-name='Section Heading'] => h2:fresh",
  "p[style-name='Subsection Heading'] => h3:fresh",
  "p[style-name='Chapter Heading'] => h1:fresh",
  "p[style-name='Policy Heading'] => h2:fresh",
  "p[style-name='Procedure Heading'] => h2:fresh",
];

/**
 * After mammoth converts the DOCX to HTML, some documents use bold paragraphs
 * or numbered plain paragraphs instead of Word heading styles.
 * This function detects and promotes them to <h2> tags so splitByHeadings
 * can process them like real headings.
 *
 * Two patterns detected:
 *  1. <p><strong>Short Text</strong></p> — entire paragraph is bold, short, no sentence-end
 *  2. <p>N. / N.M  Short Title</p> — numbered section heading (tight length/format guard)
 */
function promoteBoldHeadings(html: string): string {
  // Pattern 1: paragraph where ALL visible text is inside <strong> tags.
  // Handles three common Word-to-HTML output shapes:
  //   a) <p><strong>Text</strong></p>
  //   b) <p><strong>Part1</strong><strong> Part2</strong></p>  (adjacent strongs)
  //   c) <p><strong>Text</strong><br /></p>                    (trailing <br>)
  // The text is re-assembled by stripping all inner tags.
  html = html.replace(
    /<p>((?:<strong>[^<]*<\/strong>\s*)+)(?:<br\s*\/?>)?\s*<\/p>/gi,
    (match, strongContent) => {
      const text = strongContent.replace(/<[^>]+>/g, "").trim();
      if (
        text.length >= 3 &&
        text.length <= 120 &&
        /[a-zA-Z]/.test(text) &&
        !/[.,?!]\s*$/.test(text) &&    // no sentence-ending punctuation (incl. period)
        !text.startsWith("•") &&
        !text.startsWith("-")
      ) {
        return `<h2>${text}</h2>`;
      }
      return match;
    }
  );

  // Pattern 2: numbered section heading not yet converted to a heading tag
  // Must start with digits like "5.", "5.2", "3.1.2" and be short + title-like.
  // Extra guards prevent body-text list items ("1. Employees must submit...") from
  // being falsely promoted.
  html = html.replace(
    /<p>((\d+\.)+\d*\.?\s+[A-Z][^<]{2,90})<\/p>/g,
    (match, content) => {
      const text = content.trim();
      // Strip the leading number to examine the title part alone
      const titlePart = text.replace(/^(\d+\.)+\d*\.?\s*/, "").trim();
      if (
        text.length <= 100 &&
        !/\.\s*$/.test(text) &&                     // not a sentence ending in period
        !/[,?!]\s*$/.test(text) &&                  // no sentence punctuation
        text.split(" ").length <= 12 &&              // max 12 words
        // Don't promote if the part after the number looks like a sentence:
        // - starts with an article / determiner
        !/^(the|a|an|this|that|these|those|each|all|any)\s/i.test(titlePart) &&
        // - contains modal/auxiliary verbs (= is a clause, not a title)
        !/\b(must|shall|should|will|may|can|is|are|was|were)\b/i.test(titlePart)
      ) {
        return `<h2>${content}</h2>`;
      }
      return match;
    }
  );

  // Pattern 3: plain <p> whose ENTIRE text (no inner tags) exactly matches a
  // well-known section heading phrase. Last-resort for documents that use plain,
  // unformatted, un-numbered paragraphs as section headings.
  // The regex anchors (^ and $) ensure the WHOLE paragraph text matches, so
  // body sentences like "See all employees for details." don't trigger this.
  html = html.replace(
    /<p>([^<]{3,90})<\/p>/gi,
    (match, content) => {
      const text = content.trim();
      if (/^(purpose|objectives?|scope|applicability|definitions?|terminology|glossary|procedures?|processes?|workflow|roles?\s*(?:and|&|\/)\s*responsibilit\w*|roles?\s*(?:and|&|\/)\s*accountabilit\w*|responsibilities|roles?|governance|references?|related\s*documents?|related\s*polic(?:y|ies)|see\s*also|appendix|annex|revision\s*history|version\s*history|document\s*(?:control|history|information)|change\s*log|compliance|enforcement|kpi[s]?|general\s*provisions?)$/i.test(text)) {
        return `<h2>${text}</h2>`;
      }
      return match;
    }
  );

  return html;
}

/**
 * Convert a DOCX buffer to a section-aware HTML string.
 * Uses an extended styleMap so custom Word heading styles become <h1>/<h2> etc.,
 * then promotes bold/numbered paragraphs as a fallback.
 */
async function docxToSectionedHtml(buffer: Buffer): Promise<string> {
  const mammoth = (await import("mammoth")).default;
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    { styleMap: MAMMOTH_STYLE_MAP }
  );
  return promoteBoldHeadings(html);
}

// ─── Section detection ─────────────────────────────────────────────────────────

type PolicyField =
  | "purpose" | "scope" | "definitions" | "policy_statement"
  | "procedures" | "roles_responsibilities" | "compliance_exceptions"
  | "references" | "revision_history" | "unknown";

/**
 * Section heading → policy field mapping.
 * Ordered from most specific to least specific (first match wins).
 * Trailing \b omitted on partial stems (responsibilit-, penalt-) to avoid
 * word-boundary mismatch on "responsibilities" / "penalties".
 *
 * "procedures" deliberately broad: catches travel/leave/equipment request
 * section names like "Travel Arrangements", "Cash Advances", "Application Process".
 */
const FIELD_MATCHERS: Array<{ field: PolicyField; re: RegExp }> = [
  { field: "purpose",    re: /\b(purpose|objective|aim|goal|overview|introduction|background)\b/i },
  { field: "scope",      re: /\b(scope|applicability|applies?\s*(to)?|coverage|applicability)\b/i },
  // Definitions: also catches "Kinds of Leave", "Types of Leave", "Leave Types"
  { field: "definitions",re: /\b(definitions?|terminology|abbreviations?|glossary|terms?\s*(used)?|kinds?\s+of|types?\s+of\s+(leave|request)|leave\s+types?)\b/i },
  // Procedures: broad synonym set for travel, HR, IT request sections
  // "arrangements?" and "reimburs\w*" are written with explicit suffix/greedy-\w*
  // so the trailing \b lands at the true end of the word (not mid-stem).
  { field: "procedures", re: /\b(procedures?|processes?|workflow|steps?|how\s*(to)?|application\s*(process|procedure)|request\s*(process|procedure|and\s+preparation)?|arrangements?|advance[sd]?|reimburs\w*|provisioning|activation|handoff|checklist|preparation|maintenance|equipment\s+(issue|provision|standards?)|operation|allocation|distribution)\b/i },
  // roles: "roles?\b" standalone catches a heading of just "Roles"; the compound
  // pattern catches "Roles and Responsibilities", "Roles & Accountabilities", etc.
  // "escalation\w*" catches "Escalation Matrix", "Escalation Path", "Escalation Chain".
  { field: "roles_responsibilities", re: /\b(roles?\s*(and|&|\/)\s*(?:responsibilit|accountabilit)\w*|roles?\b|governance|organization|raci|stakeholder|accountability|escalation\w*)/i },
  // compliance: added slas?, service\s*level\w*, metrics?, targets?, performance\s*standard\w*
  { field: "compliance_exceptions",  re: /\b(compliance|kpis?|exceptions?|enforcement|audit|penalt|violation|consequence|non.?compliance|slas?|service\s*level\w*|metrics?|targets?|performance\s*standard\w*)\b/i },
  // references: "doc\w*" and "polic\w*" consume the full word so \b lands at the true
  // word end — fixes "related\s*doc\b" failing on "Related Documents".
  { field: "references", re: /\b(references?|related\s*doc\w*|related\s*polic\w*|see\s*also|appendix|annex|supporting\s*doc\w*)\b/i },
  { field: "revision_history", re: /\b(revision\s*history|change\s*log|version\s*history|document\s*(history|control|information)|amendment\s*record)/i },
  { field: "policy_statement", re: /\b(policy(\s*statement)?|rules?|principles?|standards?|requirements?)\b/i },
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

/**
 * Last-resort content heuristic for segments that didn't match any heading pattern
 * even after level-based inheritance.  Only applied to "unknown" segments AFTER
 * resolveFields() has already run.
 *
 * Logic (in priority order):
 *   1. Contains a numbered/bulleted step list + process verbs → procedures
 *   2. Contains "responsible for" / "accountable for" style text → roles
 *   3. Truly unknown → stays as-is (goes to policy_statement)
 */
function routeUnknownByContent(segs: DocSegment[]): {
  extraProcSegs: DocSegment[];
  extraRolesSegs: DocSegment[];
  trueUnknownSegs: DocSegment[];
} {
  const extraProcSegs: DocSegment[] = [];
  const extraRolesSegs: DocSegment[] = [];
  const trueUnknownSegs: DocSegment[] = [];

  for (const seg of segs) {
    const text = stripHtml(seg.htmlContent);

    // Numbered-step list OR action verbs common in procedure sections
    const hasNumberedSteps = /(?:^|\n)\s*\d+[\.\)]\s+\S/.test(text);
    const hasProcedureVerbs = /\b(submit|request|obtain|book|arrange|reimburse|provision|install|register|apply\s+for|complete\s+the|fill\s+in|attach|send\s+to|forward\s+to|follow\s+up|seek\s+approval)\b/i.test(text);

    // Role/accountability language
    const hasRoleKeywords = /\b(responsible\s+for|accountable\s+for|shall\s+(approve|review|monitor|conduct|maintain|ensure|verify)|is\s+responsible|owned\s+by|managed\s+by)\b/i.test(text);

    if ((hasNumberedSteps || hasProcedureVerbs) && text.length > 150) {
      extraProcSegs.push({ ...seg, field: "procedures" });
    } else if (hasRoleKeywords && text.length < 3000) {
      extraRolesSegs.push({ ...seg, field: "roles_responsibilities" });
    } else {
      trueUnknownSegs.push(seg);
    }
  }

  return { extraProcSegs, extraRolesSegs, trueUnknownSegs };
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

  // Unknown segments: try content heuristics before falling through to policy_statement
  const { extraProcSegs, extraRolesSegs, trueUnknownSegs } = routeUnknownByContent(byField.get("unknown") ?? []);

  // Policy statement — only genuine policy sections + truly unclassifiable content
  const stmtSegs = [...(byField.get("policy_statement") ?? []), ...trueUnknownSegs];
  if (stmtSegs.length) result.policy_statement = textOf(stmtSegs);
  else if (segments.length === 0) result.policy_statement = stripHtml(preamble).trim();

  const procSegs = [...(byField.get("procedures") ?? []), ...extraProcSegs];
  if (procSegs.length) result.procedures = parseProcedures(procSegs);

  const rolesSegs = [...(byField.get("roles_responsibilities") ?? []), ...extraRolesSegs];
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

COMBINED HEADINGS — split the content at the logical boundary:
- A section titled "Purpose and Scope" or "Purpose & Scope": sentences about objectives/goals → "purpose"; sentences about applicability, who it covers, geographic/organisational reach → "scope".
- A section titled "Background and Purpose" or "Introduction and Scope": apply the same split.

TABLE ROUTING — when a heading is followed by a table, route the table content to the correct field:
- Heading matches "Definitions", "Key Terms", "Glossary", "Terminology" → "definitions" array [{term, definition}]. Extract EVERY row verbatim.
- Heading matches "SLA", "Service Level Agreement", "KPI", "Metrics", "Targets", "Performance Standards" → "compliance_exceptions" string. Preserve column headers and all rows.
- Heading matches "Escalation", "Escalation Matrix", "Escalation Path", "Escalation Chain" → "roles_responsibilities" string. Include all levels/tiers verbatim.
- Heading matches "Roles", "Responsibilities", "RACI", "Governance", "Accountability" → "roles_responsibilities" string.
- Heading matches "Revision History", "Version History", "Document Control", "Change Log", "Amendment Record" → "revision_history" array [{version, date, author, changes}].
- Heading matches "References", "Related Documents", "Related Policies", "See Also", "Appendix" → "references" array [{title, url?}].

FIELD ROUTING RULES:
- "compliance_exceptions" captures: SLAs, KPIs, metrics, targets, enforcement rules, penalty/consequence clauses, audit criteria, exception-handling procedures.
- "roles_responsibilities" captures: named roles with duties, escalation chains/matrices, RACI tables, accountability frameworks.
- "policy_statement" contains ONLY the core policy rules/principles (numbered clauses, guiding principles, standards). Do NOT put SLA tables, escalation matrices, or role tables here.
- "scope" must be non-empty if the document mentions who/what the policy applies to — even if merged with Purpose in a combined heading.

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
// --- DOCX AI fallback helpers ------------------------------------------------
// Convert sectioned HTML to structured plain text (headings, bullets and table
// rows preserved) so the AI parser can route sections/tables correctly.
function htmlToAiText(html: string): string {
  return htmlDecode(
    html
      .replace(/<h([1-6])[^>]*>/gi, "\n\n## ")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, " | ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  ).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

// Total characters of substantive content captured by a parse. Used to detect a
// lossy deterministic parse and decide whether to fall back to the AI parser.
function capturedTextLength(p: ParsedPolicy): number {
  let n = (p.purpose ?? "").length + (p.scope ?? "").length + (p.policy_statement ?? "").length
        + (p.roles_responsibilities ?? "").length + (p.compliance_exceptions ?? "").length;
  for (const d of p.definitions ?? []) n += (d.term?.length ?? 0) + (d.definition?.length ?? 0);
  for (const s of p.procedures ?? []) n += (s.step?.length ?? 0) + (s.description?.length ?? 0);
  for (const r of p.references ?? []) n += (r.title?.length ?? 0);
  for (const h of p.revision_history ?? []) n += (h.changes?.length ?? 0);
  return n;
}

// Prefer the AI's richer content fields; keep whichever metadata each parser found.
function mergeParsed(base: ParsedPolicy, ai: ParsedPolicy): ParsedPolicy {
  const has = (v: unknown) =>
    v !== undefined && v !== null &&
    !(Array.isArray(v) && v.length === 0) &&
    !(typeof v === "string" && v.trim() === "");
  const aiFirst   = <K extends keyof ParsedPolicy>(k: K): ParsedPolicy[K] => (has(ai[k]) ? ai[k] : base[k]);
  const baseFirst = <K extends keyof ParsedPolicy>(k: K): ParsedPolicy[K] => (has(base[k]) ? base[k] : ai[k]);
  return {
    title: base.title || ai.title,
    doc_id: baseFirst("doc_id"), version: baseFirst("version"),
    effective_date: baseFirst("effective_date"), review_date: baseFirst("review_date"),
    owner: baseFirst("owner"),
    purpose: aiFirst("purpose"), scope: aiFirst("scope"), definitions: aiFirst("definitions"),
    policy_statement: aiFirst("policy_statement"), procedures: aiFirst("procedures"),
    roles_responsibilities: aiFirst("roles_responsibilities"),
    compliance_exceptions: aiFirst("compliance_exceptions"),
    references: aiFirst("references"), revision_history: aiFirst("revision_history"),
    tags: aiFirst("tags"),
  };
}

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

      // docxToSectionedHtml uses an extended mammoth styleMap (covers MdHeading*,
      // Title, Section Heading, etc.) plus promotes bold/numbered paragraphs to <h2>
      // so the section splitter can detect them even when the document doesn't use
      // standard Word heading styles.
      const html = await docxToSectionedHtml(file.buffer);
      if (!html.trim()) return void res.status(422).json({ message: "No readable content found in the file." });
      if (html.length > 2_000_000) return void res.status(422).json({ message: "File content is too large to process." });

      const parsed = parseDocxHtml(html, file.originalname);

      // Coverage check: if the deterministic parser captured less than half of the
      // document (e.g. multi-section leave/HR policies where tables and many H2
      // sections confuse it), fall back to the AI parser and merge the results so
      // metadata (doc ref, version, dates) from the deterministic pass is kept.
      const sourceLen   = stripHtml(html).replace(/\s+/g, " ").trim().length;
      const capturedLen = capturedTextLength(parsed);
      if (sourceLen > 600 && capturedLen < sourceLen * 0.5) {
        try {
          const aiParsed = await parseWithAI(htmlToAiText(html), file.originalname);
          if (capturedTextLength(aiParsed) > capturedLen) {
            return void res.json({ filename: file.originalname, parsed: mergeParsed(parsed, aiParsed) });
          }
        } catch (e) { console.error("docx AI fallback failed:", e); }
      }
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
      // pdf-parse v2 uses a class-based API: new PDFParse({ data: buffer }).getText()
      // The old v1 pattern (pdfMod.default ?? pdfMod)(buffer) no longer works.
      const { PDFParse } = await import("pdf-parse") as any;
      const parser = new PDFParse({ data: file.buffer });
      const result = await parser.getText();
      const rawText: string = result.text ?? "";
      if (rawText.length > 500_000) return void res.status(422).json({ message: "File content is too large to process." });
      text = rawText;

    } else {
      return void res.status(400).json({ message: `Unsupported file type: .${ext}` });
    }

    if (!text.trim()) return void res.status(422).json({ message: "No readable text found in the file." });

    const parsed = await parseWithAI(text.trim(), file.originalname);
    res.json({ filename: file.originalname, parsed });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const stack   = err instanceof Error ? err.stack : undefined;
    console.error("[PDF Import Error]", {
      filename: (req.file?.originalname ?? "unknown"),
      size:     req.file?.size,
      mimetype: req.file?.mimetype,
      error:    message,
      stack,
    });
    res.status(500).json({
      message: "Failed to extract content from file",
      detail:  message,
      hint:    "PDF may be encrypted, image-only (scanned), or use unsupported features. Try re-saving from Word as 'PDF' or upload as DOCX instead.",
    });
  }
});

// ─── POST /policies/:id/reparse — re-upload source file, re-parse in place ───
router.post("/policies/:id/reparse", requireAuth, requireRole("MANAGER", "SUPER_ADMIN"), upload.single("file"), async (req, res) => {
  try {
    const user = req.user!;
    const id   = Number(req.params.id);

    // Check policy exists
    const existing = rows<Record<string, unknown>>(
      await db.execute(sql`SELECT id, department_id FROM policies WHERE id = ${id}`)
    )[0];
    if (!existing) return void res.status(404).json({ message: "Policy not found" });

    // Authorization — non-admin managers can only reparse their own dept's policies
    if (user.role !== "SUPER_ADMIN") {
      const owns = await managerOwnsDept(id, user.departmentId ?? null);
      if (!owns) return void res.status(403).json({ message: "Not authorized to reparse this policy" });
    }

    const file = req.file;
    if (!file) return void res.status(400).json({ message: "No file uploaded" });

    const ext  = (file.originalname.split(".").pop() ?? "").toLowerCase();
    const mime = file.mimetype.toLowerCase();

    let parsed: ParsedPolicy;

    if (ext === "docx" || mime.includes("wordprocessingml") || mime.includes("word")) {
      const zipErr = inspectZipBomb(file.buffer);
      if (zipErr) return void res.status(422).json({ message: `File rejected: ${zipErr}` });
      const html = await docxToSectionedHtml(file.buffer);
      if (!html.trim()) return void res.status(422).json({ message: "No readable content found in the file." });
      if (html.length > 2_000_000) return void res.status(422).json({ message: "File content is too large to process." });
      parsed = parseDocxHtml(html, file.originalname);
    } else {
      let text = "";
      if (ext === "txt" || mime === "text/plain") {
        text = file.buffer.toString("utf-8");
      } else if (ext === "pdf" || mime === "application/pdf") {
        const { PDFParse } = await import("pdf-parse") as any;
        const parser = new PDFParse({ data: file.buffer });
        const result = await parser.getText();
        text = result.text ?? "";
        if (text.length > 500_000) return void res.status(422).json({ message: "File content is too large to process." });
      } else if (ext === "xls") {
        return void res.status(400).json({ message: "Legacy .xls format is not supported. Please save as .xlsx." });
      } else if (ext === "xlsx" || mime.includes("spreadsheet") || mime.includes("excel")) {
        const zipErr = inspectZipBomb(file.buffer);
        if (zipErr) return void res.status(422).json({ message: `File rejected: ${zipErr}` });
        const ExcelJS = await import("exceljs");
        const wb = new ExcelJS.Workbook();
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-expect-error exceljs Buffer type predates Node generic Buffer
        await wb.xlsx.load(file.buffer);
        const lines: string[] = [];
        let sheetCount = 0, totalChars = 0, bombed = false;
        wb.eachSheet((ws) => {
          if (bombed || sheetCount >= 10) return;
          sheetCount++;
          const csvRows: string[] = [];
          let rowCount = 0;
          ws.eachRow((row) => {
            if (rowCount >= 2000) return;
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
            if (totalChars > 500_000) { bombed = true; return; }
            lines.push(chunk);
          }
        });
        if (bombed) return void res.status(422).json({ message: "File content is too large to process." });
        text = lines.join("\n\n");
      } else {
        return void res.status(400).json({ message: `Unsupported file type: .${ext}` });
      }
      if (!text.trim()) return void res.status(422).json({ message: "No readable text found in the file." });
      parsed = await parseWithAI(text.trim(), file.originalname);
    }

    // Build update fields from parsed result
    const defsStr    = JSON.stringify(parsed.definitions  ?? []);
    const procsStr   = JSON.stringify(parsed.procedures   ?? []);
    const refsStr    = JSON.stringify(parsed.references   ?? []);
    const revHistStr = JSON.stringify(parsed.revision_history ?? []);
    const tagsArr    = Array.isArray(parsed.tags) ? parsed.tags as string[] : [];
    const tagsLiteral = `{${tagsArr.map(t => escapePgArrayElement(String(t))).join(",")}}`;

    const r = await db.execute(sql`
      UPDATE policies SET
        purpose                = ${String(parsed.purpose                ?? "")},
        scope                  = ${String(parsed.scope                  ?? "")},
        definitions            = ${defsStr}::jsonb,
        policy_statement       = ${String(parsed.policy_statement       ?? "")},
        procedures             = ${procsStr}::jsonb,
        roles_responsibilities = ${String(parsed.roles_responsibilities ?? "")},
        compliance_exceptions  = ${String(parsed.compliance_exceptions  ?? "")},
        "references"           = ${refsStr}::jsonb,
        revision_history       = ${revHistStr}::jsonb,
        tags                   = ${tagsLiteral}::text[],
        original_file          = ${file.buffer},
        original_filename      = ${file.originalname},
        original_mimetype      = ${file.mimetype},
        updated_at             = NOW()
      WHERE id = ${id}
      RETURNING id, title, doc_id, category, department_id, version,
                effective_date, review_date, owner, status,
                purpose, scope, definitions, policy_statement, procedures,
                roles_responsibilities, compliance_exceptions,
                "references", revision_history, tags,
                original_filename, original_mimetype,
                created_at, updated_at
    `);

    const saved = rows(r)[0];
    if (!saved) return void res.status(404).json({ message: "Policy not found after update" });

    // Regenerate clauses from updated policy_statement
    const newStmt = String(parsed.policy_statement ?? "");
    if (newStmt.trim()) {
      syncClauses(id, newStmt).catch(e => console.error("syncClauses error:", e));
    }

    res.json(saved);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[Reparse Error]", { id: req.params.id, error: message });
    res.status(500).json({ message: "Failed to reparse policy", detail: message });
  }
});

export default router;
