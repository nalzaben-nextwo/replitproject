import { pgTable, serial, text, timestamp, boolean, integer, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { departmentsTable } from "./departments";

export const userRoleEnum = pgEnum("user_role", ["SUPER_ADMIN", "MANAGER", "EMPLOYEE"]);

export const AVAILABLE_AVATARS = ["🧙", "🦸", "🥷", "🧑‍🚀", "🧑‍💻", "🦊", "🐉", "🦄", "🤖", "🧜"] as const;

export const AVAILABLE_TITLES = [
  "Newbie",
  "Policy Paladin",
  "OKR Wizard",
  "KPI Hunter",
  "Goal Getter",
  "Streak Master",
  "Document Dragon",
  "Hype Machine",
  "Level Leaper",
  "Quest Crusher",
] as const;

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("EMPLOYEE"),
  departmentId: integer("department_id").references(() => departmentsTable.id),
  isVerified: boolean("is_verified").notNull().default(false),
  avatarEmoji: text("avatar_emoji").notNull().default("🧑‍💻"),
  title: text("title").notNull().default("Newbie"),
  currentStreak: integer("current_streak").notNull().default(0),
  lastStreakUpdate: timestamp("last_streak_update"),
  recognitionPoints: integer("recognition_points").notNull().default(0),
  level: integer("level").notNull().default(1),
  xp: integer("xp").notNull().default(0),
  goldBalance: integer("gold_balance").notNull().default(100),
  birthday: text("birthday"),
  workStartDate: text("work_start_date"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
