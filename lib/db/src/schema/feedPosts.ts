import { pgTable, serial, text, timestamp, integer, boolean, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { departmentsTable } from "./departments";

export type FeedReactions = {
  fire: number;
  party: number;
  rocket: number;
};

export const feedPostsTable = pgTable("feed_posts", {
  id: serial("id").primaryKey(),
  content: text("content").notNull(),
  authorId: integer("author_id").references(() => usersTable.id),
  departmentId: integer("department_id").references(() => departmentsTable.id),
  isAutomatedAchievement: boolean("is_automated_achievement").notNull().default(false),
  reactions: jsonb("reactions").$type<FeedReactions>().notNull().default({ fire: 0, party: 0, rocket: 0 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertFeedPostSchema = createInsertSchema(feedPostsTable).omit({ id: true, createdAt: true });
export type InsertFeedPost = z.infer<typeof insertFeedPostSchema>;
export type FeedPost = typeof feedPostsTable.$inferSelect;
