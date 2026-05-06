import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import {
  calculateGuildScore,
  GUILD_MAP,
  GUILD_CONFIGS,
  getQuarterMonths,
} from "../lib/kpiEngine";
import "../types";

const router: IRouter = Router();

/** Look up a user's department name from the departments table. */
async function getUserDeptName(departmentId: number | null | undefined): Promise<string | null> {
  if (!departmentId) return null;
  const r = await db.execute(sql`SELECT name FROM departments WHERE id = ${departmentId}`);
  const rows = (r as unknown as { rows?: { name: string }[] }).rows ?? [];
  return rows[0]?.name ?? null;
}

/** Resolve the war-room guild (department) for the current user.
 *  - SUPER_ADMIN: use the client-supplied value (they may inspect any dept).
 *  - Everyone else: derive from session, ignoring the client-supplied value.
 */
async function resolveGuild(
  user: { role: string; departmentId?: number | null },
  clientDept: string
): Promise<{ department: string | null; error?: string }> {
  if (user.role === "SUPER_ADMIN") {
    if (!GUILD_MAP[clientDept]) return { department: null, error: `Unknown guild: ${clientDept}` };
    return { department: clientDept };
  }
  const name = await getUserDeptName(user.departmentId);
  if (!name) return { department: null, error: "Your account has no department assigned" };
  if (!GUILD_MAP[name]) return { department: null, error: `Your department (${name}) has no war-room configuration` };
  return { department: name };
}

// ── GET /war-room/data ────────────────────────────────────────────────────────
// Returns calculated guild score + all available guild ids (for the picker)
router.get("/war-room/data", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const year = Number(req.query.year ?? new Date().getFullYear());
    const quarter = Number(req.query.quarter ?? Math.ceil((new Date().getMonth() + 1) / 3));

    const { department, error } = await resolveGuild(user, String(req.query.department ?? ""));
    if (!department) {
      return void res.status(user.role === "SUPER_ADMIN" ? 400 : 403).json({ message: error });
    }

    // Fetch all entries for this dept + year
    const rows = await db.execute(sql`
      SELECT kpi_key, month, CAST(actual_value AS float) AS actual_value
      FROM kpi_entries
      WHERE department = ${department} AND year = ${year}
      ORDER BY month ASC
    `);

    // Group by kpi_key
    const entries: Record<string, Array<{ month: number; actual_value: number }>> = {};
    for (const row of rows.rows as { kpi_key: string; month: number; actual_value: number }[]) {
      if (!entries[row.kpi_key]) entries[row.kpi_key] = [];
      entries[row.kpi_key].push({ month: Number(row.month), actual_value: Number(row.actual_value) });
    }

    const score = calculateGuildScore(department, entries, quarter);
    const guilds = GUILD_CONFIGS.map(g => ({ id: g.id, label: g.label, emoji: g.emoji }));

    // rawEntries lets the UI pre-populate month-specific input fields
    res.json({ score, config: GUILD_MAP[department], guilds, rawEntries: entries });
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to load war room data" });
  }
});

