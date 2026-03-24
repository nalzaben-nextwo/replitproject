import { Router, type IRouter } from "express";
import { db, kpiTasksTable, objectivesTable, usersTable } from "@workspace/db";
import { eq, and, avg, inArray } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

async function recalcKpiProgress(kpiId: number) {
  const tasks = await db.select({ p: kpiTasksTable.progressPercentage })
    .from(kpiTasksTable)
    .where(eq(kpiTasksTable.kpiId, kpiId));
  if (tasks.length === 0) return;
  const avgPct = tasks.reduce((s, t) => s + t.p, 0) / tasks.length;
  const [kpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, kpiId)).limit(1);
  if (!kpi) return;
  await db.update(objectivesTable)
    .set({ currentValue: (avgPct / 100) * kpi.targetValue })
    .where(eq(objectivesTable.id, kpiId));
}

function formatTask(t: { id: number; title: string; kpiId: number; assignedUserId: number; progressPercentage: number; createdAt: Date }, userName?: string) {
  return {
    id: t.id,
    title: t.title,
    kpiId: t.kpiId,
    assignedUserId: t.assignedUserId,
    assignedUserName: userName ?? null,
    progressPercentage: t.progressPercentage,
    createdAt: t.createdAt.toISOString(),
  };
}

router.get("/kpi-tasks", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const kpiId = req.query.kpiId ? Number(req.query.kpiId) : undefined;

    let tasks;
    if (user.role === "EMPLOYEE") {
      const conditions = [eq(kpiTasksTable.assignedUserId, user.id)];
      if (kpiId) conditions.push(eq(kpiTasksTable.kpiId, kpiId));
      tasks = await db.select().from(kpiTasksTable).where(and(...conditions));
    } else if (user.role === "MANAGER") {
      const deptKpis = user.departmentId
        ? await db.select({ id: objectivesTable.id })
            .from(objectivesTable)
            .where(and(eq(objectivesTable.type, "KPI"), eq(objectivesTable.departmentId, user.departmentId)))
        : await db.select({ id: objectivesTable.id }).from(objectivesTable).where(eq(objectivesTable.type, "KPI"));
      const kpiIds = deptKpis.map(k => k.id);
      if (kpiIds.length === 0) return void res.json([]);
      const conditions = [inArray(kpiTasksTable.kpiId, kpiIds)];
      if (kpiId) conditions.push(eq(kpiTasksTable.kpiId, kpiId));
      tasks = await db.select().from(kpiTasksTable).where(and(...conditions));
    } else {
      const conditions = kpiId ? [eq(kpiTasksTable.kpiId, kpiId)] : [];
      tasks = conditions.length > 0
        ? await db.select().from(kpiTasksTable).where(and(...conditions))
        : await db.select().from(kpiTasksTable);
    }

    const userIds = [...new Set(tasks.map(t => t.assignedUserId))];
    const users = userIds.length > 0
      ? await db.select({ id: usersTable.id, username: usersTable.username }).from(usersTable).where(inArray(usersTable.id, userIds))
      : [];
    const userMap = Object.fromEntries(users.map(u => [u.id, u.username]));

    res.json(tasks.map(t => formatTask(t, userMap[t.assignedUserId])));
  } catch {
    res.status(500).json({ message: "Failed to load tasks" });
  }
});

