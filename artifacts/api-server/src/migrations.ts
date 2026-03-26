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

  // Campaign Dashboard — campaign_bosses, bounties, damage_log
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS campaign_bosses (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      boss_emoji TEXT NOT NULL DEFAULT '👹',
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active',
      current_value REAL NOT NULL DEFAULT 0,
      due_date DATE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS bounties (
      id SERIAL PRIMARY KEY,
      boss_id INTEGER NOT NULL REFERENCES campaign_bosses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      type TEXT NOT NULL DEFAULT 'TASK',
      assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      progress_percentage INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      weight REAL NOT NULL DEFAULT 1.0,
      due_date DATE,
      manager_comment TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS damage_log (
      id SERIAL PRIMARY KEY,
      bounty_id INTEGER REFERENCES bounties(id) ON DELETE CASCADE,
      boss_id INTEGER REFERENCES campaign_bosses(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      bounty_title TEXT NOT NULL DEFAULT '',
      progress_before INTEGER NOT NULL,
      progress_after INTEGER NOT NULL,
      damage_dealt REAL NOT NULL,
      note TEXT,
      logged_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  // Job title column for real position display (separate from RPG title)
  await db.execute(sql`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title TEXT NOT NULL DEFAULT ''
  `);
  await db.execute(sql`
    UPDATE users SET job_title = CASE id
      WHEN 1  THEN 'Chief Executive Officer'
      WHEN 2  THEN 'Financial Manager'
      WHEN 3  THEN 'Chief Accountant'
      WHEN 4  THEN 'Senior Accountant'
      WHEN 5  THEN 'Accountant'
      WHEN 6  THEN 'Business Dev. Manager'
      WHEN 7  THEN 'Sales Director'
      WHEN 8  THEN 'Sales Manager'
      WHEN 9  THEN 'Account Mgmt Lead'
      WHEN 10 THEN 'Sales Executive'
      WHEN 11 THEN 'Key Account Manager'
      WHEN 12 THEN 'HR Operations Manager'
      WHEN 13 THEN 'HR Business Manager'
      WHEN 14 THEN 'Admin & Gov. Relations Mgr'
      WHEN 15 THEN 'Senior HR'
      WHEN 16 THEN 'Senior HRBP'
      WHEN 17 THEN 'HR Senior Specialist'
      WHEN 18 THEN 'HR Specialist'
      WHEN 19 THEN 'HR Business Partner'
      WHEN 21 THEN 'IT Senior Specialist'
      WHEN 23 THEN 'Admin Senior Specialist'
      WHEN 24 THEN 'Admin Specialist'
      WHEN 25 THEN 'Legal Consultant - Jordan'
      WHEN 26 THEN 'Legal Consultant - ESA'
      WHEN 27 THEN 'Technical IT Auditor'
      WHEN 28 THEN 'Audit Manager'
      WHEN 32 THEN 'IT Operations Manager'
      ELSE job_title
    END
    WHERE job_title = ''
  `);

  console.log("Migrations applied.");
}
