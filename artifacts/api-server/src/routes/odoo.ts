import { Router, type IRouter } from "express";
import type { Request, Response } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";
import { odooConfigured, odooAuth, runOdooHrSync, getHrKpiData, getClientBranches } from "../lib/odoo";

const router: IRouter = Router();

// GET /odoo/status - connection test + last sync info
router.get("/odoo/status", requireAuth, requireRole("MANAGER", "SUPER_ADMIN"), async (_req: Request, res: Response) => {
  if (!(await odooConfigured())) {
    res.status(503).json({ configured: false, connected: false, message: "Odoo is not configured. Set ODOO_URL, ODOO_DB, ODOO_USER, ODOO_PASSWORD secrets." });
    return;
  }
  try {
    const uid = await odooAuth();
    const last = (await db.execute(sql`SELECT year, month, metrics, synced_at FROM odoo_hr_snapshots ORDER BY synced_at DESC LIMIT 1`)) as unknown as { rows?: unknown[] };
    res.json({ configured: true, connected: true, uid, lastSync: last.rows?.[0] ?? null });
  } catch (e) {
    res.status(502).json({ configured: true, connected: false, message: e instanceof Error ? e.message : "Odoo connection failed" });
  }
});

// GET /odoo/snapshots?year=2026 - synced metrics for dashboards
router.get("/odoo/snapshots", requireAuth, async (req: Request, res: Response) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const rows = (await db.execute(sql`SELECT year, month, metrics, synced_at FROM odoo_hr_snapshots WHERE year = ${year} ORDER BY month`)) as unknown as { rows?: unknown[] };
  res.json({ year, snapshots: rows.rows ?? [] });
});

// POST /odoo/sync?year=&month= - manual sync trigger
router.post("/odoo/sync", requireAuth, requireRole("MANAGER", "SUPER_ADMIN"), async (req: Request, res: Response) => {
  if (!(await odooConfigured())) {
    res.status(503).json({ message: "Odoo is not configured. Set ODOO_URL, ODOO_DB, ODOO_USER, ODOO_PASSWORD secrets." });
    return;
  }
  const now = new Date();
  const year = Number(req.query.year) || now.getFullYear();
  const month = Number(req.query.month) || now.getMonth() + 1;
  if (year < 2000 || year > 2100 || month < 1 || month > 12) {
    res.status(400).json({ message: "Invalid year/month" });
    return;
  }
  try {
    const metrics = await runOdooHrSync(year, month);
    res.json({ year, month, metrics });
  } catch (e) {
    res.status(502).json({ message: e instanceof Error ? e.message : "Odoo sync failed" });
  }
});


// GET /odoo/branches - client branches for the portal multi-select
router.get("/odoo/branches", requireAuth, requireRole("MANAGER", "SUPER_ADMIN"), async (_req: Request, res: Response) => {
  if (!(await odooConfigured())) { res.status(503).json({ message: "Odoo is not configured." }); return; }
  try {
    res.json({ branches: await getClientBranches() });
  } catch (e) {
    res.status(502).json({ message: e instanceof Error ? e.message : "Odoo error" });
  }
});

// GET /odoo/hr-kpi?year=&branchIds=2,4,1,40 - computed HR KPIs (read-only, no Odoo changes)
router.get("/odoo/hr-kpi", requireAuth, requireRole("MANAGER", "SUPER_ADMIN"), async (req: Request, res: Response) => {
  if (!(await odooConfigured())) { res.status(503).json({ message: "Odoo is not configured." }); return; }
  const year = Number(req.query.year) || new Date().getFullYear();
  const branchIds = String(req.query.branchIds || "")
    .split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
  try {
    res.json(await getHrKpiData(year, branchIds));
  } catch (e) {
    res.status(502).json({ message: e instanceof Error ? e.message : "Odoo error" });
  }
});

export default router;
