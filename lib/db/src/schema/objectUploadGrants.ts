import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const objectUploadGrantsTable = pgTable("object_upload_grants", {
  id: serial("id").primaryKey(),
  objectPath: text("object_path").notNull().unique(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  departmentId: integer("department_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  verifiedAt: timestamp("verified_at"),
});

export type ObjectUploadGrant = typeof objectUploadGrantsTable.$inferSelect;
