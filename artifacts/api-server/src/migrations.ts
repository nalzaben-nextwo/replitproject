import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

export async function runMigrations(): Promise<void> {
  // KPI templates — department column
  await db.execute(sql`
    ALTER TABLE hr_kpi_templates ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT ''
  `);
  await db.execute(sql`
    UPDATE hr_kpi_templates SET department = 'HR' WHERE department = ''
  `);

  // HR Ops Scorecard — year-level setup
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS hr_ops_setup (
      id SERIAL PRIMARY KEY,
      year INTEGER NOT NULL UNIQUE DEFAULT 2026,
      cohort_size INTEGER NOT NULL DEFAULT 0,
      leadership_count INTEGER NOT NULL DEFAULT 3,
      leadership_names JSONB NOT NULL DEFAULT '[]',
      clients JSONB NOT NULL DEFAULT '[]',
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  // HR Ops Scorecard — quarterly data per KPI
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS hr_ops_quarterly (
      id SERIAL PRIMARY KEY,
      year INTEGER NOT NULL,
      quarter INTEGER NOT NULL,
      kpi_id INTEGER NOT NULL,
      data JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE(year, quarter, kpi_id)
    )
  `);

  // HR Ops Scorecard — monthly timesheet by client (KPI 5)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS hr_ops_timesheet (
      id SERIAL PRIMARY KEY,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      client TEXT NOT NULL,
      timesheets_due INTEGER NOT NULL DEFAULT 0,
      submitted_by_3rd INTEGER NOT NULL DEFAULT 0,
      submitted_without_errors INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE(year, month, client)
    )
  `);

  console.log("Migrations applied.");
}
