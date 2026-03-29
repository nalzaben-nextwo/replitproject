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

  // Spin prizes — configurable by super admin
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS spin_prizes (
      id SERIAL PRIMARY KEY,
      gold INTEGER NOT NULL,
      label TEXT NOT NULL,
      rarity TEXT NOT NULL DEFAULT 'common',
      color TEXT NOT NULL DEFAULT '#374151',
      text_color TEXT NOT NULL DEFAULT '#9ca3af',
      is_active BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 0
    )
  `);
  await db.execute(sql`
    INSERT INTO spin_prizes (gold, label, rarity, color, text_color, sort_order)
    SELECT * FROM (VALUES
      (10,  'Better Luck Next Time', 'common',    '#374151', '#9ca3af', 1),
      (25,  'Pocket Change',         'common',    '#374151', '#9ca3af', 2),
      (50,  'Lucky Find',            'common',    '#1d4ed8', '#bfdbfe', 3),
      (75,  'Treasure Trove',        'uncommon',  '#166534', '#86efac', 4),
      (100, 'Gold Rush!',            'uncommon',  '#0f766e', '#99f6e4', 5),
      (150, 'Epic Loot!',            'rare',      '#7c3aed', '#e9d5ff', 6),
      (200, 'Legendary Haul!',       'rare',      '#9d174d', '#fbcfe8', 7),
      (300, 'JACKPOT!!!!',           'legendary', '#b45309', '#fcd34d', 8)
    ) AS v(gold, label, rarity, color, text_color, sort_order)
    WHERE NOT EXISTS (SELECT 1 FROM spin_prizes LIMIT 1)
  `);

  console.log("Migrations applied.");
}
