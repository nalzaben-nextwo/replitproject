import { Router, type IRouter } from "express";
import { db, kpiTasksTable, objectivesTable, usersTable } from "@workspace/db";
import { eq, and, inArray } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

async function recalcKpiProgress(kpiId: number) {
  const tasks = await db.select({ p: kpiTasksTable.progressPercentage, s: kpiTasksTable.status })
    .from(kpiTasksTable)
    .where(eq(kpiTasksTable.kpiId, kpiId));
  if (tasks.length === 0) return;
  const approvedTasks = tasks.filter(t => t.s === "approved");
  const [kpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, kpiId)).limit(1);
  if (!kpi) return;
  if (approvedTasks.length === 0) {
    await db.update(objectivesTable)
      .set({ currentValue: 0 })
      .where(eq(objectivesTable.id, kpiId));
    return;
  }
  const avgPct = approvedTasks.reduce((s, t) => s + t.p, 0) / approvedTasks.length;
  await db.update(objectivesTable)
    .set({ currentValue: (avgPct / 100) * kpi.targetValue })
    .where(eq(objectivesTable.id, kpiId));
}

type RawTask = {
  id: number;
  title: string;
  kpiId: number;
  assignedUserId: number;
  progressPercentage: number;
  status: string;
  managerComment: string | null;
  resolution: string | null;
  createdAt: Date;
};

function formatTask(t: RawTask, userName?: string) {
  return {
    id: t.id,
    title: t.title,
    kpiId: t.kpiId,
    assignedUserId: t.assignedUserId,
    assignedUserName: userName ?? null,
    progressPercentage: t.progressPercentage,
    status: t.status,
    managerComment: t.managerComment,
    resolution: t.resolution,
    createdAt: t.createdAt.toISOString(),
  };
}

// GET /kpi-tasks
router.get("/kpi-tasks", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const kpiId = req.query.kpiId ? Number(req.query.kpiId) : undefined;

    let tasks: RawTask[];
    if (user.role === "EMPLOYEE") {
      if (!user.departmentId) return void res.json([]);
      // Scope to KPIs that belong to the employee's current department to
      // prevent stale access after a department transfer.
      const currentDeptKpis = await db
        .select({ id: objectivesTable.id })
        .from(objectivesTable)
        .where(and(eq(objectivesTable.type, "KPI"), eq(objectivesTable.departmentId, user.departmentId)));
      const currentKpiIds = currentDeptKpis.map((k) => k.id);
      if (currentKpiIds.length === 0) return void res.json([]);
      const conditions = [
        eq(kpiTasksTable.assignedUserId, user.id),
        inArray(kpiTasksTable.kpiId, currentKpiIds),
      ];
      if (kpiId) conditions.push(eq(kpiTasksTable.kpiId, kpiId));
      tasks = await db.select().from(kpiTasksTable).where(and(...conditions)) as RawTask[];
    } else if (user.role === "MANAGER") {
      if (!user.departmentId) {
        return void res.status(403).json({ message: "Manager account has no department assigned" });
      }
      const deptKpis = await db.select({ id: objectivesTable.id })
            .from(objectivesTable)
            .where(and(eq(objectivesTable.type, "KPI"), eq(objectivesTable.departmentId, user.departmentId)));
      const kpiIds = deptKpis.map(k => k.id);
      if (kpiIds.length === 0) return void res.json([]);
      const conditions = [inArray(kpiTasksTable.kpiId, kpiIds)];
      if (kpiId) conditions.push(eq(kpiTasksTable.kpiId, kpiId));
      tasks = await db.select().from(kpiTasksTable).where(and(...conditions)) as RawTask[];
    } else {
      const conditions = kpiId ? [eq(kpiTasksTable.kpiId, kpiId)] : [];
      tasks = (conditions.length > 0
        ? await db.select().from(kpiTasksTable).where(and(...conditions))
        : await db.select().from(kpiTasksTable)) as RawTask[];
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

// POST /kpi-tasks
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
      status: pct >= 100 ? "submitted" : "pending",
    }).returning() as RawTask[];

    await recalcKpiProgress(kpiIdNum);
    res.status(201).json(formatTask(task, assignee.username));
  } catch {
    res.status(500).json({ message: "Failed to create task" });
  }
});

