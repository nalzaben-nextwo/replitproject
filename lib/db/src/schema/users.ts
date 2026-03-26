import { pgTable, serial, text, timestamp, boolean, integer, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { departmentsTable } from "./departments";

export const userRoleEnum = pgEnum("user_role", ["SUPER_ADMIN", "MANAGER", "EMPLOYEE"]);

export const AVAILABLE_AVATARS = ["🧙", "🦸", "🥷", "🧑‍🚀", "🧑‍💻", "🦊", "🐉", "🦄", "🤖", "🧜"] as const;
export type AvatarEmoji = typeof AVAILABLE_AVATARS[number];

export const AVAILABLE_SKINS = ["shadow", "fire", "ice", "nature", "gold", "royal", "storm", "void"] as const;
export type AvatarSkin = typeof AVAILABLE_SKINS[number];

export const CHARACTER_CLASSES: Record<string, { name: string; description: string }> = {
  "🧙": { name: "Wizard", description: "Master of Spells" },
  "🦸": { name: "Hero", description: "Guild Protector" },
  "🥷": { name: "Ninja", description: "Shadow Operative" },
  "🧑‍🚀": { name: "Astronaut", description: "Cosmic Explorer" },
  "🧑‍💻": { name: "Hacker", description: "Code Wizard" },
  "🦊": { name: "Fox Spirit", description: "Cunning Trickster" },
  "🐉": { name: "Dragon Knight", description: "Fire Breather" },
  "🦄": { name: "Unicorn", description: "The Legendary One" },
  "🤖": { name: "Robo", description: "Digital Entity" },
  "🧜": { name: "Siren", description: "Deep Sea Oracle" },
};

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
  avatarStyle: text("avatar_style").notNull().default("shadow"),
  title: text("title").notNull().default("Newbie"),
  currentStreak: integer("current_streak").notNull().default(0),
  lastStreakUpdate: timestamp("last_streak_update"),
  recognitionPoints: integer("recognition_points").notNull().default(0),
  level: integer("level").notNull().default(1),
  xp: integer("xp").notNull().default(0),
  goldBalance: integer("gold_balance").notNull().default(100),
  lastSpinDate: text("last_spin_date"),
  jobTitle: text("job_title").notNull().default(""),
  birthday: text("birthday"),
  workStartDate: text("work_start_date"),
  employmentStatus: text("employment_status").notNull().default("ACTIVE"),
  resignedAt: text("resigned_at"),
  clientName: text("client_name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
