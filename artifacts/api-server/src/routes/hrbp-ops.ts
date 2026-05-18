import { Router, type IRouter } from "express";
import type { Request, Response, NextFunction } from "express";
import { db, departmentsTable } from "@workspace/db";
import { sql, eq } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function rows(r: unknown): unknown[] {
  return (r as { rows?: unknown[] }).rows ?? [];
}

async function resolveHrbpDeptId(): Promise<number | null> {
  const [dept] = await db
    .select({ id: departmentsTable.id })
    .from(departmentsTable)
    .where(eq(departmentsTable.code, "HRBP"))
    .limit(1);
  return dept?.id ?? null;
}

async function requireHrbpAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: "Unauthorized" });
  if (req.user.role === "SUPER_ADMIN") return next();
  try {
    const deptId = await resolveHrbpDeptId();
    if (deptId === null || req.user.departmentId !== deptId) {
      return void res.status(403).json({ error: "HRBP department access only" });
    }
    return next();
  } catch {
    return void res.status(500).json({ error: "Failed to verify department access" });
  }
}

// ─── GET /hrbp-ops/snapshot ───────────────────────────────────────────────────
// Returns the latest imported HRBP snapshot (all tabs data).
router.get(
  "/hrbp-ops/snapshot",
  requireAuth,
  requireRole("SUPER_ADMIN", "MANAGER"),
  requireHrbpAccess,
  async (_req, res) => {
    try {
      const result = await db.execute(sql`
        SELECT data, report_date, imported_at
        FROM hrbp_snapshot
        ORDER BY imported_at DESC
        LIMIT 1
      `);
      const row = rows(result)[0] as
        | { data: unknown; report_date: string; imported_at: string }
        | undefined;
      if (!row) return void res.json({ data: null, reportDate: null });
      res.json({ data: row.data, reportDate: row.report_date, importedAt: row.imported_at });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to fetch HRBP snapshot" });
    }
  },
);

// ─── POST /hrbp-ops/snapshot ──────────────────────────────────────────────────
// Imports a new HRBP snapshot (JSON body matching the snapshot data shape).
router.post(
  "/hrbp-ops/snapshot",
  requireAuth,
  requireRole("SUPER_ADMIN", "MANAGER"),
  requireHrbpAccess,
  async (req, res) => {
    try {
      const { data, reportDate } = req.body as { data: unknown; reportDate?: string };
      if (!data) return void res.status(400).json({ message: "Missing data field" });
      const date = reportDate ?? new Date().toISOString().slice(0, 10);
      const result = await db.execute(sql`
        INSERT INTO hrbp_snapshot (report_date, data)
        VALUES (${date}::date, ${JSON.stringify(data)}::jsonb)
        RETURNING id
      `);
      const inserted = rows(result)[0] as { id: number } | undefined;
      res.json({ ok: true, id: inserted?.id });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to import HRBP snapshot" });
    }
  },
);

export default router;
