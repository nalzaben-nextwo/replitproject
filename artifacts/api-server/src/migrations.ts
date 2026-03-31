import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

export async function runMigrations(): Promise<void> {
  // Users — position column
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS position text`);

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

  // ── War Room: KPI monthly data entries ───────────────────────────────────
  // Stores the actual value an employee logs for a KPI key in a given month.
  // Targets and weights live in kpiEngine.ts; only actuals are persisted.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS kpi_entries (
      id          SERIAL PRIMARY KEY,
      department  TEXT        NOT NULL,               -- must match GuildConfig.id
      kpi_key     TEXT        NOT NULL,               -- e.g. 'S1', 'AM3', 'HR2'
      year        INTEGER     NOT NULL,
      month       INTEGER     NOT NULL CHECK (month BETWEEN 1 AND 12),
      actual_value NUMERIC(14,4) NOT NULL DEFAULT 0,
      updated_by  INTEGER     REFERENCES users(id) ON DELETE SET NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (department, kpi_key, year, month)
    )
  `);

  // ── War Room: Battle Log ──────────────────────────────────────────────────
  // Immutable audit trail of every KPI update — powers the scrolling battle log
  // and the exportable manager report.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS kpi_battle_log (
      id          SERIAL PRIMARY KEY,
      department  TEXT        NOT NULL,
      kpi_key     TEXT        NOT NULL,
      kpi_label   TEXT        NOT NULL,
      old_value   NUMERIC(14,4),                      -- NULL on first entry
      new_value   NUMERIC(14,4) NOT NULL,
      year        INTEGER     NOT NULL,
      month       INTEGER     NOT NULL CHECK (month BETWEEN 1 AND 12),
      updated_by  INTEGER     REFERENCES users(id) ON DELETE SET NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_kpi_battle_log_dept_year ON kpi_battle_log (department, year)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_kpi_entries_dept_year    ON kpi_entries    (department, year)`);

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

  // ── Policy Completions ────────────────────────────────────────────────────
  // Tracks employee completion submissions (with evidence) for policy/procedure
  // documents. Managers review and approve/reject. One record per user per doc.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS policy_completions (
      id            SERIAL PRIMARY KEY,
      document_id   INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id       INTEGER NOT NULL REFERENCES users(id)     ON DELETE CASCADE,
      file_url      TEXT,
      file_name     TEXT,
      notes         TEXT,
      status        TEXT NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING','APPROVED','REJECTED')),
      reviewed_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at   TIMESTAMPTZ,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(document_id, user_id)
    )
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_policy_completions_doc
    ON policy_completions (document_id)
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_policy_completions_user
    ON policy_completions (user_id)
  `);

  // ── HR Tasks ────────────────────────────────────────────────────────────────
  // Auto-created when a new hire or resignation is registered.
  // Managers can view, update status, and add notes.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS hr_tasks (
      id            SERIAL PRIMARY KEY,
      task_type     TEXT NOT NULL CHECK (task_type IN ('NEW_HIRE','RESIGNATION')),
      employee_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
      employee_name TEXT NOT NULL,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      client_name   TEXT,
      event_date    TEXT,
      status        TEXT NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING','IN_PROGRESS','DONE')),
      notes         TEXT,
      created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_hr_tasks_type ON hr_tasks (task_type)
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_hr_tasks_status ON hr_tasks (status)
  `);

  console.log("Migrations applied.");
}
