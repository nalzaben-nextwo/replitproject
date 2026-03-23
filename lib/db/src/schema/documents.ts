import { pgTable, serial, text, timestamp, integer, pgEnum, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { departmentsTable } from "./departments";
import { usersTable } from "./users";

export const documentTypeEnum = pgEnum("document_type", ["POLICY", "PROCEDURE", "GUIDE", "KPI", "OKR"]);
export const documentStatusEnum = pgEnum("document_status", ["DRAFT", "APPROVED"]);

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
}

export const documentsTable = pgTable("documents", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  type: documentTypeEnum("type").notNull(),
  status: documentStatusEnum("status").notNull().default("APPROVED"),
  departmentId: integer("department_id").notNull().references(() => departmentsTable.id),
  authorId: integer("author_id").references(() => usersTable.id),
  fileUrl: text("file_url"),
  fileName: text("file_name"),
  goldReward: integer("gold_reward").notNull().default(50),
  quizQuestions: jsonb("quiz_questions").$type<QuizQuestion[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertDocumentSchema = createInsertSchema(documentsTable).omit({ id: true, createdAt: true });
export type InsertDocument = z.infer<typeof insertDocumentSchema>;
export type Document = typeof documentsTable.$inferSelect;
