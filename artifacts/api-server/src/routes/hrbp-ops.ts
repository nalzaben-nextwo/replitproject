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
  // Primary lookup: by the 'HRBP' code stamped during migrations
  const [byCode] = await db
    .select({ id: departmentsTable.id })
    .from(departmentsTable)
    .where(eq(departmentsTable.code, "HRBP"))
    .limit(1);
  if (byCode) return byCode.id;

  // Fallback: match any department whose name contains 'hrbp' (handles
  // departments created after the last migration run, before the server
  // restarts and stamps the code again)
  const fallback = await db.execute(sql`
    SELECT id FROM departments WHERE LOWER(name) LIKE '%hrbp%' LIMIT 1
  `);
  const row = (fallback as unknown as { rows?: Array<{ id: number }> }).rows?.[0];
  return row?.id ?? null;
}

async function requireHrbpAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return void res.status(401).json({ error: "Unauthorized" });
  if (req.user.role === "SUPER_ADMIN" || req.user.role === "MANAGER") return next();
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
// Accepts optional ?year=&quarter= query params.
// Falls back to the most recently imported snapshot when params are absent.
router.get(
  "/hrbp-ops/snapshot",
  requireAuth,
  requireRole("SUPER_ADMIN", "MANAGER", "EMPLOYEE"),
  requireHrbpAccess,
  async (req, res) => {
    try {
      const year    = req.query.year    ? Number(req.query.year)    : null;
      const quarter = req.query.quarter ? Number(req.query.quarter) : null;

      let result;
      if (year !== null && quarter !== null) {
        result = await db.execute(sql`
          SELECT data, report_date, imported_at, year, quarter
          FROM hrbp_snapshot
          WHERE year = ${year} AND quarter = ${quarter}
          LIMIT 1
        `);
      } else {
        result = await db.execute(sql`
          SELECT data, report_date, imported_at, year, quarter
          FROM hrbp_snapshot
          ORDER BY imported_at DESC
          LIMIT 1
        `);
      }

      const row = rows(result)[0] as
        | { data: unknown; report_date: string; imported_at: string; year: number; quarter: number }
        | undefined;

      if (!row) return void res.json({ data: null, reportDate: null, year: year ?? null, quarter: quarter ?? null });
      res.json({
        data:       row.data,
        reportDate: row.report_date,
        importedAt: row.imported_at,
        year:       row.year,
        quarter:    row.quarter,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to fetch HRBP snapshot" });
    }
  },
);

// ─── POST /hrbp-ops/snapshot ──────────────────────────────────────────────────
// Upserts the snapshot for the given (year, quarter). Both are required.
router.post(
  "/hrbp-ops/snapshot",
  requireAuth,
  requireRole("SUPER_ADMIN", "MANAGER"),
  requireHrbpAccess,
  async (req, res) => {
    try {
      const { data, reportDate, year, quarter } = req.body as {
        data: unknown; reportDate?: string; year?: number; quarter?: number;
      };
      if (!data) return void res.status(400).json({ message: "Missing data field" });

      const now = new Date();
      const yr  = year    ?? now.getFullYear();
      const q   = quarter ?? Math.ceil((now.getMonth() + 1) / 3);
      const date = reportDate ?? now.toISOString().slice(0, 10);

      const result = await db.execute(sql`
        INSERT INTO hrbp_snapshot (year, quarter, report_date, data)
        VALUES (${yr}, ${q}, ${date}::date, ${JSON.stringify(data)}::jsonb)
        ON CONFLICT (year, quarter)
        DO UPDATE SET data = EXCLUDED.data, report_date = EXCLUDED.report_date, imported_at = NOW()
        RETURNING id
      `);
      const inserted = rows(result)[0] as { id: number } | undefined;
      res.json({ ok: true, id: inserted?.id, year: yr, quarter: q });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to import HRBP snapshot" });
    }
  },
);

// ─── DELETE /hrbp-ops/snapshot ────────────────────────────────────────────────
// Deletes the snapshot for a specific (year, quarter).
router.delete(
  "/hrbp-ops/snapshot",
  requireAuth,
  requireRole("SUPER_ADMIN", "MANAGER"),
  requireHrbpAccess,
  async (req, res) => {
    try {
      const { year, quarter } = req.body as { year?: number; quarter?: number };
      if (!year || !quarter) return void res.status(400).json({ message: "year and quarter required" });
      const result = await db.execute(sql`
        DELETE FROM hrbp_snapshot WHERE year = ${year} AND quarter = ${quarter}
      `);
      const deleted = (result as unknown as { rowCount?: number }).rowCount ?? 0;
      res.json({ ok: true, deleted });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to delete HRBP snapshot" });
    }
  },
);

export default router;
