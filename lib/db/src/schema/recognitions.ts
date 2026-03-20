import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { departmentsTable } from "./departments";

export const CORE_VALUES = [
  "Innovation",
  "Teamwork",
  "Leadership",
  "Customer Focus",
  "Integrity",
  "Excellence",
  "Growth",
  "Creativity",
] as const;

export type CoreValue = typeof CORE_VALUES[number];

export const recognitionsTable = pgTable("recognitions", {
  id: serial("id").primaryKey(),
  fromUserId: integer("from_user_id").notNull().references(() => usersTable.id),
  toUserId: integer("to_user_id").notNull().references(() => usersTable.id),
  message: text("message").notNull(),
  values: text("values").notNull().default(""),
  points: integer("points").notNull().default(10),
  departmentId: integer("department_id").references(() => departmentsTable.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type Recognition = typeof recognitionsTable.$inferSelect;