// ── PUT /war-room/entry ───────────────────────────────────────────────────────
// Upsert a monthly KPI actual value + write battle log row
router.put("/war-room/entry", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const { department: clientDepartment, kpi_key, year, month, actual_value } = req.body as {
      department: string; kpi_key: string; year: number; month: number; actual_value: number;
    };
    const userId = user.id;

    const { department, error } = await resolveGuild(user, clientDepartment);
    if (!department) return void res.status(user.role === "SUPER_ADMIN" ? 400 : 403).json({ message: error });
    if (!Number.isFinite(actual_value) || actual_value < 0) return void res.status(400).json({ message: "Invalid value" });
    if (!Number.isInteger(month) || month < 1 || month > 12) return void res.status(400).json({ message: "Invalid month" });

    const kpiConfig = GUILD_MAP[department].kpis.find(k => k.key === kpi_key);
    if (!kpiConfig) return void res.status(400).json({ message: `Unknown KPI: ${kpi_key}` });

    // Get existing value for battle log
    const existing = await db.execute(sql`
      SELECT CAST(actual_value AS float) AS actual_value FROM kpi_entries
      WHERE department = ${department} AND kpi_key = ${kpi_key} AND year = ${year} AND month = ${month}
    `);
    const oldValue = existing.rows.length > 0
      ? Number((existing.rows[0] as { actual_value: number }).actual_value)
      : null;

    // Upsert entry
    await db.execute(sql`
      INSERT INTO kpi_entries (department, kpi_key, year, month, actual_value, updated_by, updated_at)
      VALUES (${department}, ${kpi_key}, ${year}, ${month}, ${actual_value}, ${userId}, NOW())
      ON CONFLICT (department, kpi_key, year, month)
      DO UPDATE SET actual_value = EXCLUDED.actual_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
    `);

    // Write battle log
    await db.execute(sql`
      INSERT INTO kpi_battle_log (department, kpi_key, kpi_label, old_value, new_value, year, month, updated_by)
      VALUES (${department}, ${kpi_key}, ${kpiConfig.label}, ${oldValue ?? null}, ${actual_value}, ${year}, ${month}, ${userId})
    `);

    // Recalculate full score
    const allRows = await db.execute(sql`
      SELECT kpi_key, month, CAST(actual_value AS float) AS actual_value
      FROM kpi_entries WHERE department = ${department} AND year = ${year}
    `);
    const allEntries: Record<string, Array<{ month: number; actual_value: number }>> = {};
    for (const row of allRows.rows as { kpi_key: string; month: number; actual_value: number }[]) {
      if (!allEntries[row.kpi_key]) allEntries[row.kpi_key] = [];
      allEntries[row.kpi_key].push({ month: Number(row.month), actual_value: Number(row.actual_value) });
    }
    const quarter = Math.ceil(month / 3);
    const newScore = calculateGuildScore(department, allEntries, quarter);

    res.json({ newScore });
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to update entry" });
  }
});

// ── GET /war-room/battle-log ──────────────────────────────────────────────────
router.get("/war-room/battle-log", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const year = Number(req.query.year ?? new Date().getFullYear());
    const limit = Math.min(Number(req.query.limit ?? 60), 200);

    const { department, error } = await resolveGuild(user, String(req.query.department ?? ""));
    if (!department) {
      return void res.status(user.role === "SUPER_ADMIN" ? 400 : 403).json({ message: error });
    }

    const rows = await db.execute(sql`
      SELECT
        bl.id, bl.kpi_key, bl.kpi_label,
        CAST(bl.old_value AS float) AS old_value,
        CAST(bl.new_value AS float) AS new_value,
        bl.year, bl.month, bl.created_at,
        u.username AS updated_by_name,
        u."avatarEmoji" AS avatar
      FROM kpi_battle_log bl
      LEFT JOIN users u ON u.id = bl.updated_by
      WHERE bl.department = ${department} AND bl.year = ${year}
      ORDER BY bl.created_at DESC
      LIMIT ${limit}
    `);

    res.json(rows.rows);
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to fetch battle log" });
  }
});

// ── GET /war-room/quests ──────────────────────────────────────────────────────
// Returns approved documents (policies/procedures) accessible to the user
router.get("/war-room/quests", requireAuth, async (req, res) => {
  try {
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const user = req.user!;

    let rows;
    if (user.role === "SUPER_ADMIN") {
      if (departmentId) {
        rows = await db.execute(sql`
          SELECT id, title, content, type, status, "createdAt"
          FROM documents WHERE "departmentId" = ${departmentId} AND status = 'APPROVED'
          ORDER BY "createdAt" DESC
        `);
      } else {
        rows = await db.execute(sql`
          SELECT id, title, content, type, status, "createdAt"
          FROM documents WHERE status = 'APPROVED'
          ORDER BY "createdAt" DESC
        `);
      }
    } else if (user.departmentId) {
      rows = await db.execute(sql`
        SELECT id, title, content, type, status, "createdAt"
        FROM documents WHERE "departmentId" = ${user.departmentId} AND status = 'APPROVED'
        ORDER BY "createdAt" DESC
      `);
    } else {
      rows = { rows: [] };
    }

    res.json(rows.rows);
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to fetch quests" });
  }
});