// PATCH /kpi-tasks/:id  (employee updates progress; manager edits task details)
router.patch("/kpi-tasks/:id", requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    const taskId = Number(req.params["id"]);
    const [task] = await db.select().from(kpiTasksTable).where(eq(kpiTasksTable.id, taskId)).limit(1) as RawTask[];
    if (!task) return void res.status(404).json({ message: "Task not found" });

    const { title, kpiId, assignedUserId, progressPercentage } = req.body as Record<string, unknown>;

    if (user.role === "EMPLOYEE") {
      if (task.assignedUserId !== user.id) return void res.status(403).json({ message: "Not your task" });
      // Verify the task's KPI still belongs to the employee's current department
      // to block access after a department transfer.
      const [taskKpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, task.kpiId)).limit(1);
      if (!taskKpi || taskKpi.departmentId !== user.departmentId) {
        return void res.status(403).json({ message: "Insufficient permissions" });
      }
      if (task.status === "approved") return void res.status(400).json({ message: "Task already approved" });
      if (typeof progressPercentage !== "number") return void res.status(400).json({ message: "progressPercentage required" });
      const pct = Math.min(100, Math.max(0, Math.round(progressPercentage)));
      // Auto-submit when 100%; reset to pending if they edit a rejected task
      const newStatus = pct >= 100 ? "submitted" : task.status === "rejected" ? "pending" : task.status;
      const resolution = typeof req.body.resolution === "string" ? req.body.resolution || null : task.resolution;
      const [updated] = await db.update(kpiTasksTable)
        .set({ progressPercentage: pct, status: newStatus, managerComment: newStatus === "pending" ? null : task.managerComment, resolution })
        .where(eq(kpiTasksTable.id, taskId))
        .returning() as RawTask[];
      await recalcKpiProgress(task.kpiId);
      return void res.json(formatTask(updated));
    }

    const [kpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, task.kpiId)).limit(1);
    if (user.role === "MANAGER" && kpi?.departmentId !== user.departmentId) {
      return void res.status(403).json({ message: "Insufficient permissions" });
    }

    const updates: Partial<{ title: string; kpiId: number; assignedUserId: number; progressPercentage: number }> = {};
    if (typeof title === "string" && title.trim()) updates.title = title.trim();

    if (typeof kpiId === "number" && kpiId) {
      if (user.role === "MANAGER") {
        const [newKpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, kpiId)).limit(1);
        if (!newKpi || newKpi.type !== "KPI") return void res.status(404).json({ message: "KPI not found" });
        if (newKpi.departmentId !== user.departmentId) {
          return void res.status(403).json({ message: "New KPI belongs to a different department" });
        }
      }
      updates.kpiId = kpiId;
    }

    if (typeof assignedUserId === "number" && assignedUserId) {
      if (user.role === "MANAGER") {
        const [newAssignee] = await db.select().from(usersTable).where(eq(usersTable.id, assignedUserId)).limit(1);
        if (!newAssignee) return void res.status(404).json({ message: "Assigned user not found" });
        if (newAssignee.departmentId !== user.departmentId) {
          return void res.status(403).json({ message: "Can only assign tasks to your department members" });
        }
      }
      updates.assignedUserId = assignedUserId;
    }

    if (typeof progressPercentage === "number") updates.progressPercentage = Math.min(100, Math.max(0, Math.round(progressPercentage)));

    const [updated] = await db.update(kpiTasksTable).set(updates).where(eq(kpiTasksTable.id, taskId)).returning() as RawTask[];
    await recalcKpiProgress(updated.kpiId);
    const [assignee] = await db.select({ username: usersTable.username }).from(usersTable).where(eq(usersTable.id, updated.assignedUserId)).limit(1);
    res.json(formatTask(updated, assignee?.username));
  } catch {
    res.status(500).json({ message: "Failed to update task" });
  }
});

// POST /kpi-tasks/:id/review  (manager approves or rejects)
router.post("/kpi-tasks/:id/review", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const taskId = Number(req.params["id"]);
    const [task] = await db.select().from(kpiTasksTable).where(eq(kpiTasksTable.id, taskId)).limit(1) as RawTask[];
    if (!task) return void res.status(404).json({ message: "Task not found" });

    const [kpi] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, task.kpiId)).limit(1);
    if (user.role === "MANAGER" && kpi?.departmentId !== user.departmentId) {
      return void res.status(403).json({ message: "Insufficient permissions" });
    }

    const { action, comment, progressPercentage } = req.body as Record<string, unknown>;
    if (action !== "approve" && action !== "reject") {
      return void res.status(400).json({ message: "action must be 'approve' or 'reject'" });
    }

    const managerComment = typeof comment === "string" && comment.trim() ? comment.trim() : null;

    let updatedFields: Partial<{ status: string; progressPercentage: number; managerComment: string | null }>;
    if (action === "approve") {
      updatedFields = { status: "approved", managerComment };
    } else {
      // Reject: manager can optionally set the percentage to return to (default 0)
      const returnPct = typeof progressPercentage === "number"
        ? Math.min(95, Math.max(0, Math.round(progressPercentage)))
        : 0;
      updatedFields = { status: "pending", progressPercentage: returnPct, managerComment };
    }

    const [updated] = await db.update(kpiTasksTable).set(updatedFields).where(eq(kpiTasksTable.id, taskId)).returning() as RawTask[];
    await recalcKpiProgress(task.kpiId);

    const [assignee] = await db.select({ username: usersTable.username }).from(usersTable).where(eq(usersTable.id, updated.assignedUserId)).limit(1);
    res.json(formatTask(updated, assignee?.username));
  } catch {
    res.status(500).json({ message: "Failed to review task" });
  }
});

// DELETE /kpi-tasks/:id
router.delete("/kpi-tasks/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const user = req.user!;
    const taskId = Number(req.params["id"]);
    const [task] = await db.select().from(kpiTasksTable).where(eq(kpiTasksTable.id, taskId)).limit(1) as RawTask[];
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
