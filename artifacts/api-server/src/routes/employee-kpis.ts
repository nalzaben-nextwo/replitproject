import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function rows<T = Record<string, unknown>>(r: unknown): T[] {
  return (r as { rows?: T[] }).rows ?? [];
}

/** Get the department id for a user. */
async function getUserDept(userId: number): Promise<number | null> {
  const r = rows<{ department_id: number | null }>(
    await db.execute(sql`SELECT department_id FROM users WHERE id = ${userId}`)
  );
  return r[0]?.department_id ?? null;
}

// Server-side scoring (authoritative). achievement %: higher-is-better -> actual/target,
// lower-is-better -> target/actual. Always CAPPED AT 100% so overperformance cannot mask misses.
type KpiRow = { target?: unknown; actual?: unknown; weight?: unknown; direction?: unknown };
const VALID_STATUS = ["ON_TRACK", "AT_RISK", "ACHIEVED", "MISSED", "NA"];
const VALID_DIRECTION = ["higher", "lower"];
function achievementOf(k: KpiRow): number | null {
  const target = Number(k.target);
  const actual = k.actual === null || k.actual === undefined || k.actual === "" ? null : Number(k.actual);
  if (actual === null || !Number.isFinite(actual)) return null;
  if (!Number.isFinite(target) || target <= 0) return null;
  const lower = String(k.direction ?? "higher") === "lower";
  const pct = lower ? (actual <= 0 ? 100 : (target / actual) * 100) : (actual / target) * 100;
  return Math.round(Math.min(pct, 100) * 10) / 10;
}
function statusOf(a: number | null): string {
  if (a === null) return "NA";
  if (a >= 100) return "ACHIEVED";
  if (a >= 80) return "ON_TRACK";
  if (a >= 60) return "AT_RISK";
  return "MISSED";
}
function overallScore(list: KpiRow[]): number | null {
  let wSum = 0, wActive = 0;
  for (const k of list) {
    const a = achievementOf(k); const w = Number(k.weight);
    if (a === null || !Number.isFinite(w) || w <= 0) continue;
    wSum += a * w; wActive += w;
  }
  return wActive > 0 ? Math.round((wSum / wActive) * 10) / 10 : null;
}
function enrich<T extends KpiRow>(list: T[]): (T & { achievement: number | null; derived_status: string; score: number | null; total_weight: number })[] {
  const score = overallScore(list);
  const total_weight = list.reduce((s, k) => s + (Number.isFinite(Number(k.weight)) ? Number(k.weight) : 0), 0);
  return list.map(k => { const a = achievementOf(k); return { ...k, achievement: a, derived_status: statusOf(a), score, total_weight }; });
}