// ── GET /war-room/scorecard ───────────────────────────────────────────────────
// Returns quarterly KPI scores for ALL guilds for a given year.
// Used by the All-Departments Scorecard page. Restricted to managers and admins.
router.get("/war-room/scorecard", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const year = Number(req.query.year ?? new Date().getFullYear());

    // Fetch all entries for this year across every department
    const rows = await db.execute(sql`
      SELECT department, kpi_key, month, CAST(actual_value AS float) AS actual_value
      FROM kpi_entries
      WHERE year = ${year}
      ORDER BY month ASC
    `);

    // Group by department → kpi_key → list of {month, actual_value}
    const byDept: Record<string, Record<string, Array<{ month: number; actual_value: number }>>> = {};
    for (const row of rows.rows as { department: string; kpi_key: string; month: number; actual_value: number }[]) {
      if (!byDept[row.department]) byDept[row.department] = {};
      if (!byDept[row.department][row.kpi_key]) byDept[row.department][row.kpi_key] = [];
      byDept[row.department][row.kpi_key].push({ month: Number(row.month), actual_value: Number(row.actual_value) });
    }

    // Calculate Q1–Q4 and YTD scores for every guild
    const result = GUILD_CONFIGS.map(guild => {
      const entries = byDept[guild.id] ?? {};
      const quarters = [1, 2, 3, 4].map(q => {
        const score = calculateGuildScore(guild.id, entries, q);
        return {
          quarter: q,
          bossHealthPct: score.bossHealthPct,
          hasData: score.kpis.some(k => k.hasData),
          kpis: score.kpis.map(k => ({
            key: k.config.key,
            label: k.config.label,
            weight: k.config.weight,
            target: k.config.target,
            unit: k.config.unit,
            actual: k.actual,
            progressPct: k.progressPct,
            weightedScore: k.weightedScore,
            hasData: k.hasData,
          })),
        };
      });

      const qtrsWithData = quarters.filter(q => q.hasData);
      const ytdScore = qtrsWithData.length > 0
        ? qtrsWithData.reduce((sum, q) => sum + q.bossHealthPct, 0) / qtrsWithData.length
        : null;

      return {
        id: guild.id,
        label: guild.label,
        emoji: guild.emoji,
        quarters,
        ytdScore,
      };
    });

    res.json({ year, guilds: result });
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Failed to load scorecard" });
  }
});

// ── GET /war-room/export ──────────────────────────────────────────────────────
// Manager/admin CSV export of the battle log
router.get("/war-room/export", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const year = Number(req.query.year ?? new Date().getFullYear());
    const quarter = Number(req.query.quarter ?? Math.ceil((new Date().getMonth() + 1) / 3));

    const { department, error } = await resolveGuild(user, String(req.query.department ?? ""));
    if (!department) {
      return void res.status(user.role === "SUPER_ADMIN" ? 400 : 403).json({ message: error });
    }
    const months = getQuarterMonths(quarter);

    const rows = await db.execute(sql`
      SELECT
        bl.kpi_key, bl.kpi_label,
        CAST(bl.old_value AS float) AS old_value,
        CAST(bl.new_value AS float) AS new_value,
        bl.year, bl.month, bl.created_at,
        u.username AS updated_by
      FROM kpi_battle_log bl
      LEFT JOIN users u ON u.id = bl.updated_by
      WHERE bl.department = ${department} AND bl.year = ${year}
        AND bl.month = ANY(ARRAY[${months[0]}, ${months[1]}, ${months[2]}]::int[])
      ORDER BY bl.created_at DESC
    `);

    const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const lines = [
      `War Room Battle Log — ${department} — Q${quarter} ${year}`,
      `Exported: ${new Date().toISOString()}`,
      "",
      "KPI Key,KPI Label,Month,Old Value,New Value,Updated By,Timestamp",
      ...rows.rows.map((r: unknown) => {
        const row = r as { kpi_key: string; kpi_label: string; month: number; old_value: number | null; new_value: number; updated_by: string; created_at: string };
        return `${row.kpi_key},"${row.kpi_label}",${MONTHS[row.month]},${row.old_value ?? ""},${row.new_value},"${row.updated_by ?? ""}",${row.created_at}`;
      }),
    ];

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="war-room-${department}-Q${quarter}-${year}.csv"`);
    res.send(lines.join("\n"));
  } catch (e: unknown) {
    res.status(500).json({ message: e instanceof Error ? e.message : "Export failed" });
  }
});

export default router;
