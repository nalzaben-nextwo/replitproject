import type { Request, Response, NextFunction } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import "../types";

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const userId = req.session?.userId;
  if (!userId) {
    res.status(401).json({ message: "Authentication required" });
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user) {
    res.status(401).json({ message: "User not found" });
    return;
  }

  if (!user.isVerified) {
    req.session.destroy(() => {});
    res.status(401).json({ message: "Account not verified" });
    return;
  }

  const status = user.employmentStatus ?? "ACTIVE";
  if (status === "RESIGNED" || status === "ON_HOLD") {
    req.session.destroy(() => {});
    res.status(403).json({ message: "Account is disabled" });
    return;
  }

  req.user = user;
  next();
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user || !roles.includes(user.role)) {
      res.status(403).json({ message: "Insufficient permissions" });
      return;
    }
    next();
  };
}

export function requireDepartmentAccess(
  getDepartmentId: (req: Request) => number | null = (req: Request) => {
    const v = parseInt(String(req.params.departmentId), 10);
    return isNaN(v) ? null : v;
  }
) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (req.user.role === "SUPER_ADMIN") {
      return next();
    }
    if (req.user.role === "MANAGER") {
      const targetDeptId = getDepartmentId(req);
      if (targetDeptId === null || targetDeptId === undefined) {
        return next();
      }
      if (req.user.departmentId !== targetDeptId) {
        res.status(403).json({ error: "access denied" });
        return;
      }
      return next();
    }
    if (req.user.role === "EMPLOYEE") {
      res.status(403).json({ error: "Department access denied" });
      return;
    }
    res.status(403).json({ error: "Forbidden" });
  };
}
