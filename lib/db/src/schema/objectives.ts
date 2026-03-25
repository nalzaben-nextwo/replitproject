import { pgTable, serial, text, timestamp, integer, pgEnum, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { departmentsTable } from "./departments";
import { usersTable } from "./users";

export const objectiveTypeEnum = pgEnum("objective_type", ["KPI", "OKR"]);

export const objectivesTable = pgTable("objectives", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  type: objectiveTypeEnum("type").notNull(),
  targetValue: real("target_value").notNull(),
  currentValue: real("current_value").notNull().default(0),
  departmentId: integer("department_id").notNull().references(() => departmentsTable.id),
  assignedUserId: integer("assigned_user_id").references(() => usersTable.id),
  resolution: text("resolution"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertObjectiveSchema = createInsertSchema(objectivesTable).omit({ id: true, createdAt: true });
export type InsertObjective = z.infer<typeof insertObjectiveSchema>;
export type Objective = typeof objectivesTable.$inferSelect;
