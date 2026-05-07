import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  customType,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { policiesTable } from "./policies";

/**
 * pgvector custom column. Stored as PostgreSQL `vector(1536)`.
 *
 * The runtime migration in `artifacts/api-server/src/migrations.ts` creates
 * this column; Drizzle just needs to know the storage type to round-trip
 * select/insert. We expose it as `number[]` in TypeScript.
 */
export const vector1536 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector(1536)";
  },
  toDriver(value: number[]) {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string) {
    // pgvector returns the value as `[1,2,3]` text
    if (typeof value !== "string") return value as unknown as number[];
    return JSON.parse(value) as number[];
  },
});

/**
 * `clauses` table. Numbered policy statement clauses with vector embeddings,
 * used for semantic similarity search via pgvector ivfflat index.
 */
export const clausesTable = pgTable(
  "clauses",
  {
    id: serial("id").primaryKey(),
    policyId: integer("policy_id")
      .notNull()
      .references(() => policiesTable.id, { onDelete: "cascade" }),
    clauseNumber: text("clause_number").notNull(),
    text: text("text").notNull(),
    embedding: vector1536("embedding"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    policyIdIdx: index("idx_clauses_policy_id").on(t.policyId),
    // Note: idx_clauses_embedding (ivfflat) is created in raw SQL only;
    // Drizzle cannot model ivfflat operator class indexes natively.
  }),
);

export const insertClauseSchema = createInsertSchema(clausesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertClause = z.infer<typeof insertClauseSchema>;
export type Clause = typeof clausesTable.$inferSelect;
