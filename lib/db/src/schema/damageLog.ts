import { pgTable, serial, text, timestamp, integer, real } from "drizzle-orm/pg-core";
import { bountiesTable } from "./bounties";
import { campaignBossesTable } from "./campaignBosses";
import { usersTable } from "./users";

export const damageLogTable = pgTable("damage_log", {
  id: serial("id").primaryKey(),
  bountyId: integer("bounty_id").references(() => bountiesTable.id, { onDelete: "cascade" }),
  bossId: integer("boss_id").references(() => campaignBossesTable.id, { onDelete: "cascade" }),
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "set null" }),
  bountyTitle: text("bounty_title").notNull().default(""),
  progressBefore: integer("progress_before").notNull(),
  progressAfter: integer("progress_after").notNull(),
  damageDealt: real("damage_dealt").notNull(),
  note: text("note"),
  loggedAt: timestamp("logged_at").defaultNow().notNull(),
});

export type DamageLog = typeof damageLogTable.$inferSelect;
