import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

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
// MANAGER → only category that matches their department
router.post("/policies", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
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
// MANAGER → only their department's policies
router.patch("/policies/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const id = Number(req.params.id);

    if (user.role !== "SUPER_ADMIN") {
      const deptName = await getUserDeptName(user.departmentId ?? null);
      const owns = await managerOwnsDept(id, deptName);
      if (!owns) return void res.status(403).json({ message: "Not authorized to edit this policy" });
    }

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

export default router;
