import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function rows(r: unknown): unknown[] {
  return (r as { rows?: unknown[] }).rows ?? [];
}

// ─── GET /policies ─────────────────────────────────────────────────────────────
router.get("/policies", requireAuth, async (_req, res) => {
  try {
    const r = await db.execute(sql`SELECT * FROM policies ORDER BY category, created_at`);
    res.json(rows(r));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to fetch policies" }); }
});

// ─── GET /policies/:id ────────────────────────────────────────────────────────
router.get("/policies/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const r = await db.execute(sql`SELECT * FROM policies WHERE id = ${id}`);
    const policy = rows(r)[0];
    if (!policy) return void res.status(404).json({ message: "Not found" });
    res.json(policy);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed" }); }
});

// ─── POST /policies ────────────────────────────────────────────────────────────
router.post("/policies", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const { title, doc_id, category, version, effective_date, owner, content } = req.body as Record<string, unknown>;
    if (!title) return void res.status(400).json({ message: "title required" });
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
router.patch("/policies/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { title, doc_id, category, version, effective_date, owner, content } = req.body as Record<string, unknown>;
    const contentStr = JSON.stringify(content ?? []);
    const r = await db.execute(sql`
      UPDATE policies SET
        title          = COALESCE(${title ? String(title) : null}, title),
        doc_id         = COALESCE(${doc_id !== undefined ? String(doc_id) : null}, doc_id),
        category       = COALESCE(${category ? String(category) : null}, category),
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
router.delete("/policies/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.execute(sql`DELETE FROM policies WHERE id = ${id}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to delete policy" }); }
});

export default router;