router.post("/kpi-tasks", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const { title, kpiId, assignedUserId, progressPercentage } = req.body as Record<string, unknown>;

    if (typeof title !== "string" || !title.trim()) return void res.status(400).json({ message: "Title is required" });
    const kpiIdNum = Number(kpiId);
    const assignedUserIdNum = Number(assignedUserId);
    if (!kpiIdNum || !assignedUserIdNum) return void res.status(400).json({ message: "kpiId and assignedUserId are required" });

    const [kpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, kpiIdNum)).limit(1);
    if (!kpi || kpi.type !== "KPI") return void res.status(404).json({ message: "KPI not found" });

    if (user.role === "MANAGER" && kpi.departmentId !== user.departmentId) {
      return void res.status(403).json({ message: "KPI belongs to a different department" });
    }

    const [assignee] = await db.select().from(usersTable).where(eq(usersTable.id, assignedUserIdNum)).limit(1);
    if (!assignee) return void res.status(404).json({ message: "Assigned user not found" });
    if (user.role === "MANAGER" && assignee.departmentId !== user.departmentId) {
      return void res.status(403).json({ message: "Can only assign tasks to your department members" });
    }

    const pct = typeof progressPercentage === "number" ? Math.min(100, Math.max(0, progressPercentage)) : 0;

    const [task] = await db.insert(kpiTasksTable).values({
      title: title.trim(),
      kpiId: kpiIdNum,
      assignedUserId: assignedUserIdNum,
      progressPercentage: pct,
    }).returning();

    await recalcKpiProgress(kpiIdNum);
    res.status(201).json(formatTask(task, assignee.username));
  } catch {
    res.status(500).json({ message: "Failed to create task" });
  }
});

router.patch("/kpi-tasks/:id", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const taskId = Number(req.params.id);
    const [task] = await db.select().from(kpiTasksTable).where(eq(kpiTasksTable.id, taskId)).limit(1);
    if (!task) return void res.status(404).json({ message: "Task not found" });

    const { title, kpiId, assignedUserId, progressPercentage } = req.body as Record<string, unknown>;

    if (user.role === "EMPLOYEE") {
      if (task.assignedUserId !== user.id) return void res.status(403).json({ message: "Not your task" });
      if (typeof progressPercentage !== "number") return void res.status(400).json({ message: "progressPercentage required" });
      const pct = Math.min(100, Math.max(0, Math.round(progressPercentage)));
      const [updated] = await db.update(kpiTasksTable).set({ progressPercentage: pct }).where(eq(kpiTasksTable.id, taskId)).returning();
      await recalcKpiProgress(task.kpiId);
      return void res.json(formatTask(updated));
    }

    const [kpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, task.kpiId)).limit(1);
    if (user.role === "MANAGER" && kpi?.departmentId !== user.departmentId) {
      return void res.status(403).json({ message: "Insufficient permissions" });
    }

    const updates: Partial<{ title: string; kpiId: number; assignedUserId: number; progressPercentage: number }> = {};
    if (typeof title === "string" && title.trim()) updates.title = title.trim();
    if (typeof kpiId === "number" && kpiId) updates.kpiId = kpiId;
    if (typeof assignedUserId === "number" && assignedUserId) updates.assignedUserId = assignedUserId;
    if (typeof progressPercentage === "number") updates.progressPercentage = Math.min(100, Math.max(0, Math.round(progressPercentage)));

    const [updated] = await db.update(kpiTasksTable).set(updates).where(eq(kpiTasksTable.id, taskId)).returning();
    await recalcKpiProgress(updated.kpiId);
    const [assignee] = await db.select({ username: usersTable.username }).from(usersTable).where(eq(usersTable.id, updated.assignedUserId)).limit(1);
    res.json(formatTask(updated, assignee?.username));
  } catch {
    res.status(500).json({ message: "Failed to update task" });
  }
});

router.delete("/kpi-tasks/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const taskId = Number(req.params.id);
    const [task] = await db.select().from(kpiTasksTable).where(eq(kpiTasksTable.id, taskId)).limit(1);
    if (!task) return void res.status(404).json({ message: "Task not found" });

    const [kpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, task.kpiId)).limit(1);
    if (user.role === "MANAGER" && kpi?.departmentId !== user.departmentId) {
      return void res.status(403).json({ message: "Insufficient permissions" });
    }

    await db.delete(kpiTasksTable).where(eq(kpiTasksTable.id, taskId));
    await recalcKpiProgress(task.kpiId);
    res.json({ success: true });
  } catch {
    res.status(500).json({ message: "Failed to delete task" });
  }
});

export default router;
