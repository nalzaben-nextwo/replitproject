import { Router, type IRouter } from "express";
import { db, usersTable, otpCodesTable } from "@workspace/db";
import { RegisterBody, VerifyOtpBody, LoginBody } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import crypto from "crypto";
import "../types";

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

router.post("/auth/register", async (req, res) => {
  try {
    const body = RegisterBody.parse(req.body);

    const existingUser = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);
    if (existingUser.length > 0) {
      res.status(400).json({ message: "Email already registered" });
      return;
    }

    const existingUsername = await db.select().from(usersTable).where(eq(usersTable.username, body.username)).limit(1);
    if (existingUsername.length > 0) {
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

    const otp = generateOtp();
    await db.insert(otpCodesTable).values({
      userId: user.id,
      code: otp,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    const isDev = process.env.NODE_ENV !== "production";
    if (isDev) {
      console.log(`[DEV] OTP for ${body.email}: ${otp}`);
    }

    const userPayload = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      departmentId: user.departmentId,
      isVerified: user.isVerified,
      createdAt: user.createdAt.toISOString(),
    };

    if (isDev) {
      res.status(201).json({
        message: "Registration successful. Please verify your email with the OTP.",
        user: userPayload,
        otp,
      });
    } else {
      res.status(201).json({
        message: "Registration successful. Please verify your email with the OTP.",
        user: userPayload,
      });
    }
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
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        departmentId: user.departmentId,
        isVerified: true,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Verification failed";
    res.status(400).json({ message });
  }
});

router.post("/auth/login", async (req, res) => {
  try {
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

    req.session.userId = user.id;

    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        departmentId: user.departmentId,
        isVerified: user.isVerified,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Login failed";
    res.status(401).json({ message });
  }
});

router.post("/auth/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      res.status(500).json({ message: "Logout failed" });
      return;
    }
    res.clearCookie("connect.sid");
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

  res.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      departmentId: user.departmentId,
      isVerified: user.isVerified,
      createdAt: user.createdAt.toISOString(),
    },
  });
});

export default router;
