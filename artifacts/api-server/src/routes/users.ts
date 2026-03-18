import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { UpdateUserBody } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";

const router: IRouter = Router();

function formatUser(user: any) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    departmentId: user.departmentId,
    isVerified: user.isVerified,
    createdAt: user.createdAt.toISOString(),
  };
}

router.get("/users", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const currentUser = (req as any).user;
    let users;

    if (currentUser.role === "SUPER_ADMIN") {
      const departmentId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
      if (departmentId) {
        users = await db.select().from(usersTable).where(eq(usersTable.departmentId, departmentId));
      } else {
        users = await db.select().from(usersTable);
      }
    } else {
      users = await db.select().from(usersTable).where(eq(usersTable.departmentId, currentUser.departmentId));
    }

    res.json(users.map(formatUser));
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

router.get("/users/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
    if (!user) {
      res.status(404).json({ message: "User not found" });
      return;
    }

    const currentUser = (req as any).user;
    if (currentUser.role === "MANAGER" && user.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }
    if (currentUser.role === "EMPLOYEE" && user.id !== currentUser.id) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    res.json(formatUser(user));
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

router.patch("/users/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = UpdateUserBody.parse(req.body);
    const currentUser = (req as any).user;

    if (currentUser.role === "MANAGER") {
      const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
      if (!targetUser || targetUser.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Insufficient permissions" });
        return;
      }
      if (body.role) {
        res.status(403).json({ message: "Managers cannot change user roles" });
        return;
      }
      if (body.departmentId !== undefined) {
        res.status(403).json({ message: "Managers cannot change department assignments" });
        return;
      }
    }

    const updateData: any = {};
    if (body.role !== undefined) updateData.role = body.role;
    if (body.departmentId !== undefined) updateData.departmentId = body.departmentId;
    if (body.isVerified !== undefined) updateData.isVerified = body.isVerified;

    const [updated] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, id)).returning();
    if (!updated) {
      res.status(404).json({ message: "User not found" });
      return;
    }

    res.json(formatUser(updated));
  } catch (error: any) {
    res.status(400).json({ message: error.message });
  }
});

router.delete("/users/:id", requireAuth, requireRole("SUPER_ADMIN"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [deleted] = await db.delete(usersTable).where(eq(usersTable.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ message: "User not found" });
      return;
    }
    res.json({ message: "User deleted" });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
});

export default router;