// ─── GET /employee-kpis ────────────────────────────────────────────────────────
// employee → own KPIs only
// manager  → all KPIs for users in their department (optional ?userId=X filter)
// admin    → all KPIs (optional ?userId=X or ?departmentId=X filter)
router.get("/employee-kpis", requireAuth, async (req, res) => {
  try {
    const me = req.user!;
    const { year, period, period_number, userId, departmentId } = req.query as Record<string, string | undefined>;

    // Build base conditions
    const yearCond    = year          ? sql`AND ek.year = ${Number(year)}` : sql``;
    const periodCond  = period        ? sql`AND ek.period = ${period}` : sql``;
    const pNumCond    = period_number ? sql`AND ek.period_number = ${Number(period_number)}` : sql``;

    if (me.role === "SUPER_ADMIN") {
      const deptCond   = departmentId ? sql`AND u.department_id = ${Number(departmentId)}` : sql``;
      const userCond   = userId       ? sql`AND ek.user_id = ${Number(userId)}` : sql``;
      const r = await db.execute(sql`
        SELECT ek.*,
               u.username, u.email, u.avatar_emoji, u.department_id,
               d.name AS department_name
        FROM employee_kpis ek
        JOIN users u ON u.id = ek.user_id
        LEFT JOIN departments d ON d.id = u.department_id
        WHERE 1=1 ${deptCond} ${userCond} ${yearCond} ${periodCond} ${pNumCond}
        ORDER BY ek.year DESC, ek.period_number DESC, ek.created_at DESC
      `);
      return void res.json(enrich(rows(r)));
    }

    if (me.role === "MANAGER") {
      const myDept = await getUserDept(me.id);
      if (!myDept) return void res.json([]);
      const userCond = userId ? sql`AND ek.user_id = ${Number(userId)}` : sql``;
      const r = await db.execute(sql`
        SELECT ek.*,
               u.username, u.email, u.avatar_emoji, u.department_id,
               d.name AS department_name
        FROM employee_kpis ek
        JOIN users u ON u.id = ek.user_id
        LEFT JOIN departments d ON d.id = u.department_id
        WHERE u.department_id = ${myDept} ${userCond} ${yearCond} ${periodCond} ${pNumCond}
        ORDER BY ek.year DESC, ek.period_number DESC, ek.created_at DESC
      `);
      return void res.json(enrich(rows(r)));
    }

    // Employee — own only
    const r = await db.execute(sql`
      SELECT ek.*,
             u.username, u.email, u.avatar_emoji, u.department_id,
             d.name AS department_name
      FROM employee_kpis ek
      JOIN users u ON u.id = ek.user_id
      LEFT JOIN departments d ON d.id = u.department_id
      WHERE ek.user_id = ${me.id} ${yearCond} ${periodCond} ${pNumCond}
      ORDER BY ek.year DESC, ek.period_number DESC, ek.created_at DESC
    `);
    res.json(enrich(rows(r)));
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to fetch KPIs" }); }
});

// ─── POST /employee-kpis ───────────────────────────────────────────────────────
router.post("/employee-kpis", requireAuth, async (req, res) => {
  try {
    const me = req.user!;

    if (me.role === "EMPLOYEE") {
      return void res.status(403).json({ message: "Employees cannot create KPI records. Your manager will add KPIs for you." });
    }

    const {
      user_id, title, category = "General", unit = "%",
      target = 100, actual, weight = 0, direction = "higher",
      period = "monthly", year = new Date().getFullYear(),
      period_number = 1, notes = "", status = "ON_TRACK"
    } = req.body as Record<string, unknown>;

    // Determine the owner:
    //   SUPER_ADMIN → can create for any user
    //   MANAGER     → can create for users within their own department only
    let ownerId = me.id;
    if (user_id && me.role === "SUPER_ADMIN") {
      ownerId = Number(user_id);
    } else if (user_id && me.role === "MANAGER") {
      const targetUserId = Number(user_id);
      const targetDept = await getUserDept(targetUserId);
      const myDept = await getUserDept(me.id);
      if (targetDept === null || myDept === null || targetDept !== myDept) {
        return void res.status(403).json({ message: "Managers can only create KPIs for members of their own department" });
      }
      ownerId = targetUserId;
    }

    if (!title) return void res.status(400).json({ message: "title is required" });
    const dir = String(direction);
    if (!VALID_DIRECTION.includes(dir)) return void res.status(400).json({ message: "direction must be 'higher' or 'lower'" });
    if (!VALID_STATUS.includes(String(status))) return void res.status(400).json({ message: "invalid status" });
    if (!Number.isFinite(Number(target)) || Number(target) <= 0) return void res.status(400).json({ message: "target must be a positive number" });
    if (!Number.isFinite(Number(weight)) || Number(weight) < 0 || Number(weight) > 100) return void res.status(400).json({ message: "weight must be between 0 and 100" });

    const r = await db.execute(sql`
      INSERT INTO employee_kpis
        (user_id, title, category, unit, direction, target, actual, weight, period, year, period_number, notes, status, created_at, updated_at)
      VALUES
        (${ownerId}, ${String(title)}, ${String(category)}, ${String(unit)}, ${dir},
         ${Number(target)}, ${actual !== undefined && actual !== null ? Number(actual) : null},
         ${Number(weight)}, ${String(period)}, ${Number(year)}, ${Number(period_number)},
         ${String(notes)}, ${String(status)}, NOW(), NOW())
      RETURNING *
    `);
    res.status(201).json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to create KPI" }); }
});

// ─── PATCH /employee-kpis/:id ──────────────────────────────────────────────────
router.patch("/employee-kpis/:id", requireAuth, async (req, res) => {
  try {
    const me = req.user!;
    const id = Number(req.params.id);

    // Fetch existing record to check ownership
    const existing = rows<{ user_id: number }>(
      await db.execute(sql`SELECT user_id FROM employee_kpis WHERE id = ${id}`)
    )[0];
    if (!existing) return void res.status(404).json({ message: "Not found" });

    // Permission check
    if (me.role === "EMPLOYEE") return void res.status(403).json({ message: "Employees cannot edit KPIs" });
    if (me.role !== "SUPER_ADMIN" && existing.user_id !== me.id) {
      // Managers may edit KPIs belonging to users within their own department
      if (me.role === "MANAGER") {
        const targetDept = await getUserDept(existing.user_id);
        const myDept     = await getUserDept(me.id);
        if (targetDept === null || myDept === null || targetDept !== myDept) {
          return void res.status(403).json({ message: "You can only edit KPIs within your department" });
        }
      } else {
        return void res.status(403).json({ message: "You can only edit your own KPIs" });
      }
    }

    const {
      title, category, unit, target, actual, weight, direction,
      period, year, period_number, notes, status
    } = req.body as Record<string, unknown>;

    if (direction !== undefined && !VALID_DIRECTION.includes(String(direction))) return void res.status(400).json({ message: "direction must be 'higher' or 'lower'" });
    if (status !== undefined && status !== null && !VALID_STATUS.includes(String(status))) return void res.status(400).json({ message: "invalid status" });
    if (target !== undefined && target !== null && (!Number.isFinite(Number(target)) || Number(target) <= 0)) return void res.status(400).json({ message: "target must be a positive number" });
    if (weight !== undefined && weight !== null && (!Number.isFinite(Number(weight)) || Number(weight) < 0 || Number(weight) > 100)) return void res.status(400).json({ message: "weight must be between 0 and 100" });

    const r = await db.execute(sql`
      UPDATE employee_kpis SET
        title         = COALESCE(${title ? String(title) : null}, title),
        category      = COALESCE(${category ? String(category) : null}, category),
        unit          = COALESCE(${unit ? String(unit) : null}, unit),
        direction     = COALESCE(${direction ? String(direction) : null}, direction),
        target        = COALESCE(${target !== undefined ? Number(target) : null}, target),
        actual        = ${actual !== undefined ? (actual !== null ? Number(actual) : null) : sql`actual`},
        weight        = COALESCE(${weight !== undefined ? Number(weight) : null}, weight),
        period        = COALESCE(${period ? String(period) : null}, period),
        year          = COALESCE(${year ? Number(year) : null}, year),
        period_number = COALESCE(${period_number ? Number(period_number) : null}, period_number),
        notes         = COALESCE(${notes !== undefined ? String(notes) : null}, notes),
        status        = COALESCE(${status ? String(status) : null}, status),
        updated_at    = NOW()
      WHERE id = ${id}
      RETURNING *
    `);
    res.json(rows(r)[0]);
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to update KPI" }); }
});

// ─── DELETE /employee-kpis/bulk ───────────────────────────────────────────────
// Deletes all KPIs for a given user + period in one shot (admin / manager only).
router.delete("/employee-kpis/bulk", requireAuth, async (req, res) => {
  try {
    const me = req.user!;
    if (me.role === "EMPLOYEE") return void res.status(403).json({ message: "Insufficient permissions" });

    const { user_id, period, year, period_number } = req.body as {
      user_id: number; period: string; year: number; period_number: number;
    };
    if (!user_id || !period || !year || !period_number) {
      return void res.status(400).json({ message: "user_id, period, year, period_number are required" });
    }

    // Managers can only bulk-delete for members of their own department
    if (me.role !== "SUPER_ADMIN") {
      const dept   = await getUserDept(Number(user_id));
      const myDept = await getUserDept(me.id);
      if (dept === null || myDept === null || dept !== myDept) {
        return void res.status(403).json({ message: "Insufficient permissions" });
      }
    }

    const r = await db.execute(sql`
      DELETE FROM employee_kpis
      WHERE user_id = ${Number(user_id)}
        AND period = ${period}
        AND year = ${Number(year)}
        AND period_number = ${Number(period_number)}
    `);
    res.json({ ok: true, deleted: (r as { rowCount?: number }).rowCount ?? 0 });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to bulk delete KPIs" }); }
});

// ─── DELETE /employee-kpis/:id ─────────────────────────────────────────────────
router.delete("/employee-kpis/:id", requireAuth, async (req, res) => {
  try {
    const me = req.user!;
    const id = Number(req.params.id);

    const existing = rows<{ user_id: number }>(
      await db.execute(sql`SELECT user_id FROM employee_kpis WHERE id = ${id}`)
    )[0];
    if (!existing) return void res.status(404).json({ message: "Not found" });

    // Permission check
    if (me.role === "EMPLOYEE") return void res.status(403).json({ message: "Employees cannot delete KPIs" });
    if (me.role !== "SUPER_ADMIN" && existing.user_id !== me.id) {
      // Managers may delete KPIs belonging to users within their own department
      if (me.role === "MANAGER") {
        const targetDept = await getUserDept(existing.user_id);
        const myDept     = await getUserDept(me.id);
        if (targetDept === null || myDept === null || targetDept !== myDept) {
          return void res.status(403).json({ message: "You can only delete KPIs within your department" });
        }
      } else {
        return void res.status(403).json({ message: "You can only delete your own KPIs" });
      }
    }

    await db.execute(sql`DELETE FROM employee_kpis WHERE id = ${id}`);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ message: "Failed to delete KPI" }); }
});

export default router;
