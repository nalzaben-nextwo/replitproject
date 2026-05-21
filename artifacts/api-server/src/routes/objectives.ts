import { Router, type IRouter } from "express";
import { db, objectivesTable, usersTable, type Objective } from "@workspace/db";
import { CreateObjectiveBody, UpdateObjectiveBody } from "@workspace/api-zod";
import { eq, and, isNull, type SQL } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import "../types";

const router: IRouter = Router();

function formatObjective(o: Objective) {
  return {
    id: o.id,
    title: o.title,
    type: o.type,
    targetValue: o.targetValue,
    currentValue: o.currentValue,
    departmentId: o.departmentId,
    assignedUserId: o.assignedUserId,
    resolution: (o as unknown as { resolution?: string | null }).resolution ?? null,
    createdAt: o.createdAt.toISOString(),
  };
}

router.get("/objectives", requireAuth, async (req, res) => {
  try {
    const currentUser = req.user!;
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
    const type = req.query.type as string | undefined;
    const assignedUserId = req.query.assignedUserId ? Number(req.query.assignedUserId) : undefined;

    const conditions: SQL[] = [];

    const available = req.query.available === "true";

    if (currentUser.role === "EMPLOYEE") {
      if (available && currentUser.departmentId) {
        conditions.push(eq(objectivesTable.departmentId, currentUser.departmentId));
        conditions.push(isNull(objectivesTable.assignedUserId));
      } else {
        conditions.push(eq(objectivesTable.assignedUserId, currentUser.id));
        if (currentUser.departmentId) {
          conditions.push(eq(objectivesTable.departmentId, currentUser.departmentId));
        }
      }
    } else if (currentUser.role === "MANAGER") {
      if (!currentUser.departmentId) {
        res.status(403).json({ message: "Manager account has no department assigned" });
        return;
      }
      conditions.push(eq(objectivesTable.departmentId, currentUser.departmentId));
    } else if (departmentId) {
      conditions.push(eq(objectivesTable.departmentId, departmentId));
    }

    if (type) {
      conditions.push(eq(objectivesTable.type, type as "KPI" | "OKR"));
    }
    if (assignedUserId) {
      conditions.push(eq(objectivesTable.assignedUserId, assignedUserId));
    }

    let objectives;
    if (conditions.length > 0) {
      objectives = await db.select().from(objectivesTable).where(and(...conditions));
    } else {
      objectives = await db.select().from(objectivesTable);
    }

    res.json(objectives.map(formatObjective));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/objectives", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const body = CreateObjectiveBody.parse(req.body);
    const currentUser = req.user!;

    if (currentUser.role === "MANAGER") {
      if (body.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Can only create objectives for your department" });
        return;
      }
      if (body.assignedUserId) {
        const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.id, body.assignedUserId)).limit(1);
        if (!targetUser || targetUser.departmentId !== currentUser.departmentId) {
          res.status(403).json({ message: "Can only assign objectives to users in your department" });
          return;
        }
      }
    }

    const [objective] = await db.insert(objectivesTable).values({
      title: body.title,
      type: body.type as "KPI" | "OKR",
      targetValue: body.targetValue,
      currentValue: body.currentValue ?? 0,
      departmentId: body.departmentId,
      assignedUserId: body.assignedUserId,
    }).returning();

    res.status(201).json(formatObjective(objective));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.get("/objectives/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [objective] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, id)).limit(1);
    if (!objective) {
      res.status(404).json({ message: "Objective not found" });
      return;
    }

    const currentUser = req.user!;
    if (currentUser.role === "EMPLOYEE" && (
      objective.assignedUserId !== currentUser.id ||
      objective.departmentId !== currentUser.departmentId
    )) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }
    if (currentUser.role === "MANAGER" && objective.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    res.json(formatObjective(objective));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.patch("/objectives/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = UpdateObjectiveBody.parse(req.body);
    const currentUser = req.user!;

    const [existing] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ message: "Objective not found" });
      return;
    }

    if (currentUser.role === "EMPLOYEE") {
      const isClaiming = existing.assignedUserId === null
        && body.assignedUserId === currentUser.id
        && existing.departmentId === currentUser.departmentId;

      if (isClaiming) {
        const [updated] = await db.update(objectivesTable)
          .set({ assignedUserId: currentUser.id })
          .where(eq(objectivesTable.id, id))
          .returning();
        res.json(formatObjective(updated));
        return;
      }

      if (
        existing.assignedUserId !== currentUser.id ||
        existing.departmentId !== currentUser.departmentId
      ) {
        res.status(403).json({ message: "Insufficient permissions" });
        return;
      }
      const updateData: Partial<Pick<Objective, "currentValue">> = {};
      if (body.currentValue !== undefined) updateData.currentValue = body.currentValue;
      const [updated] = await db.update(objectivesTable).set(updateData).where(eq(objectivesTable.id, id)).returning();
      res.json(formatObjective(updated));
      return;
    }

    if (currentUser.role === "MANAGER") {
      if (existing.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Insufficient permissions" });
        return;
      }
      if (body.assignedUserId !== undefined && body.assignedUserId !== null) {
        const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.id, body.assignedUserId)).limit(1);
        if (!targetUser || targetUser.departmentId !== currentUser.departmentId) {
          res.status(403).json({ message: "Can only assign objectives to users in your department" });
          return;
        }
      }
    }

    const resolution = typeof req.body.resolution === "string" ? req.body.resolution : undefined;
    const updateData: Partial<Pick<Objective, "title" | "targetValue" | "currentValue" | "assignedUserId"> & { resolution: string | null }> = {};
    if (body.title !== undefined) updateData.title = body.title;
    if (body.targetValue !== undefined) updateData.targetValue = body.targetValue;
    if (body.currentValue !== undefined) updateData.currentValue = body.currentValue;
    if (body.assignedUserId !== undefined) updateData.assignedUserId = body.assignedUserId;
    if (resolution !== undefined) updateData.resolution = resolution || null;

    const [updated] = await db.update(objectivesTable).set(updateData).where(eq(objectivesTable.id, id)).returning();
    res.json(formatObjective(updated));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.delete("/objectives/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentUser = req.user!;

    const [existing] = await db.select().from(objectivesTable).where(eq(objectivesTable.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ message: "Objective not found" });
      return;
    }

    if (currentUser.role === "MANAGER" && existing.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    await db.delete(objectivesTable).where(eq(objectivesTable.id, id));
    res.json({ message: "Objective deleted" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export default router;
