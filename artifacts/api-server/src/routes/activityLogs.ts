import { Router, type IRouter } from "express";
import { db, activityLogsTable, usersTable } from "@workspace/db";
import { eq, and, desc, type SQL } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

export async function logActivity(opts: {
  userId?: number | null;
  action: string;
  entityId?: number | null;
  entityTitle?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
}) {
  try {
    await db.insert(activityLogsTable).values({
      userId: opts.userId ?? null,
      action: opts.action,
      entityId: opts.entityId ?? null,
      entityTitle: opts.entityTitle ?? null,
      metadata: opts.metadata ?? null,
      ipAddress: opts.ipAddress ?? null,
    });
  } catch (err) {
    console.error("Failed to write activity log:", err);
  }
}

router.get("/activity-logs", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const action = req.query.action as string | undefined;
    const userId = req.query.userId ? Number(req.query.userId) : undefined;
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const offset = Number(req.query.offset) || 0;

    const conditions: SQL[] = [];
    if (action) conditions.push(eq(activityLogsTable.action, action));
    if (userId) conditions.push(eq(activityLogsTable.userId, userId));

    const rows = await db
      .select({
        id: activityLogsTable.id,
        userId: activityLogsTable.userId,
        action: activityLogsTable.action,
        entityId: activityLogsTable.entityId,
        entityTitle: activityLogsTable.entityTitle,
        ipAddress: activityLogsTable.ipAddress,
        metadata: activityLogsTable.metadata,
        createdAt: activityLogsTable.createdAt,
        userEmail: usersTable.email,
        username: usersTable.username,
      })
      .from(activityLogsTable)
      .leftJoin(usersTable, eq(activityLogsTable.userId, usersTable.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(activityLogsTable.createdAt))
      .limit(limit)
      .offset(offset);

    res.json(rows.map(r => ({
      id: r.id,
      userId: r.userId ?? null,
      userEmail: r.userEmail ?? null,
      username: r.username ?? null,
      action: r.action,
      entityId: r.entityId ?? null,
      entityTitle: r.entityTitle ?? null,
      ipAddress: r.ipAddress ?? null,
      metadata: r.metadata ?? null,
      createdAt: r.createdAt.toISOString(),
    })));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export default router;
