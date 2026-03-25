import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { objectivesTable } from "./objectives";
import { usersTable } from "./users";

export const kpiTasksTable = pgTable("kpi_tasks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  kpiId: integer("kpi_id").notNull().references(() => objectivesTable.id, { onDelete: "cascade" }),
  assignedUserId: integer("assigned_user_id").notNull().references(() => usersTable.id),
  progressPercentage: integer("progress_percentage").notNull().default(0),
  status: text("status").notNull().default("pending"),
  managerComment: text("manager_comment"),
  resolution: text("resolution"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertKpiTaskSchema = createInsertSchema(kpiTasksTable).omit({ id: true, createdAt: true });
export type InsertKpiTask = z.infer<typeof insertKpiTaskSchema>;
export type KpiTask = typeof kpiTasksTable.$inferSelect;
