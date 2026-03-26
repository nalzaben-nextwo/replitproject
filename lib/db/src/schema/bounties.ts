import { pgTable, serial, text, timestamp, integer, real, date } from "drizzle-orm/pg-core";
import { campaignBossesTable } from "./campaignBosses";
import { usersTable } from "./users";

export const bountiesTable = pgTable("bounties", {
  id: serial("id").primaryKey(),
  bossId: integer("boss_id").notNull().references(() => campaignBossesTable.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  type: text("type").notNull().default("TASK"),
  assignedUserId: integer("assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  progressPercentage: integer("progress_percentage").notNull().default(0),
  status: text("status").notNull().default("pending"),
  weight: real("weight").notNull().default(1.0),
  dueDate: date("due_date"),
  managerComment: text("manager_comment"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type Bounty = typeof bountiesTable.$inferSelect;
