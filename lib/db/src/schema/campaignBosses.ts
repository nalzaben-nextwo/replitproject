import { pgTable, serial, text, timestamp, integer, real, date } from "drizzle-orm/pg-core";
import { departmentsTable } from "./departments";
import { usersTable } from "./users";

export const campaignBossesTable = pgTable("campaign_bosses", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  bossEmoji: text("boss_emoji").notNull().default("👹"),
  departmentId: integer("department_id").references(() => departmentsTable.id, { onDelete: "set null" }),
  createdBy: integer("created_by").references(() => usersTable.id, { onDelete: "set null" }),
  status: text("status").notNull().default("active"),
  currentValue: real("current_value").notNull().default(0),
  dueDate: date("due_date"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type CampaignBoss = typeof campaignBossesTable.$inferSelect;
