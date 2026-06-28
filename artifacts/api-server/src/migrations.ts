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

  // ── War Room removal: drop legacy tables ─────────────────────────────────
  await db.execute(sql`DROP TABLE IF EXISTS kpi_battle_log CASCADE`);
  await db.execute(sql`DROP TABLE IF EXISTS kpi_entries CASCADE`);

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

  // Policies — dynamic CRUD table
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS policies (
      id             SERIAL PRIMARY KEY,
      title          TEXT NOT NULL,
      doc_id         TEXT NOT NULL DEFAULT '',
      category       TEXT NOT NULL DEFAULT 'General',
      version        TEXT NOT NULL DEFAULT '1.0',
      effective_date TEXT NOT NULL DEFAULT '',
      owner          TEXT NOT NULL DEFAULT '',
      content        JSONB NOT NULL DEFAULT '[]',
      created_at     TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at     TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  // Seed built-in policies if the table is empty
  const policyCount = await db.execute(sql`SELECT COUNT(*) as c FROM policies`);
  const count = Number((policyCount as unknown as { rows: Array<{ c: string }> }).rows[0]?.c ?? 0);
  if (count === 0) {
    const hrContent = JSON.stringify([
      { title: "1. Purpose", content: "This policy defines the standards, processes, and KPI framework for the Nextwo HR Operations function. It establishes a structured approach to workforce management, ensuring workforce continuity, compliance discipline, and operational excellence." },
      { title: "2. Scope", content: "Applies to all HR Operations staff including HR Manager, HR Business Partners, and HR Operations Coordinators. Covers the full employee lifecycle from onboarding through separation." },
      { title: "3. HR KPI Framework — 7 Core KPIs", subsections: [
        { heading: "HR1 — Existing Employee Retention (30% weight)", body: "Measures retained employees from the opening annual cohort after excluding approved non-HR exits. Quarterly targets: Q1≥97%, Q2≥95%, Q3≥92%, Q4≥90%." },
        { heading: "HR2 — New Employee Retention After Probation (15% weight)", body: "N/A in Q1. Targets: Q2≥95%, Q3≥92%, Q4≥90%. Formula: (Passed Probation − Left After Probation) / Passed Probation." },
        { heading: "HR3 — Resignation Notification SLA (10% weight)", body: "100% of resignations notified to HRBP within 2 hours. Zero resignations = fully compliant." },
        { heading: "HR4 — Leadership Retention (10% weight)", body: "100% of identified critical leaders retained at quarter end." },
        { heading: "HR5 — Timesheet Submission to Finance (10% weight)", body: "Combined on-time (70%) and error-free (30%) monthly timesheets. Aggregated to quarterly score." },
        { heading: "HR6 — Employee Engagement Survey (10% weight)", body: "Q2 (H1) and Q4 (H2) only. Target ≥70% response rate, timely deployment, action plan submitted." },
        { heading: "HR7 — HR Process Doc & Audit Compliance (15% weight)", body: "Q1: 5 docs target. Q2-Q4: 9 docs + audit. Effective=1.0, Satisfactory=0.7, Needs Improvement=0.3." },
      ]},
      { title: "4. Scoring Methodology", content: "Each KPI scored as % of target. Scores above target exceed 100% (capped at 150%). Overall score = weighted average. N/A quarters excluded." },
      { title: "5. Data Entry & Governance", content: "KPI data entered by 5th working day after quarter close. Restricted to HR Managers and Administrators. Entries timestamped; changes after 10th day require written approval." },
    ]);
    const salesContent = JSON.stringify([
      { title: "1. Purpose and Scope", content: "Defines standards, processes, and responsibilities for the Nextwo Sales organization. Covers Lead Generation through Contract Signature and PO Issuance. Responsibility transfers to Account Management immediately upon deal close." },
      { title: "2. Organizational Hierarchy", content: "CCO → Sales Manager → Sales Representative(s). CCO holds strategic oversight and final contract approval. Sales Managers own pipeline management. Sales Reps own full-cycle sales execution." },
      { title: "3. Pricing Authority Matrix", subsections: [
        { heading: "≥18% Margin", body: "Sales Representative standard authority. No additional approval required." },
        { heading: "13–18% Margin", body: "Requires written approval from the Chief Commercial Officer (CCO)." },
        { heading: "10–13% Margin", body: "Requires written approval from the Chief Executive Officer (CEO)." },
        { heading: "Below 10% Margin", body: "Requires formal Board of Directors resolution." },
        { heading: "Price Adjustments", body: "Any adjustment to initial offer price requires written CCO approval before client communication." },
      ]},
      { title: "4. Sales Pipeline Stages", subsections: [
        { heading: "Stage 1 — Lead (10%)", body: "Initial contact, interest expressed. Exit: meeting scheduled." },
        { heading: "Stage 2 — Qualified (25%)", body: "Client needs confirmed, budget identified." },
        { heading: "Stage 3 — Pilot (40%)", body: "Optional trial engagement. Exit: pilot success confirmed." },
        { heading: "Stage 4 — Proposal (50%)", body: "Formal proposal developed and sent." },
        { heading: "Stage 5 — Negotiation (75%)", body: "Terms being discussed." },
        { heading: "Stage 6 — Won (100%)", body: "Contract signed, PO issued. Owner: CCO." },
        { heading: "Stage 7 — Handoff", body: "Transfer to Account Management. Handoff meeting completed; dossier submitted." },
      ]},
      { title: "5. Sales KPI Framework — 5 KPIs", subsections: [
        { heading: "S1 — New Sales Revenue ACV (30%)", body: "Annual target: 750,000 JOD. Quarterly: Q1=0, Q2=112,500, Q3=262,500 cumulative, Q4=375,000 cumulative." },
        { heading: "S2 — New Logos Acquired (20%)", body: "Annual target: 6 logos (2 Fintech, 2 Enterprise, 2 Semi-Gov)." },
        { heading: "S3 — Average Deal Margin (10%)", body: "Target: ≥15%." },
        { heading: "S4 — T2 Qualified Meetings (20%)", body: "6 per month from March. Q1=6, Q2-Q4=18/quarter." },
        { heading: "S5 — Pipeline Health (20%)", body: "Coverage ≥3x target, 15+ opportunities, ≥20% conversion." },
      ]},
    ]);
    const amContent = JSON.stringify([
      { title: "1. Purpose", content: "Establishes post-sales operations rules and methods for client success. Primary goal: maximize client lifetime value through strategic partnership, operational excellence, and sustainable growth." },
      { title: "2. Organizational Hierarchy", content: "CCO → Key Account Director (KAD) → Key Account Manager (KAM). KAM is single point of accountability for the client relationship." },
      { title: "3. Communication Protocol (Green/Red Path)", subsections: [
        { heading: "Green Path — Allowed Direct Communication", body: "Finance (reports, invoices), HRBP/Recruitment (job requests), HR (attendance, vacation), IT Support (device specs). AM must always be CC'd." },
        { heading: "Red Path — Must Go Via AM", body: "Finance (discounts, offers, upselling), HR (benefits disputes, resignations), HRBP (replacements, price negotiations). Any topic affecting contractual/financial status is automatically Red." },
      ]},
      { title: "4. The 6 Pillars of Account Management", subsections: [
        { heading: "Pillar 1 — Client Satisfaction (NPS & Health)", body: "Monthly KAM check-in, bi-annual NPS survey, quarterly stakeholder mapping update." },
        { heading: "Pillar 2 — Quality of Delivery (Service Excellence)", body: "Weekly SLA monitoring, 24-hour escalation, 4-hour client communication on major outages." },
        { heading: "Pillar 3 — Retention (Contract & Resource Stability)", body: "Annual stay interviews, resource stability reviews, 21-30 day replacement SLA." },
        { heading: "Pillar 4 — Renewal & Upselling (Growth)", body: "Annual upsell target: 1.3M JOD (325K/quarter). 90-day resource forecast required." },
        { heading: "Pillar 5 — Quarterly Business Review (QBR)", body: "Tier-1: mandatory quarterly QBR. Tier-2: bi-annual QBR." },
        { heading: "Pillar 6 — Financial Stewardship", body: "Collection On Time ≥90%. Payment terms improvement: 4 clients/year moved to ≤30 days." },
      ]},
      { title: "5. AM KPI Framework — 9 KPIs", subsections: [
        { heading: "AM1 — Net Revenue Retention (20%)", body: "Target: ≥100% MRR." },
        { heading: "AM2 — Upselling Revenue (20%)", body: "Annual target: 1.3M JOD." },
        { heading: "AM3 — Collection On Time (20%)", body: "Target: ≥90% of invoices within contractual terms." },
        { heading: "AM4 — Client Satisfaction (10%)", body: "Target: ≥80% of clients meeting satisfaction target." },
        { heading: "AM5 — Client Engagement (8%)", body: "12 touchpoints per client per year." },
        { heading: "AM6 — Client Visits to Nextwo (5%)", body: "Annual target: ≥6 strategic client visits." },
        { heading: "AM7 — Stability & Engagement (7%)", body: "Client-side issues resolved within 5 business days. Target: ≥95%." },
        { heading: "AM8 — Payment Terms Improvement (5%)", body: "Annual target: 4 clients moved to ≤30-day terms." },
        { heading: "AM9 — Audit Compliance (5%)", body: "Achieve 'Effective' internal audit rating AND ≥90% Critical/High findings closed on time." },
      ]},
    ]);
    await db.execute(sql`
      INSERT INTO policies (title, doc_id, category, version, effective_date, owner, content) VALUES
      ('HR Operations Policy & Procedures', 'POL-HR-001', 'HR', '1.0', 'February 2026', 'HR Manager', ${hrContent}::jsonb),
      ('Sales Policy and Procedures', 'POL-SALES-001', 'Sales', '1.0', 'February 2026', 'Chief Commercial Officer (CCO)', ${salesContent}::jsonb),
      ('Account Management Policy & Procedures', 'POL-AM-001', 'Account Management', '1.0', '01/03/2026', 'Chief Commercial Officer (CCO)', ${amContent}::jsonb)
    `);
  }

  // HR Ops — monthly HC report data (uploaded month by month, then aggregated to quarters)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS hr_ops_monthly (
      id                     SERIAL PRIMARY KEY,
      year                   INTEGER NOT NULL,
      month                  INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      cohort_start           INTEGER NOT NULL DEFAULT 0,
      cohort_end             INTEGER NOT NULL DEFAULT 0,
      voluntary_resignations INTEGER NOT NULL DEFAULT 0,
      probation_leavers      INTEGER NOT NULL DEFAULT 0,
      total_departures       INTEGER NOT NULL DEFAULT 0,
      new_hires              INTEGER NOT NULL DEFAULT 0,
      resignations           INTEGER NOT NULL DEFAULT 0,
      terminations           INTEGER NOT NULL DEFAULT 0,
      approved_exclusions    INTEGER NOT NULL DEFAULT 0,
      file_name              TEXT    NOT NULL DEFAULT '',
      updated_at             TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE(year, month)
    )
  `);
  // Add approved_exclusions to existing tables that predate this column
  await db.execute(sql`
    ALTER TABLE hr_ops_monthly
      ADD COLUMN IF NOT EXISTS approved_exclusions INTEGER NOT NULL DEFAULT 0
  `);

  // Employee KPIs — personal KPI tracker per employee
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS employee_kpis (
      id             SERIAL PRIMARY KEY,
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title          TEXT NOT NULL,
      category       TEXT NOT NULL DEFAULT 'General',
      unit           TEXT NOT NULL DEFAULT '%',
      target         NUMERIC(14,2) NOT NULL DEFAULT 100,
      actual         NUMERIC(14,2),
      weight         NUMERIC(5,2) NOT NULL DEFAULT 0,
      period         TEXT NOT NULL DEFAULT 'monthly' CHECK (period IN ('weekly','monthly','quarterly')),
      year           INTEGER NOT NULL DEFAULT 2026,
      period_number  INTEGER NOT NULL DEFAULT 1,
      notes          TEXT NOT NULL DEFAULT '',
      status         TEXT NOT NULL DEFAULT 'ON_TRACK'
                     CHECK (status IN ('ON_TRACK','AT_RISK','ACHIEVED','MISSED','NA')),
      created_at     TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at     TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_employee_kpis_user ON employee_kpis (user_id)
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_employee_kpis_period ON employee_kpis (year, period, period_number)
  `);
  // Direction: whether higher or lower actual is better (for correct achievement scoring).
  await db.execute(sql`ALTER TABLE employee_kpis ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'higher'`);

  // Object upload grants — server-controlled mapping of (objectPath → userId, departmentId)
  // Written only at presign time; used as the immutable trust anchor for private-file download auth.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS object_upload_grants (
      id SERIAL PRIMARY KEY,
      object_path TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      department_id INTEGER,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  // verified_at — set by POST /storage/uploads/verify after compliance check passes.
  // NULL = unverified (pending or abandoned). Unverified grants older than the TTL
  // window are purged by purgeStaleUnverifiedGrants() in the storage route.
  await db.execute(sql`
    ALTER TABLE object_upload_grants
      ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ
  `);

  // Backfill grants for file_url values that existed before this table was introduced.
  // Attributes each existing object to its document author (or completion submitter) and
  // the document's department so that historical attachments remain accessible.
  await db.execute(sql`
    INSERT INTO object_upload_grants (object_path, user_id, department_id)
    SELECT DISTINCT
      d.file_url,
      COALESCE(d.author_id, (SELECT id FROM users WHERE role = 'SUPER_ADMIN' ORDER BY id LIMIT 1)) AS user_id,
      d.department_id
    FROM documents d
    WHERE d.file_url IS NOT NULL
      AND d.file_url LIKE '/objects/%'
    ON CONFLICT (object_path) DO NOTHING
  `);
  await db.execute(sql`
    INSERT INTO object_upload_grants (object_path, user_id, department_id)
    SELECT DISTINCT
      pc.file_url,
      pc.user_id,
      d.department_id
    FROM policy_completions pc
    JOIN documents d ON d.id = pc.document_id
    WHERE pc.file_url IS NOT NULL
      AND pc.file_url LIKE '/objects/%'
    ON CONFLICT (object_path) DO NOTHING
  `);

  // AI Conversations — department scope snapshot
  // Stores the department the conversation was created under so that access can
  // be revoked when the user is transferred to a different department.
  await db.execute(sql`
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id)
  `);
  // Existing conversations intentionally retain department_id=NULL after column
  // creation. Backfilling from the user's current department is unsafe: a user
  // who was already transferred before this patch would have their old
  // conversations attributed to their new department, preserving unauthorized
  // access to prior-department policy excerpts in message history.
  //
  // With department_id=NULL, canAccessConversation() denies access to all
  // pre-existing conversations for non-SUPER_ADMIN users, which is the only
  // correct security outcome when the original authorization context is unknown.
  // New conversations created after this migration always carry the correct
  // department snapshot at creation time.

  // ── Policies v2: rich schema + department FK ─────────────────────────────
  // Enable pgvector for clause embeddings
  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);

  // Add department_id FK (replaces text category for filtering)
  await db.execute(sql`
    ALTER TABLE policies
      ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL
  `);
  // Pass 1 — exact match: category text equals department name (case-insensitive)
  await db.execute(sql`
    UPDATE policies p
    SET    department_id = d.id
    FROM   departments d
    WHERE  LOWER(d.name) = LOWER(p.category)
    AND    p.department_id IS NULL
  `);

  // Pass 2 — HR fallback: policies still unassigned whose category or title
  // contains HR-related terms are attributed to the HR department.
  // Covers variants like "Human Resources", "HR Ops", "HR Operations Policy", etc.
  // Only runs when department_id IS NULL so it never overwrites an assigned dept.
  await db.execute(sql`
    UPDATE policies p
    SET    department_id = d.id
    FROM   departments d
    WHERE  d.name = 'HR'
    AND    p.department_id IS NULL
    AND    (
             LOWER(p.category) LIKE '%hr%'
          OR LOWER(p.category) LIKE '%human resource%'
          OR LOWER(p.title)    LIKE '%hr%'
          OR LOWER(p.title)    LIKE '%human resource%'
    )
  `);

  // Pass 3 — title-pattern fallback for remaining departments:
  // policies whose title contains the department name are attributed to that dept.
  // Handles cases where the category was left as "General" but the title is clear.
  await db.execute(sql`
    UPDATE policies p
    SET    department_id = d.id
    FROM   departments d
    WHERE  p.department_id IS NULL
    AND    LOWER(p.title) LIKE '%' || LOWER(d.name) || '%'
  `);

  // Lifecycle & metadata
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS review_date       TEXT NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS status            TEXT NOT NULL DEFAULT 'draft'`);
  await db.execute(sql`
    DO $$ BEGIN
      ALTER TABLE policies ADD CONSTRAINT policies_status_check
        CHECK (status IN ('draft','published','archived'));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);

  // Structured content fields
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS purpose                TEXT NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS scope                  TEXT NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS definitions            JSONB NOT NULL DEFAULT '[]'`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS policy_statement       TEXT NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS procedures             JSONB NOT NULL DEFAULT '[]'`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS roles_responsibilities TEXT NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS compliance_exceptions  TEXT NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS "references"           JSONB NOT NULL DEFAULT '[]'`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS revision_history       JSONB NOT NULL DEFAULT '[]'`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS tags                  TEXT[] NOT NULL DEFAULT '{}'`);

  // ── Phase B audit/slug additions (idempotent) ─────────────────────────────────────────────────────────────────────
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS slug TEXT`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL`);
  // Backfill slug from doc_id (lowercased) for any existing rows where slug is null.
  // DISTINCT ON (LOWER(doc_id)) ensures we update at most one row per unique doc_id
  // even when duplicates exist, preventing unique-constraint collisions on re-runs.
  await db.execute(sql`
    UPDATE policies SET slug = LOWER(doc_id)
    WHERE id IN (
      SELECT DISTINCT ON (LOWER(doc_id)) id
      FROM policies
      WHERE slug IS NULL AND doc_id IS NOT NULL AND doc_id <> ''
        AND LOWER(doc_id) NOT IN (
          SELECT slug FROM policies WHERE slug IS NOT NULL
        )
      ORDER BY LOWER(doc_id), id ASC
    )
  `);
  // Unique index on slug (partial: skip nulls so we never reject inserts before backfill on legacy rows)
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_policies_slug ON policies (slug) WHERE slug IS NOT NULL`);
  // Composite index for the most common filter path (department + status)
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_policies_dept_status ON policies (department_id, status)`);
  // Index on department_id alone for joins / dept-scoped lookups
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_policies_dept ON policies (department_id)`);
  // Audit-friendly default for updated_at: ensure trigger-less updates still bump updated_at via app code
  await db.execute(sql`ALTER TABLE policies ALTER COLUMN updated_at SET DEFAULT NOW()`);

  // ── Clauses: numbered policy statement clauses with vector embeddings ───────
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS clauses (
      id             SERIAL PRIMARY KEY,
      policy_id      INTEGER NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
      clause_number  TEXT    NOT NULL,
      text           TEXT    NOT NULL,
      embedding      vector(1536),
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_clauses_policy_id ON clauses (policy_id)`);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_clauses_embedding
    ON clauses USING ivfflat (embedding vector_cosine_ops)
    WHERE embedding IS NOT NULL
  `);

  // === Departments: stable code column ===
  // Adds a unique `code` column used as a stable, environment-independent
  // identifier for canonical departments (e.g. 'HR'). This replaces the
  // previous pattern of relying on the numeric primary key being a certain
  // value, which is not guaranteed across environments.
  await db.execute(sql`
    ALTER TABLE departments ADD COLUMN IF NOT EXISTS code TEXT UNIQUE
  `);
  // Stamp the HR department with code='HR' using the exact canonical name
  // 'HR Guild' from the seed. This is an exact string match — no fuzzy
  // patterns — so it cannot accidentally tag the wrong department.
  // Idempotent: the WHERE clause skips rows that already have a code.
  await db.execute(sql`
    UPDATE departments
    SET code = 'HR'
    WHERE LOWER(name) IN ('hr', 'hr guild', 'human resources')
      AND code IS NULL
  `);

  // Post-migration invariant: exactly one department must carry code='HR'.
  // If the invariant is violated (zero or more than one), the server logs a
  // startup error and refuses to proceed so the problem surfaces immediately
  // rather than silently granting or denying HR Ops access.
  const hrCodeCheck = await db.execute(sql`
    SELECT COUNT(*) AS cnt FROM departments WHERE code = 'HR'
  `);
  const hrCount = Number((hrCodeCheck.rows[0] as { cnt: string }).cnt);
  if (hrCount !== 1) {
    throw new Error(
      `[migrations] HR department invariant violated: expected exactly 1 department ` +
      `with code='HR', found ${hrCount}. ` +
      `Manually identify your HR department and run: ` +
      `UPDATE departments SET code='HR' WHERE name = '<your HR department name>'; ` +
      `then restart the server.`
    );
  }

  // === Canonical departments seed ===
  // Ensures core departments (e.g. Account Management) exist so dept-scoped
  // policies, users and KPIs can be attached. Idempotent via UNIQUE(name).
  await db.execute(sql`
    INSERT INTO departments (name, description) VALUES
      ('Account Management', 'Account Management department')
    ON CONFLICT (name) DO NOTHING;
  `);

  // ── Department policy stubs ───────────────────────────────────────────────
  // Ensures every department has at least one draft policy so staff immediately
  // see structure when they open the Policies tab.
  // Idempotent: only inserts for departments that have no policies at all.
  await db.execute(sql`
    INSERT INTO policies (title, doc_id, category, department_id, version, status, created_at, updated_at)
    SELECT
      d.name || ' Policy & Procedures'                                   AS title,
      'POL-' || UPPER(REPLACE(REPLACE(d.name, ' ', ''), '-', '')) || '-001' AS doc_id,
      d.name                                                             AS category,
      d.id                                                               AS department_id,
      '1.0'                                                              AS version,
      'draft'                                                            AS status,
      NOW(),
      NOW()
    FROM departments d
    WHERE NOT EXISTS (
      SELECT 1 FROM policies p WHERE p.department_id = d.id
    )
  `);

  // ── Ask Me query logs + feedback ─────────────────────────────────────────
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS ask_me_logs (
      id             SERIAL PRIMARY KEY,
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department_id  INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
      question       TEXT    NOT NULL,
      answer         TEXT    NOT NULL DEFAULT '',
      cited_clauses  JSONB   NOT NULL DEFAULT '[]',
      feedback       SMALLINT CHECK (feedback IN (-1, 1)),
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ask_me_logs_user ON ask_me_logs(user_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ask_me_logs_dept ON ask_me_logs(department_id)`);

  // ── Ask Me rate-limit: sliding window counter per user ───────────────────
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS ask_me_rate_limits (
      user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      count       INTEGER NOT NULL DEFAULT 0,
      window_start TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // ── AM Ops Scorecard ─────────────────────────────────────────────────────
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS am_ops_setup (
      id                   SERIAL PRIMARY KEY,
      year                 INTEGER NOT NULL UNIQUE DEFAULT 2026,
      baseline_mrr         NUMERIC(15,2) NOT NULL DEFAULT 0,
      total_clients        INTEGER NOT NULL DEFAULT 0,
      clients_over_30_days INTEGER NOT NULL DEFAULT 0,
      updated_at           TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS am_ops_monthly (
      id         SERIAL PRIMARY KEY,
      year       INTEGER NOT NULL,
      month      INTEGER NOT NULL,
      data       JSONB   NOT NULL DEFAULT '{}',
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE(year, month)
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS am_ops_quarterly (
      id         SERIAL PRIMARY KEY,
      year       INTEGER NOT NULL,
      quarter    INTEGER NOT NULL,
      data       JSONB   NOT NULL DEFAULT '{}',
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE(year, quarter)
    )
  `);

  // ── HRBP Ops Snapshot ────────────────────────────────────────────────────
  // Stores one recruitment snapshot per (year, quarter). Older rows (pre-Q
  // support) that have no year/quarter are left in place and are accessible
  // via the "latest" fallback on the GET endpoint.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS hrbp_snapshot (
      id          SERIAL PRIMARY KEY,
      year        INTEGER NOT NULL DEFAULT 2026,
      quarter     INTEGER NOT NULL DEFAULT 1,
      report_date DATE    NOT NULL DEFAULT CURRENT_DATE,
      data        JSONB   NOT NULL DEFAULT '{}',
      imported_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE(year, quarter)
    )
  `);
  // Add year/quarter to any rows inserted before this migration (one-time backfill).
  await db.execute(sql`
    ALTER TABLE hrbp_snapshot ADD COLUMN IF NOT EXISTS year    INTEGER NOT NULL DEFAULT 2026
  `);
  await db.execute(sql`
    ALTER TABLE hrbp_snapshot ADD COLUMN IF NOT EXISTS quarter INTEGER NOT NULL DEFAULT 1
  `);
  // Unique constraint — idempotent guard for environments where the table
  // already existed without the constraint.
  await db.execute(sql`
    DO $$ BEGIN
      ALTER TABLE hrbp_snapshot ADD CONSTRAINT hrbp_snapshot_year_quarter_key UNIQUE (year, quarter);
    EXCEPTION WHEN duplicate_table THEN NULL;
    END $$
  `);
  // Stamp department codes so dept-access guards can resolve them reliably
  await db.execute(sql`
    UPDATE departments SET code = 'HRBP'
    WHERE LOWER(name) LIKE '%hrbp%'
      AND (code IS NULL OR code = '')
  `);
  await db.execute(sql`
    UPDATE departments SET code = 'AM'
    WHERE LOWER(name) IN ('account management','am','account mgmt')
      AND (code IS NULL OR code = '')
  `);
  await db.execute(sql`
    UPDATE departments SET code = 'HR'
    WHERE LOWER(name) IN ('hr','human resources','hr operations','hr ops')
      AND (code IS NULL OR code = '')
  `);

  // ── HRBP seed: initial 2026-05-17 dataset (Q2 2026) ─────────────────────
  // Inserted once via ON CONFLICT DO NOTHING. Provides a non-empty first load
  // so the dashboard is populated before the first real Excel import.
  await db.execute(sql`
    INSERT INTO hrbp_snapshot (year, quarter, report_date, data) VALUES (
      2026, 2, '2026-05-17',
      ${JSON.stringify({
        reportDate: "2026-05-17",
        strategicKpis: {
          avgTimeToSource: 6, avgTimeToFill: 11, avgTimeToHire: 13,
          offerAcceptanceRate: 95, avgCvAcceptance: 93,
          totalHires: 19, totalApplicants: 7425,
          aiCostPerHireJod: 22.84, aiCostTotalJod: 434.01,
          totalReachedClientReview: 187, totalReachedInterview: 89,
        },
        jobTypeSummary: {
          pilot_client: { activeCount: 8,  targetDays: 5, avgActualDays: 4.2 },
          new:          { activeCount: 16, targetDays: 7, avgActualDays: 7.8 },
          replacement:  { activeCount: 11, targetDays: 7, avgActualDays: 6.1 },
        },
        activeSlaBreaches: [
          { jobId: 57, title: "Software Engineer",         company: "TAWAL",   daysOpen: 45, avgSourcing: 12 },
          { jobId: 43, title: "Project Manager",           company: "TAWAL",   daysOpen: 38, avgSourcing: 10 },
          { jobId: 72, title: "Senior Accountant",         company: "Adnan",   daysOpen: 51, avgSourcing: 15 },
          { jobId: 79, title: "HR Specialist",             company: "Elm",     daysOpen: 33, avgSourcing:  9 },
          { jobId: 46, title: "Business Analyst",          company: "TAWAL",   daysOpen: 42, avgSourcing: 11 },
          { jobId: 83, title: "Finance Manager",           company: "MAADEN",  daysOpen: 36, avgSourcing:  8 },
        ],
        criticalWatchlist: [
          { jobId: 57, title: "Software Engineer",         company: "TAWAL",   daysOpen: 45, health: "red" },
          { jobId: 43, title: "Project Manager",           company: "TAWAL",   daysOpen: 38, health: "red" },
          { jobId: 72, title: "Senior Accountant",         company: "Adnan",   daysOpen: 51, health: "red" },
          { jobId: 79, title: "HR Specialist",             company: "Elm",     daysOpen: 33, health: "red" },
          { jobId: 46, title: "Business Analyst",          company: "TAWAL",   daysOpen: 42, health: "red" },
          { jobId: 83, title: "Finance Manager",           company: "MAADEN",  daysOpen: 36, health: "red" },
        ],
        teamPerformance: [
          { recruiter: "Ahmad", slaHitPct: 67,  avgTts: 2.6, execDelayJobs: 1, daysBlocked:  69, jobCount: 21 },
          { recruiter: "Anas",  slaHitPct: 100, avgTts: 4.0, execDelayJobs: 0, daysBlocked:   0, jobCount:  1 },
          { recruiter: "Rama",  slaHitPct: 86,  avgTts: 2.1, execDelayJobs: 1, daysBlocked: 106, jobCount: 13 },
        ],
        clientHub: [
          { client: "TAWAL",                avgReviewDays: 14, stalledJobs: 3, jobCount: 8 },
          { client: "Elm",                   avgReviewDays: 12, stalledJobs: 1, jobCount: 4 },
          { client: "MAADEN",               avgReviewDays: 11, stalledJobs: 1, jobCount: 3 },
          { client: "Cloud Solutions",      avgReviewDays:  6, stalledJobs: 0, jobCount: 3 },
          { client: "Dinar",                avgReviewDays:  5, stalledJobs: 0, jobCount: 2 },
          { client: "Adnan",                avgReviewDays:  8, stalledJobs: 0, jobCount: 2 },
          { client: "Al Madar",             avgReviewDays:  4, stalledJobs: 0, jobCount: 2 },
          { client: "Tamkeen",              avgReviewDays:  7, stalledJobs: 0, jobCount: 2 },
          { client: "Sama",                 avgReviewDays:  3, stalledJobs: 0, jobCount: 1 },
          { client: "GreenTech",            avgReviewDays:  5, stalledJobs: 0, jobCount: 1 },
          { client: "Noor Holdings",        avgReviewDays:  6, stalledJobs: 0, jobCount: 1 },
          { client: "Riyadh Capital",       avgReviewDays:  4, stalledJobs: 0, jobCount: 1 },
          { client: "Barq",                 avgReviewDays:  3, stalledJobs: 0, jobCount: 1 },
          { client: "Safwa",                avgReviewDays:  5, stalledJobs: 0, jobCount: 1 },
          { client: "Khaleej Holdings",     avgReviewDays:  4, stalledJobs: 0, jobCount: 1 },
        ],
        sourcingRoi: [
          { source: "LinkedIn",         candidates: 4176, reachedInterview: 56, hires: 9, selectionPct: 0.0022 },
          { source: "Company Website",  candidates: 2393, reachedInterview:  8, hires: 3, selectionPct: 0.0013 },
          { source: "Social Media",     candidates:  720, reachedInterview: 15, hires: 5, selectionPct: 0.0069 },
          { source: "Referral",         candidates:  136, reachedInterview: 10, hires: 2, selectionPct: 0.0147 },
        ],
        jobTypeSlas: [
          { jobId: 57, title: "Software Engineer",              type: "new",          daysOpen: 45, sourcingAvg: 12, sourcingSla:  7, status: "red"    },
          { jobId: 43, title: "Project Manager",                type: "replacement",  daysOpen: 38, sourcingAvg: 10, sourcingSla:  7, status: "red"    },
          { jobId: 72, title: "Senior Accountant",              type: "replacement",  daysOpen: 51, sourcingAvg: 15, sourcingSla:  7, status: "red"    },
          { jobId: 79, title: "HR Specialist",                  type: "new",          daysOpen: 33, sourcingAvg:  9, sourcingSla:  7, status: "red"    },
          { jobId: 46, title: "Business Analyst",               type: "pilot_client", daysOpen: 42, sourcingAvg: 11, sourcingSla:  5, status: "red"    },
          { jobId: 83, title: "Finance Manager",                type: "replacement",  daysOpen: 36, sourcingAvg:  8, sourcingSla:  7, status: "red"    },
          { jobId: 31, title: "Recruitment Specialist",         type: "new",          daysOpen: 22, sourcingAvg:  6, sourcingSla:  7, status: "orange" },
          { jobId: 55, title: "Operations Manager",             type: "replacement",  daysOpen: 18, sourcingAvg:  6, sourcingSla:  7, status: "orange" },
          { jobId: 61, title: "Data Analyst",                   type: "pilot_client", daysOpen: 14, sourcingAvg:  5, sourcingSla:  5, status: "orange" },
          { jobId: 68, title: "Marketing Manager",              type: "new",          daysOpen: 20, sourcingAvg:  7, sourcingSla:  7, status: "orange" },
          { jobId: 74, title: "Legal Counsel",                  type: "replacement",  daysOpen: 17, sourcingAvg:  6, sourcingSla:  7, status: "orange" },
          { jobId: 78, title: "IT Infrastructure Lead",         type: "new",          daysOpen: 19, sourcingAvg:  7, sourcingSla:  7, status: "orange" },
          { jobId: 80, title: "Customer Success Manager",       type: "pilot_client", daysOpen: 13, sourcingAvg:  5, sourcingSla:  5, status: "orange" },
          { jobId: 85, title: "Supply Chain Coordinator",       type: "new",          daysOpen: 21, sourcingAvg:  7, sourcingSla:  7, status: "orange" },
          { jobId: 12, title: "Sales Executive",                type: "new",          daysOpen:  6, sourcingAvg:  3, sourcingSla:  7, status: "green"  },
          { jobId: 18, title: "Admin Assistant",                type: "replacement",  daysOpen:  5, sourcingAvg:  2, sourcingSla:  7, status: "green"  },
          { jobId: 22, title: "Procurement Officer",            type: "new",          daysOpen:  8, sourcingAvg:  4, sourcingSla:  7, status: "green"  },
          { jobId: 27, title: "Graphic Designer",               type: "pilot_client", daysOpen:  4, sourcingAvg:  2, sourcingSla:  5, status: "green"  },
          { jobId: 33, title: "Content Writer",                 type: "new",          daysOpen:  7, sourcingAvg:  3, sourcingSla:  7, status: "green"  },
          { jobId: 36, title: "Compliance Officer",             type: "replacement",  daysOpen:  9, sourcingAvg:  4, sourcingSla:  7, status: "green"  },
          { jobId: 39, title: "QA Engineer",                    type: "new",          daysOpen:  6, sourcingAvg:  3, sourcingSla:  7, status: "green"  },
          { jobId: 41, title: "Social Media Specialist",        type: "pilot_client", daysOpen:  3, sourcingAvg:  2, sourcingSla:  5, status: "green"  },
          { jobId: 48, title: "Network Engineer",               type: "new",          daysOpen:  8, sourcingAvg:  4, sourcingSla:  7, status: "green"  },
          { jobId: 52, title: "Training Coordinator",           type: "replacement",  daysOpen:  5, sourcingAvg:  3, sourcingSla:  7, status: "green"  },
          { jobId: 54, title: "Payroll Specialist",             type: "new",          daysOpen:  4, sourcingAvg:  2, sourcingSla:  7, status: "green"  },
          { jobId: 58, title: "Logistics Coordinator",          type: "pilot_client", daysOpen:  3, sourcingAvg:  2, sourcingSla:  5, status: "green"  },
          { jobId: 62, title: "Product Owner",                  type: "new",          daysOpen:  9, sourcingAvg:  5, sourcingSla:  7, status: "green"  },
          { jobId: 65, title: "Technical Writer",               type: "replacement",  daysOpen:  6, sourcingAvg:  3, sourcingSla:  7, status: "green"  },
          { jobId: 69, title: "UX Designer",                    type: "pilot_client", daysOpen:  4, sourcingAvg:  2, sourcingSla:  5, status: "green"  },
          { jobId: 71, title: "DevOps Engineer",                type: "new",          daysOpen:  7, sourcingAvg:  4, sourcingSla:  7, status: "green"  },
          { jobId: 75, title: "Customer Support Agent",         type: "replacement",  daysOpen:  3, sourcingAvg:  2, sourcingSla:  7, status: "green"  },
          { jobId: 77, title: "Brand Manager",                  type: "new",          daysOpen:  8, sourcingAvg:  4, sourcingSla:  7, status: "green"  },
          { jobId: 81, title: "Risk Analyst",                   type: "pilot_client", daysOpen:  5, sourcingAvg:  3, sourcingSla:  5, status: "green"  },
          { jobId: 84, title: "Office Manager",                 type: "replacement",  daysOpen:  4, sourcingAvg:  2, sourcingSla:  7, status: "green"  },
          { jobId: 88, title: "Internal Auditor",               type: "new",          daysOpen:  6, sourcingAvg:  3, sourcingSla:  7, status: "green"  },
        ],
      })}::jsonb
    ) ON CONFLICT (year, quarter) DO NOTHING
  `);

  // ── Policies: original source file storage ───────────────────────────────
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS original_file     BYTEA`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS original_filename TEXT`);
  await db.execute(sql`ALTER TABLE policies ADD COLUMN IF NOT EXISTS original_mimetype TEXT`);

  // ── Sales Ops Scorecard ───────────────────────────────────────────────────
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sales_ops_setup (
      id                 SERIAL PRIMARY KEY,
      year               INTEGER NOT NULL UNIQUE DEFAULT 2026,
      annual_target      NUMERIC(15,2) NOT NULL DEFAULT 0,
      q1_target          NUMERIC(15,2) NOT NULL DEFAULT 0,
      q2_target          NUMERIC(15,2) NOT NULL DEFAULT 0,
      q3_target          NUMERIC(15,2) NOT NULL DEFAULT 0,
      q4_target          NUMERIC(15,2) NOT NULL DEFAULT 0,
      active_sales_reps  INTEGER       NOT NULL DEFAULT 0,
      baseline_deal_size NUMERIC(15,2) NOT NULL DEFAULT 0,
      updated_at         TIMESTAMP     NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sales_ops_monthly (
      id                      SERIAL PRIMARY KEY,
      year                    INTEGER       NOT NULL,
      month                   INTEGER       NOT NULL CHECK (month BETWEEN 1 AND 12),
      new_leads               INTEGER       NOT NULL DEFAULT 0,
      qualified_opportunities INTEGER       NOT NULL DEFAULT 0,
      pipeline_value          NUMERIC(15,2) NOT NULL DEFAULT 0,
      opportunities_won       INTEGER       NOT NULL DEFAULT 0,
      opportunities_lost      INTEGER       NOT NULL DEFAULT 0,
      closed_won_revenue      NUMERIC(15,2) NOT NULL DEFAULT 0,
      new_logos               INTEGER       NOT NULL DEFAULT 0,
      forecast_revenue        NUMERIC(15,2) NOT NULL DEFAULT 0,
      avg_sales_cycle_days    NUMERIC(8,2)  NOT NULL DEFAULT 0,
      updated_at              TIMESTAMP     NOT NULL DEFAULT NOW(),
      UNIQUE(year, month)
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sales_ops_quarterly (
      id         SERIAL PRIMARY KEY,
      year       INTEGER   NOT NULL,
      quarter    INTEGER   NOT NULL CHECK (quarter BETWEEN 1 AND 4),
      kpi_id     INTEGER   NOT NULL,
      data       JSONB     NOT NULL DEFAULT '{}',
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE(year, quarter, kpi_id)
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sales_ops_pipeline (
      id                  SERIAL PRIMARY KEY,
      year                INTEGER       NOT NULL,
      quarter             INTEGER       NOT NULL CHECK (quarter BETWEEN 1 AND 4),
      client_name         TEXT          NOT NULL DEFAULT '',
      stage               TEXT          NOT NULL DEFAULT 'Lead',
      deal_value          NUMERIC(15,2) NOT NULL DEFAULT 0,
      expected_close_date TEXT          NOT NULL DEFAULT '',
      owner               TEXT          NOT NULL DEFAULT '',
      updated_at          TIMESTAMP     NOT NULL DEFAULT NOW()
    )
  `);

  // Stamp Sales department code
  await db.execute(sql`
    UPDATE departments SET code = 'SALES'
    WHERE LOWER(name) = 'sales'
      AND (code IS NULL OR code = '')
  `);

  // Odoo HR sync snapshots
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS odoo_hr_snapshots (
      id SERIAL PRIMARY KEY,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
      synced_at TIMESTAMP NOT NULL DEFAULT NOW(),
      UNIQUE (year, month)
    )
  `);

  // Integration settings (Odoo + SecureLogin connection; passwords encrypted at rest)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS integration_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      odoo_url TEXT, odoo_db TEXT, odoo_user TEXT, odoo_password_enc TEXT,
      securelogin_url TEXT, securelogin_user TEXT, securelogin_password_enc TEXT,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      CONSTRAINT integration_settings_singleton CHECK (id = 1)
    )
  `);

  // Sales Ops 2026 Tracker columns (S1-S5) - additive, idempotent
  await db.execute(sql`
    ALTER TABLE sales_ops_setup
      ADD COLUMN IF NOT EXISTS annual_acv_target         NUMERIC(15,2) NOT NULL DEFAULT 750000,
      ADD COLUMN IF NOT EXISTS annual_employee_target    INTEGER       NOT NULL DEFAULT 60,
      ADD COLUMN IF NOT EXISTS annual_logo_target        INTEGER       NOT NULL DEFAULT 6,
      ADD COLUMN IF NOT EXISTS t2_monthly_meeting_target INTEGER       NOT NULL DEFAULT 6
  `);
  await db.execute(sql`
    ALTER TABLE sales_ops_monthly
      ADD COLUMN IF NOT EXISTS acv_signed                NUMERIC(15,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS employees_requested       INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS logos_signed              INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS logos_fintech             INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS logos_enterprise          INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS logos_semigov             INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS deal_count                INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS sum_margin_pct            NUMERIC(10,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS t2_meetings               INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS pipeline_acv              NUMERIC(15,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS remaining_target          NUMERIC(15,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS qualified_opps            INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS proposals_cum             INTEGER       NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS signed_from_proposals_cum INTEGER       NOT NULL DEFAULT 0
  `);
  await db.execute(sql`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='sales_ops_setup' AND column_name='annual_target') THEN
        ALTER TABLE sales_ops_setup ALTER COLUMN annual_target DROP NOT NULL;
        ALTER TABLE sales_ops_setup ALTER COLUMN q1_target DROP NOT NULL;
        ALTER TABLE sales_ops_setup ALTER COLUMN q2_target DROP NOT NULL;
        ALTER TABLE sales_ops_setup ALTER COLUMN q3_target DROP NOT NULL;
        ALTER TABLE sales_ops_setup ALTER COLUMN q4_target DROP NOT NULL;
        ALTER TABLE sales_ops_setup ALTER COLUMN active_sales_reps DROP NOT NULL;
        ALTER TABLE sales_ops_setup ALTER COLUMN baseline_deal_size DROP NOT NULL;
      END IF;
      IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='sales_ops_monthly' AND column_name='new_leads') THEN
        ALTER TABLE sales_ops_monthly ALTER COLUMN new_leads DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN qualified_opportunities DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN pipeline_value DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN opportunities_won DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN opportunities_lost DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN closed_won_revenue DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN new_logos DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN forecast_revenue DROP NOT NULL;
        ALTER TABLE sales_ops_monthly ALTER COLUMN avg_sales_cycle_days DROP NOT NULL;
      END IF;
    END $$;
  `);

  console.log("Migrations applied.");
}
