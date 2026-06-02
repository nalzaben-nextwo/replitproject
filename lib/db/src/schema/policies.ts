import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  customType,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const bytea = customType<{ data: Buffer }>({ dataType() { return "bytea"; } });
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { departmentsTable } from "./departments";
import { usersTable } from "./users";

/**
 * `policies` table.
 *
 * Originally created via raw SQL in `artifacts/api-server/src/migrations.ts`.
 * Ported to Drizzle so the rest of the codebase can use type-safe queries.
 *
 * The runtime migration runner in `migrations.ts` remains the source of truth
 * for production databases. This Drizzle definition mirrors the *current*
 * column shape so that Drizzle queries are type-safe.
 */
export const policiesTable = pgTable(
  "policies",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    docId: text("doc_id").notNull().default(""),
    slug: text("slug"),
    category: text("category").notNull().default("General"),
    version: text("version").notNull().default("1.0"),
    effectiveDate: text("effective_date").notNull().default(""),
    reviewDate: text("review_date").notNull().default(""),
    owner: text("owner").notNull().default(""),
    status: text("status").notNull().default("draft"),
    departmentId: integer("department_id").references(() => departmentsTable.id, {
      onDelete: "set null",
    }),
    content: jsonb("content").notNull().default([]),
    purpose: text("purpose").notNull().default(""),
    scope: text("scope").notNull().default(""),
    definitions: jsonb("definitions").notNull().default([]),
    policyStatement: text("policy_statement").notNull().default(""),
    procedures: jsonb("procedures").notNull().default([]),
    rolesResponsibilities: text("roles_responsibilities").notNull().default(""),
    complianceExceptions: text("compliance_exceptions").notNull().default(""),
    references: jsonb("references").notNull().default([]),
    revisionHistory: jsonb("revision_history").notNull().default([]),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    updatedBy: integer("updated_by").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    originalFile:     bytea("original_file"),
    originalFilename: text("original_filename"),
    originalMimetype: text("original_mimetype"),
  },
  (t) => ({
    // The runtime migration creates this as a *partial* unique index
    // (WHERE slug IS NOT NULL). Drizzle's index builder doesn't natively
    // support that, so we declare it as a regular unique index here.
    // The runtime migration in migrations.ts is canonical for production.
    slugUq: uniqueIndex("idx_policies_slug").on(t.slug),
    deptIdx: index("idx_policies_dept").on(t.departmentId),
    deptStatusIdx: index("idx_policies_dept_status").on(t.departmentId, t.status),
  }),
);

export const insertPolicySchema = createInsertSchema(policiesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPolicy = z.infer<typeof insertPolicySchema>;
export type Policy = typeof policiesTable.$inferSelect;
