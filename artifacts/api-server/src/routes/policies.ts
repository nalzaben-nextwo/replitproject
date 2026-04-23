import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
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
async function managerOwnsDept(policyId: number, deptName: string | null): Promise<boolean> {
  if (!deptName) return false;
  const r = rows<{ category: string }>(
    await db.execute(sql`SELECT category FROM policies WHERE id = ${policyId}`)
  );
  if (!r[0]) return false;
  return r[0].category.toLowerCase() === deptName.toLowerCase();
}

// ─── GET /policies ─────────────────────────────────────────────────────────────
// SUPER_ADMIN → all policies
// Everyone else → only policies whose category matches their department name
router.get("/policies", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    if (user.role === "SUPER_ADMIN") {
      const r = await db.execute(sql`SELECT * FROM policies ORDER BY category, created_at`);
      return void res.json(rows(r));
    }
    const deptName = await getUserDeptName(user.departmentId ?? null);
    if (!deptName) return void res.json([]);
    const r = await db.execute(
      sql`SELECT * FROM policies WHERE LOWER(category) = LOWER(${deptName}) ORDER BY created_at`
    );
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to fetch policies" }); }
});

// ─── GET /policies/:id ────────────────────────────────────────────────────────
router.get("/policies/:id", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);
    const r = rows<{ category: string }>(
      await db.execute(sql`SELECT * FROM policies WHERE id = ${id}`)
    );
    const policy = r[0] as (Record<string, unknown> & { category: string }) | undefined;
    if (!policy) return void res.status(404).json({ message: "Not found" });

    if (user.role !== "SUPER_ADMIN") {
      const deptName = await getUserDeptName(user.departmentId ?? null);
      if (!deptName || deptName.toLowerCase() !== policy.category.toLowerCase()) {
        return void res.status(403).json({ message: "Not authorized" });
      }
    }
    res.json(policy);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── POST /policies ────────────────────────────────────────────────────────────
// SUPER_ADMIN → any category
// MANAGER / EMPLOYEE → only category that matches their department
router.post("/policies", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const { title, doc_id, category, version, effective_date, owner, content } = req.body as Record<string, unknown>;
    if (!title) return void res.status(400).json({ message: "title required" });

    if (user.role !== "SUPER_ADMIN") {
      const deptName = await getUserDeptName(user.departmentId ?? null);
      const policyCategory = String(category ?? "");
      if (!deptName || deptName.toLowerCase() !== policyCategory.toLowerCase()) {
        return void res.status(403).json({ message: "You can only create policies for your own department" });
      }
    }

    const contentStr = JSON.stringify(content ?? []);
    const r = await db.execute(sql`
      INSERT INTO policies (title, doc_id, category, version, effective_date, owner, content, created_at, updated_at)
      VALUES (${String(title)}, ${String(doc_id ?? "")}, ${String(category ?? "General")}, ${String(version ?? "1.0")}, ${String(effective_date ?? "")}, ${String(owner ?? "")}, ${contentStr}::jsonb, NOW(), NOW())
      RETURNING *
    `);
    res.status(201).json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to create policy" }); }
});

// ─── PATCH /policies/:id ──────────────────────────────────────────────────────
// SUPER_ADMIN → edit any
// MANAGER / EMPLOYEE → only their department's policies
router.patch("/policies/:id", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);

    if (user.role !== "SUPER_ADMIN") {
      const deptName = await getUserDeptName(user.departmentId ?? null);
      const owns = await managerOwnsDept(id, deptName);
      if (!owns) return void res.status(403).json({ message: "Not authorized to edit this policy" });
    }

    const { title, doc_id, category, version, effective_date, owner, content } = req.body as Record<string, unknown>;

    // Non-admin users must not be allowed to change the category (department mapping).
    // Moving a policy to a different category would inject it into another department's feed.
    if (user.role !== "SUPER_ADMIN" && category !== undefined) {
      const deptName = await getUserDeptName(user.departmentId ?? null);
      if (!deptName || String(category).toLowerCase() !== deptName.toLowerCase()) {
        return void res.status(403).json({ message: "You cannot change the department of a policy" });
      }
    }

    const contentStr = JSON.stringify(content ?? []);
    // Non-SUPER_ADMIN users may never rewrite the category column; it is stripped from their updates.
    const categoryValue = user.role === "SUPER_ADMIN" ? (category ? String(category) : null) : null;
    const r = await db.execute(sql`
      UPDATE policies SET
        title          = COALESCE(${title ? String(title) : null}, title),
        doc_id         = COALESCE(${doc_id !== undefined ? String(doc_id) : null}, doc_id),
        category       = COALESCE(${categoryValue}, category),
        version        = COALESCE(${version ? String(version) : null}, version),
        effective_date = COALESCE(${effective_date !== undefined ? String(effective_date) : null}, effective_date),
        owner          = COALESCE(${owner !== undefined ? String(owner) : null}, owner),
        content        = ${contentStr}::jsonb,
        updated_at     = NOW()
      WHERE id = ${id}
      RETURNING *
    `);
    const policy = rows(r)[0];
    if (!policy) return void res.status(404).json({ message: "Not found" });
    res.json(policy);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to update policy" }); }
});

// ─── DELETE /policies/:id ─────────────────────────────────────────────────────
// SUPER_ADMIN → delete any
// MANAGER → only their department's policies
router.delete("/policies/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);

    if (user.role !== "SUPER_ADMIN") {
      const deptName = await getUserDeptName(user.departmentId ?? null);
      const owns = await managerOwnsDept(id, deptName);
      if (!owns) return void res.status(403).json({ message: "Not authorized to delete this policy" });
    }

    await db.execute(sql`DELETE FROM policies WHERE id = ${id}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to delete policy" }); }
});

// ─── POST /policies/import — extract text from uploaded file ──────────────────
router.post("/policies/import", requireAuth, upload.single("file"), async (req, res) => {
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

    // Parse extracted text into structured sections
    const sections = parseTextIntoSections(text.trim());
    res.json({ text: text.trim(), sections, filename: file.originalname });
  } catch (err) {
    console.error("Policy import error:", err);
    res.status(500).json({ message: "Failed to extract content from file" });
  }
});

/** Convert raw extracted text into policy sections by detecting headings. */
function parseTextIntoSections(text: string): Array<{ title: string; content: string }> {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const sections: Array<{ title: string; content: string }> = [];
  let currentTitle = "";
  let currentBody: string[] = [];

  function flush() {
    const body = currentBody.join("\n").trim();
    if (currentTitle || body) {
      sections.push({ title: currentTitle || "Section", content: body });
    }
    currentBody = [];
    currentTitle = "";
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentBody.length > 0) currentBody.push("");
      continue;
    }
    // Detect headings: ALL CAPS line, numbered "1. Title", or short line ending with ":"
    const isHeading =
      /^\d+[\.\)]\s+\S/.test(trimmed) ||                           // numbered
      /^[A-Z][A-Z\s\-\/&]{4,}$/.test(trimmed) ||                   // ALL CAPS
      (trimmed.length < 80 && trimmed.endsWith(":") && !trimmed.includes(".")) || // ends with colon
      /^#{1,4}\s/.test(trimmed);                                    // markdown heading

    if (isHeading) {
      flush();
      currentTitle = trimmed.replace(/^#{1,4}\s/, "").replace(/:$/, "").trim();
    } else {
      currentBody.push(trimmed);
    }
  }
  flush();

  // If nothing was detected as heading, create one big section
  if (sections.length === 0) {
    return [{ title: "Content", content: text.trim() }];
  }
  return sections.filter(s => s.title || s.content);
}

export default router;
