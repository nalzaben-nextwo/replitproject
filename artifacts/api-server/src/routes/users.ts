import { Router, type IRouter } from "express";
import { db, usersTable, type User } from "@workspace/db";
import { CreateUserBody, UpdateUserBody } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import { requireAuth, requireRole } from "../middlewares/auth";
import crypto from "crypto";
import "../types";

const router: IRouter = Router();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function formatUser(user: User) {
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
    const currentUser = req.user!;
    let users: User[];

    if (currentUser.role === "SUPER_ADMIN") {
      const departmentId = req.query.departmentId ? Number(req.query.departmentId) : undefined;
      if (departmentId) {
        users = await db.select().from(usersTable).where(eq(usersTable.departmentId, departmentId));
      } else {
        users = await db.select().from(usersTable);
      }
    } else if (currentUser.departmentId) {
      users = await db.select().from(usersTable).where(eq(usersTable.departmentId, currentUser.departmentId));
    } else {
      users = [];
    }

    res.json(users.map(formatUser));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.post("/users", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const body = CreateUserBody.parse(req.body);
    const currentUser = req.user!;

    if (currentUser.role === "MANAGER") {
      if (body.role === "SUPER_ADMIN") {
        res.status(403).json({ message: "Managers cannot create Super Admin users" });
        return;
      }
      if (body.departmentId && body.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Managers can only create users in their own department" });
        return;
      }
      if (!body.departmentId) {
        body.departmentId = currentUser.departmentId;
      }
    }

    const existing = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);
    if (existing.length > 0) {
      res.status(400).json({ message: "Email already in use" });
      return;
    }

    const passwordHash = hashPassword(body.password);

    const [newUser] = await db.insert(usersTable).values({
      username: body.username,
      email: body.email,
      passwordHash,
      role: body.role as User["role"],
      departmentId: body.departmentId ?? null,
      isVerified: true,
    }).returning();

    res.status(201).json(formatUser(newUser));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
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

    const currentUser = req.user!;
    if (currentUser.role === "MANAGER" && user.departmentId !== currentUser.departmentId) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }
    if (currentUser.role === "EMPLOYEE" && user.id !== currentUser.id) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }

    res.json(formatUser(user));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

router.patch("/users/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = UpdateUserBody.parse(req.body);
    const currentUser = req.user!;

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

    const updateData: Partial<Pick<User, "role" | "departmentId" | "isVerified">> = {};
    if (body.role !== undefined) updateData.role = body.role as User["role"];
    if (body.departmentId !== undefined) updateData.departmentId = body.departmentId;
    if (body.isVerified !== undefined) updateData.isVerified = body.isVerified;

    const [updated] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, id)).returning();
    if (!updated) {
      res.status(404).json({ message: "User not found" });
      return;
    }

    res.json(formatUser(updated));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

router.delete("/users/:id", requireAuth, requireRole("SUPER_ADMIN", "MANAGER"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentUser = req.user!;

    if (currentUser.role === "MANAGER") {
      const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
      if (!targetUser || targetUser.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Managers can only remove members from their own faction" });
        return;
      }
      if (targetUser.role === "SUPER_ADMIN" || targetUser.role === "MANAGER") {
        res.status(403).json({ message: "Managers cannot remove other managers or admins" });
        return;
      }
    }

    const [deleted] = await db.delete(usersTable).where(eq(usersTable.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ message: "User not found" });
      return;
    }
    res.json({ message: "User deleted" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export default router;
