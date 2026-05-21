import { Router, type IRouter } from "express";
import {
  db, pool, usersTable, type User, AVAILABLE_AVATARS, AVAILABLE_SKINS, AVAILABLE_TITLES,
  otpCodesTable, objectivesTable, conversations as conversationsTable,
  feedPostsTable, documentsTable, recognitionsTable, transactionsTable, kpiTasksTable,
  objectUploadGrantsTable,
} from "@workspace/db";
import { eq, or, and, inArray } from "drizzle-orm";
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
    avatarEmoji: user.avatarEmoji,
    avatarStyle: user.avatarStyle ?? "shadow",
    title: user.title,
    currentStreak: user.currentStreak,
    recognitionPoints: user.recognitionPoints,
    level: user.level,
    xp: user.xp,
    goldBalance: user.goldBalance,
    lastSpinDate: user.lastSpinDate ?? null,
    birthday: user.birthday ?? null,
    workStartDate: user.workStartDate ?? null,
    employmentStatus: user.employmentStatus ?? "ACTIVE",
    clientName: user.clientName ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

router.patch("/users/me/profile", requireAuth, async (req, res) => {
  try {
    const { avatarEmoji, avatarStyle, title, birthday, workStartDate } = req.body as {
      avatarEmoji?: string;
      avatarStyle?: string;
      title?: string;
      birthday?: string | null;
      workStartDate?: string | null;
    };
    const currentUser = req.user!;

    const updateData: Partial<Pick<User, "avatarEmoji" | "avatarStyle" | "title" | "birthday" | "workStartDate">> = {};

    if (avatarEmoji !== undefined) {
      if (!(AVAILABLE_AVATARS as readonly string[]).includes(avatarEmoji)) {
        res.status(400).json({ message: "Invalid avatar" });
        return;
      }
      updateData.avatarEmoji = avatarEmoji;
    }

    if (avatarStyle !== undefined) {
      if (!(AVAILABLE_SKINS as readonly string[]).includes(avatarStyle)) {
        res.status(400).json({ message: "Invalid skin" });
        return;
      }
      updateData.avatarStyle = avatarStyle;
    }

    if (title !== undefined) {
      if (!(AVAILABLE_TITLES as readonly string[]).includes(title)) {
        res.status(400).json({ message: "Invalid title" });
        return;
      }
      updateData.title = title;
    }

    if (birthday !== undefined) {
      if (birthday !== null && !/^\d{2}-\d{2}$/.test(birthday)) {
        res.status(400).json({ message: "Birthday must be in MM-DD format or null" });
        return;
      }
      updateData.birthday = birthday;
    }

    if (workStartDate !== undefined) {
      if (workStartDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(workStartDate)) {
        res.status(400).json({ message: "Work start date must be in YYYY-MM-DD format or null" });
        return;
      }
      updateData.workStartDate = workStartDate;
    }

    const [updated] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, currentUser.id)).returning();
    res.json(formatUser(updated));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Bad request";
    res.status(400).json({ message });
  }
});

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
    const { username, email, password, role, departmentId, position } = req.body as {
      username: string; email: string; password: string; role: string; departmentId?: number; position?: string;
    };
    const currentUser = req.user!;

    if (currentUser.role === "MANAGER") {
      if (role === "SUPER_ADMIN") {
        res.status(403).json({ message: "Managers cannot create Super Admin users" });
        return;
      }
      if (departmentId && departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Managers can only create users in their own department" });
        return;
      }
    }

    const existing = await db.select().from(usersTable).where(eq(usersTable.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(400).json({ message: "Email already in use" });
      return;
    }

    const passwordHash = hashPassword(password);
    const assignedDeptId = departmentId ?? (currentUser.role === "MANAGER" ? currentUser.departmentId : null);

    const [newUser] = await db.insert(usersTable).values({
      username,
      email,
      passwordHash,
      role: role as User["role"],
      departmentId: assignedDeptId ?? null,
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
    const currentUser = req.user!;
    const {
      role, departmentId, isVerified,
      username, email, password,
      avatarEmoji, birthday, workStartDate, employmentStatus, clientName, position,
    } = req.body as {
      role?: string; departmentId?: number | null; isVerified?: boolean;
      username?: string; email?: string; password?: string;
      avatarEmoji?: string; birthday?: string | null; workStartDate?: string | null;
      employmentStatus?: string; clientName?: string | null; position?: string | null;
    };

    // Only SUPER_ADMIN can change username or email (for any user)
    if (currentUser.role !== "SUPER_ADMIN" && (username !== undefined || email !== undefined)) {
      res.status(403).json({ message: "Only administrators can change names or emails" });
      return;
    }

    if (currentUser.role === "MANAGER") {
      const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
      if (!targetUser || targetUser.departmentId !== currentUser.departmentId) {
        res.status(403).json({ message: "Insufficient permissions" });
        return;
      }
      if (targetUser.role === "MANAGER" || targetUser.role === "SUPER_ADMIN") {
        res.status(403).json({ message: "Managers cannot edit other managers or administrators" });
        return;
      }
      if (role) { res.status(403).json({ message: "Managers cannot change user roles" }); return; }
      if (departmentId !== undefined) { res.status(403).json({ message: "Managers cannot change department assignments" }); return; }
      if (password) { res.status(403).json({ message: "Managers cannot change passwords" }); return; }
    }

    // Build update payload
    const updateData: Partial<User> = {};
    if (role !== undefined)             updateData.role = role as User["role"];
    if (departmentId !== undefined)     updateData.departmentId = departmentId;
    if (isVerified !== undefined)       updateData.isVerified = isVerified;
    if (avatarEmoji !== undefined)      updateData.avatarEmoji = avatarEmoji;
    if (birthday !== undefined)         updateData.birthday = birthday;
    if (workStartDate !== undefined)    updateData.workStartDate = workStartDate;
    if (employmentStatus !== undefined) updateData.employmentStatus = employmentStatus;
    if (clientName !== undefined)       updateData.clientName = clientName;

    // Username — check uniqueness
    if (username !== undefined) {
      const existing = await db.select().from(usersTable).where(eq(usersTable.username, username)).limit(1);
      if (existing.length > 0 && existing[0].id !== id) {
        res.status(400).json({ message: "Username already taken" }); return;
      }
      updateData.username = username;
    }

    // Email — check uniqueness
    if (email !== undefined) {
      const existing = await db.select().from(usersTable).where(eq(usersTable.email, email)).limit(1);
      if (existing.length > 0 && existing[0].id !== id) {
        res.status(400).json({ message: "Email already in use" }); return;
      }
      updateData.email = email;
    }

    // Password reset
    const isPasswordReset = password && password.length >= 6;
    if (isPasswordReset) {
      updateData.passwordHash = hashPassword(password);
    }

    // Fetch current state before applying the update so we can detect a department change.
    const [beforeUpdate] = await db.select({ departmentId: usersTable.departmentId }).from(usersTable).where(eq(usersTable.id, id)).limit(1);

    const [updated] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, id)).returning();
    if (!updated) { res.status(404).json({ message: "User not found" }); return; }

    // Revoke all active sessions for the affected user when:
    // - their password is reset (stolen cookie invalidation), OR
    // - their account is unverified or deactivated (access cut-off).
    const isAccountDeactivated =
      isVerified === false ||
      employmentStatus === "RESIGNED" ||
      employmentStatus === "ON_HOLD";

    if (isPasswordReset || isAccountDeactivated) {
      await pool.query(
        "DELETE FROM user_sessions WHERE sess->>'userId' = $1::text",
        [String(id)]
      );
    }

    // When a user is transferred to a different department, revoke all of their
    // existing upload grants. Those grants record the old department and would
    // otherwise allow the transferred user to keep downloading or reusing files
    // that belong to their prior department.
    //
    // Also unassign any objectives and delete any KPI tasks that belonged to
    // the old department, so that neither the transferred employee nor their
    // former manager retains stale access to prior-department performance data.
    if (
      departmentId !== undefined &&
      beforeUpdate &&
      beforeUpdate.departmentId !== departmentId
    ) {
      await db
        .delete(objectUploadGrantsTable)
        .where(eq(objectUploadGrantsTable.userId, id));

      const oldDeptId = beforeUpdate.departmentId;
      if (oldDeptId !== null) {
        // Unassign objectives that belong to the old department
        await db
          .update(objectivesTable)
          .set({ assignedUserId: null })
          .where(
            and(
              eq(objectivesTable.assignedUserId, id),
              eq(objectivesTable.departmentId, oldDeptId)
            )
          );

        // Delete KPI tasks assigned to the user for KPIs in the old department
        const oldDeptKpis = await db
          .select({ id: objectivesTable.id })
          .from(objectivesTable)
          .where(
            and(
              eq(objectivesTable.type, "KPI"),
              eq(objectivesTable.departmentId, oldDeptId)
            )
          );
        const oldKpiIds = oldDeptKpis.map((k) => k.id);
        if (oldKpiIds.length > 0) {
          await db
            .delete(kpiTasksTable)
            .where(
              and(
                eq(kpiTasksTable.assignedUserId, id),
                inArray(kpiTasksTable.kpiId, oldKpiIds)
              )
            );
        }
      }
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

    // Verify the user exists first
    const [target] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ message: "User not found" });
      return;
    }

    // Clean up all FK-constrained records before deleting the user
    await db.transaction(async (tx) => {
      await tx.delete(otpCodesTable).where(eq(otpCodesTable.userId, id));
      await tx.delete(recognitionsTable).where(or(eq(recognitionsTable.fromUserId, id), eq(recognitionsTable.toUserId, id)));
      await tx.delete(transactionsTable).where(eq(transactionsTable.userId, id));
      await tx.delete(kpiTasksTable).where(eq(kpiTasksTable.assignedUserId, id));
      await tx.delete(conversationsTable).where(eq(conversationsTable.userId, id));
      // Nullable author refs — set to null rather than deleting the content
      await tx.update(feedPostsTable).set({ authorId: null }).where(eq(feedPostsTable.authorId, id));
      await tx.update(documentsTable).set({ authorId: null }).where(eq(documentsTable.authorId, id));
      // Objectives can remain; just unassign
      await tx.update(objectivesTable).set({ assignedUserId: null }).where(eq(objectivesTable.assignedUserId, id));
      // Finally delete the user
      await tx.delete(usersTable).where(eq(usersTable.id, id));
    });

    res.json({ message: "User deleted" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ message });
  }
});

export default router;
