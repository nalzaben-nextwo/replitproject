import { Router, type IRouter, type Request } from "express";
import { db, usersTable, otpCodesTable, departmentsTable, type User } from "@workspace/db";
import { RegisterBody, VerifyOtpBody, LoginBody } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import crypto from "crypto";
import { logActivity } from "./activityLogs";
import "../types";

function getIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

const router: IRouter = Router();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  const testHash = crypto.scryptSync(password, salt, 64).toString("hex");
  return hash === testHash;
}

function generateOtp(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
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
    createdAt: user.createdAt.toISOString(),
  };
}

router.post("/auth/register", async (req, res) => {
  try {
    const body = RegisterBody.parse(req.body);

    const [existingByEmail] = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);

    if (existingByEmail) {
      if (existingByEmail.isVerified) {
        res.status(400).json({ message: "Email already registered" });
        return;
      }
      const [conflictingUsername] = await db.select().from(usersTable)
        .where(eq(usersTable.username, body.username)).limit(1);
      if (conflictingUsername && conflictingUsername.id !== existingByEmail.id) {
        res.status(400).json({ message: "Username already taken" });
        return;
      }
      const passwordHash = hashPassword(body.password);
      await db.update(usersTable).set({ username: body.username, passwordHash }).where(eq(usersTable.id, existingByEmail.id));
      await db.delete(otpCodesTable).where(eq(otpCodesTable.userId, existingByEmail.id));
      const otpCode = generateOtp();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      await db.insert(otpCodesTable).values({ userId: existingByEmail.id, code: otpCode, expiresAt });
      const isDev = process.env.NODE_ENV !== "production";
      res.status(201).json({
        message: "Registration successful. Please check your email for a verification code.",
        ...(isDev && { otp: otpCode }),
      });
      return;
    }

    const [existingUsername] = await db.select().from(usersTable).where(eq(usersTable.username, body.username)).limit(1);
    if (existingUsername) {
      res.status(400).json({ message: "Username already taken" });
      return;
    }

    const passwordHash = hashPassword(body.password);
    const [user] = await db.insert(usersTable).values({
      username: body.username,
      email: body.email,
      passwordHash,
      role: "EMPLOYEE",
      isVerified: false,
    }).returning();

    const otpCode = generateOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await db.insert(otpCodesTable).values({
      userId: user.id,
      code: otpCode,
      expiresAt,
    });

    const isDev = process.env.NODE_ENV !== "production";
    res.status(201).json({
      message: "Registration successful. Please check your email for a verification code.",
      ...(isDev && { otp: otpCode }),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Registration failed";
    res.status(400).json({ message });
  }
});

router.post("/auth/verify-otp", async (req, res) => {
  try {
    const body = VerifyOtpBody.parse(req.body);

    const [user] = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);
    if (!user) {
      res.status(400).json({ message: "User not found" });
      return;
    }

    const otpRecords = await db.select().from(otpCodesTable)
      .where(eq(otpCodesTable.userId, user.id))
      .orderBy(otpCodesTable.createdAt);
    const otpRecord = otpRecords[otpRecords.length - 1];

    if (!otpRecord || otpRecord.code !== body.code) {
      res.status(400).json({ message: "Invalid OTP code" });
      return;
    }

    if (new Date() > otpRecord.expiresAt) {
      res.status(400).json({ message: "OTP has expired" });
      return;
    }

    await db.update(usersTable).set({ isVerified: true }).where(eq(usersTable.id, user.id));
    await db.delete(otpCodesTable).where(eq(otpCodesTable.userId, user.id));

    res.json({
      message: "Email verified successfully",
      user: formatUser({ ...user, isVerified: true }),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Verification failed";
    res.status(400).json({ message });
  }
});

async function getDepartmentName(departmentId: number | null | undefined): Promise<string | null> {
  if (!departmentId) return null;
  const [dept] = await db.select({ name: departmentsTable.name }).from(departmentsTable).where(eq(departmentsTable.id, departmentId)).limit(1);
  return dept?.name ?? null;
}

router.post("/auth/login", async (req, res) => {
  try {
    const origin = req.headers.origin as string | undefined;
    const referer = req.headers.referer as string | undefined;
    const host = req.headers.host;

    const sourceHeader = origin ?? referer;
    if (!sourceHeader) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }
    try {
      const sourceHost = new URL(sourceHeader).host;
      if (sourceHost !== host) {
        res.status(403).json({ message: "Forbidden" });
        return;
      }
    } catch {
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    const body = LoginBody.parse(req.body);

    const [user] = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);
    if (!user) {
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    if (!verifyPassword(body.password, user.passwordHash)) {
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    if (!user.isVerified) {
      res.status(401).json({ message: "Please verify your email first" });
      return;
    }

    const status = user.employmentStatus ?? "ACTIVE";
    if (status === "RESIGNED" || status === "ON_HOLD") {
      res.status(403).json({ message: "Account is disabled" });
      return;
    }

    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    req.session.userId = user.id;

    logActivity({
      userId: user.id,
      action: "SIGN_IN",
      entityTitle: user.email,
      ipAddress: getIp(req),
    });

    const departmentName = await getDepartmentName(user.departmentId);
    res.json({ user: { ...formatUser(user), departmentName } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Login failed";
    res.status(401).json({ message });
  }
});

router.post("/auth/logout", (req, res) => {
  const userId = req.session?.userId;
  req.session.destroy((err) => {
    if (err) {
      res.status(500).json({ message: "Logout failed" });
      return;
    }
    res.clearCookie("connect.sid");
    if (userId) {
      logActivity({ userId, action: "SIGN_OUT" });
    }
    res.json({ message: "Logged out successfully" });
  });
});

router.get("/auth/session", async (req, res) => {
  const userId = req.session?.userId;
  if (!userId) {
    res.status(401).json({ message: "Not authenticated" });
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

  const sessionStatus = user.employmentStatus ?? "ACTIVE";
  if (sessionStatus === "RESIGNED" || sessionStatus === "ON_HOLD") {
    req.session.destroy(() => {});
    res.status(403).json({ message: "Account is disabled" });
    return;
  }

  const departmentName = await getDepartmentName(user.departmentId);
  res.json({ user: { ...formatUser(user), departmentName } });
});

export default router;
