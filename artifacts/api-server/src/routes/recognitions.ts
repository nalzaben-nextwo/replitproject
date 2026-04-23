import { Router, type IRouter } from "express";
import { db, recognitionsTable, usersTable, feedPostsTable } from "@workspace/db";
import { eq, desc, sql, and } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

const FIXED_RECOGNITION_POINTS = 10;
const MAX_RECOGNITIONS_PER_DAY = 5;

router.get("/recognitions", requireAuth, async (req, res) => {
  try {
    const currentUser = req.user!;

    if (currentUser.role !== "SUPER_ADMIN" && !currentUser.departmentId) {
      return void res.json([]);
    }

    const toUserId = req.query.toUserId ? Number(req.query.toUserId) : undefined;
    const fromUserId = req.query.fromUserId ? Number(req.query.fromUserId) : undefined;

    const deptCondition = currentUser.role !== "SUPER_ADMIN"
      ? eq(recognitionsTable.departmentId, currentUser.departmentId!)
      : undefined;

    const rows = await db.select({
      id: recognitionsTable.id,
      message: recognitionsTable.message,
      values: recognitionsTable.values,
      points: recognitionsTable.points,
      createdAt: recognitionsTable.createdAt,
      fromUserId: recognitionsTable.fromUserId,
      toUserId: recognitionsTable.toUserId,
      fromUsername: sql<string>`from_user.username`,
      fromAvatar: sql<string>`from_user.avatar_emoji`,
      toUsername: sql<string>`to_user.username`,
      toAvatar: sql<string>`to_user.avatar_emoji`,
    })
      .from(recognitionsTable)
      .leftJoin(sql`users as from_user`, sql`from_user.id = ${recognitionsTable.fromUserId}`)
      .leftJoin(sql`users as to_user`, sql`to_user.id = ${recognitionsTable.toUserId}`)
      .where(deptCondition)
      .orderBy(desc(recognitionsTable.createdAt))
      .limit(100);

    const filtered = rows.filter(r => {
      if (toUserId && r.toUserId !== toUserId) return false;
      if (fromUserId && r.fromUserId !== fromUserId) return false;
      return true;
    });

    res.json(filtered.map(r => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      values: r.values ? r.values.split(",").filter(Boolean) : [],
    })));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/recognitions", requireAuth, async (req, res) => {
  try {
    const currentUser = req.user!;
    const { toUserId, message, values } = req.body as {
      toUserId: number;
      message: string;
      values?: string[];
    };

    if (!toUserId || !message?.trim()) {
      res.status(400).json({ message: "toUserId and message are required" });
      return;
    }

    if (toUserId === currentUser.id) {
      res.status(400).json({ message: "You cannot recognise yourself" });
      return;
    }

    if (currentUser.role !== "SUPER_ADMIN" && !currentUser.departmentId) {
      res.status(403).json({ message: "You must be assigned to a department to send recognitions" });
      return;
    }

    const [recipient] = await db.select().from(usersTable).where(eq(usersTable.id, toUserId)).limit(1);
    if (!recipient) {
      res.status(404).json({ message: "Recipient not found" });
      return;
    }

    if (
      currentUser.role !== "SUPER_ADMIN" &&
      recipient.departmentId !== currentUser.departmentId
    ) {
      res.status(403).json({ message: "You can only recognise members of your own department" });
      return;
    }

    const today = new Date().toISOString().split("T")[0];
    const awardedPoints = FIXED_RECOGNITION_POINTS;
    const valuesStr = Array.isArray(values) ? values.join(",") : "";

    let recognition: typeof recognitionsTable.$inferSelect;

    try {
      recognition = await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM users WHERE id = ${currentUser.id} FOR UPDATE`
        );

        const [{ sentToday }] = await tx.select({
          sentToday: sql<number>`cast(count(*) as int)`,
        })
          .from(recognitionsTable)
          .where(
            and(
              eq(recognitionsTable.fromUserId, currentUser.id),
              sql`DATE(${recognitionsTable.createdAt}) = ${today}::date`
            )
          );

        if (sentToday >= MAX_RECOGNITIONS_PER_DAY) {
          throw Object.assign(new Error("QUOTA_EXCEEDED"), { isQuota: true });
        }

        const [rec] = await tx.insert(recognitionsTable).values({
          fromUserId: currentUser.id,
          toUserId,
          message: message.trim(),
          values: valuesStr,
          points: awardedPoints,
          departmentId: recipient.departmentId ?? null,
        }).returning();

        await tx.update(usersTable)
          .set({ recognitionPoints: sql`${usersTable.recognitionPoints} + ${awardedPoints}` })
          .where(eq(usersTable.id, toUserId));

        return rec;
      });
    } catch (err: unknown) {
      if (err instanceof Error && (err as Error & { isQuota?: boolean }).isQuota) {
        res.status(429).json({
          message: `You have reached the daily recognition limit (${MAX_RECOGNITIONS_PER_DAY} per day). Try again tomorrow.`,
        });
        return;
      }
      throw err;
    }

    const valueLabels = Array.isArray(values) && values.length > 0 ? ` [${values.join(", ")}]` : "";
    const feedContent = `🏆 ${currentUser.username} recognised ${recipient.username}${valueLabels}: "${message.trim()}" (+${awardedPoints} pts)`;

    try {
      await db.insert(feedPostsTable).values({
        content: feedContent,
        authorId: currentUser.id,
        departmentId: recipient.departmentId ?? null,
        isAutomatedAchievement: true,
        reactions: { fire: 0, party: 0, rocket: 0 },
      });
    } catch {
    }

    res.status(201).json({
      ...recognition,
      createdAt: recognition.createdAt.toISOString(),
      values: values ?? [],
      fromUsername: currentUser.username,
      fromAvatar: currentUser.avatarEmoji,
      toUsername: recipient.username,
      toAvatar: recipient.avatarEmoji,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.get("/recognitions/leaderboard", requireAuth, async (req, res) => {
  try {
    const currentUser = req.user!;

    if (currentUser.role !== "SUPER_ADMIN" && !currentUser.departmentId) {
      return void res.json([]);
    }

    const userDeptCondition = currentUser.role !== "SUPER_ADMIN"
      ? eq(usersTable.departmentId, currentUser.departmentId!)
      : undefined;

    const rows = await db.select({
      id: usersTable.id,
      username: usersTable.username,
      avatarEmoji: usersTable.avatarEmoji,
      title: usersTable.title,
      recognitionPoints: usersTable.recognitionPoints,
      departmentId: usersTable.departmentId,
    }).from(usersTable)
      .where(userDeptCondition)
      .orderBy(desc(usersTable.recognitionPoints))
      .limit(10);

    const recDeptCondition = currentUser.role !== "SUPER_ADMIN"
      ? eq(recognitionsTable.departmentId, currentUser.departmentId!)
      : undefined;

    const countRows = await db.select({
      toUserId: recognitionsTable.toUserId,
      count: sql<number>`cast(count(*) as int)`,
    }).from(recognitionsTable)
      .where(recDeptCondition)
      .groupBy(recognitionsTable.toUserId);

    const countMap = new Map(countRows.map(r => [r.toUserId, r.count]));

    res.json(rows.map((r, i) => ({
      rank: i + 1,
      ...r,
      recognitionsReceived: countMap.get(r.id) ?? 0,
    })));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export default router;
