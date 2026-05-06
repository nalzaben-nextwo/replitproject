# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Frontend**: React + Vite + TailwindCSS + shadcn/ui
- **Auth**: scrypt password hashing + express-session (cookie-based)
- **AI**: OpenAI via Replit AI Integrations proxy (SSE streaming)

## Structure

```text
artifacts-monorepo/
├── artifacts/
│   ├── api-server/         # Express API server (auth, CRUD, AI chat)
│   ├── portal/             # React Vite frontend (Nextwo-branded company portal)
│   └── mockup-sandbox/     # Component preview server
├── lib/
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   ├── db/                 # Drizzle ORM schema + DB connection
│   └── integrations/
│       └── openai-ai-server/ # OpenAI integration helper
├── scripts/
│   └── src/                # Utility scripts
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
└── package.json
```

## Application: Nextwo Portal — HR KPI System

### Navigation (as of 2026 rebuild)
| Route | Label | Roles |
|---|---|---|
| `/` | HR Dashboard | All (KPI data only for MANAGER/ADMIN) |
| `/hr-kpis` | HR KPIs | MANAGER, SUPER_ADMIN |
| `/am-kpis` | AM KPI Dashboard | MANAGER, SUPER_ADMIN |
| `/policies` | Policies | All authenticated |
| `/chat` | AI Oracle | All |
| `/spin` | Daily Spin | All |
| `/shop` | Loot Shop | All |
| `/users` | User Management | MANAGER, SUPER_ADMIN |
| `/departments` | Departments | SUPER_ADMIN |
| `/activity-log` | Activity Log | SUPER_ADMIN |

### HR KPI Framework — 7 KPIs
| Code | Name | Weight | Frequency |
|---|---|---|---|
| HR1 | Existing Employee Retention | 30% | Quarterly |
| HR2 | New Employee Retention (Post-Probation) | 15% | Quarterly (N/A Q1) |
| HR3 | Resignation Notification SLA (2hr) | 10% | Quarterly |
| HR4 | Leadership Retention | 10% | Quarterly |
| HR5 | Timesheet Submission to Finance | 10% | Monthly → Quarterly |
| HR6 | Employee Engagement Survey | 10% | Q2, Q4 only |
| HR7 | HR Process Doc & Audit Compliance | 15% | Quarterly |

### Key New Pages
- **HRDashboardHome** (`/src/pages/dashboard/HRDashboardHome.tsx`) — Overall HR score gauge, 7 KPI cards, year/quarter selector, summary stats
- **HRKpiPage** (`/src/pages/hr-kpis/HRKpiPage.tsx`) — Data entry for all 7 KPIs (accordion cards), Setup tab (cohort size, leaders, clients), Timesheet tab (per-client monthly HR5 data)
- **PoliciesPage** (`/src/pages/policies/PoliciesPage.tsx`) — HR, Sales, AM policy documents with subsections

### AM KPI Framework — 9 KPIs (from 2026 AM KPI Tracker)
| Code | Name | Weight | Target | Freq |
|---|---|---|---|---|
| AM1 | Net Revenue Retention (NRR) | 20% | ≥100% | Monthly MRR → Q score |
| AM2 | Upselling Revenue | 20% | 325K JOD/Q | Monthly sum → Q |
| AM3 | Collection On Time | 20% | ≥90% | collected/due ratio |
| AM4 | Client Satisfaction Score | 10% | ≥80% per client | surveyed/meeting ratio |
| AM5 | Client Engagement (Visits + QBRs) | 8% | 100% | visits+QBR rate avg |
| AM6 | Client Visits (Client to Nextwo) | 5% | ≥6/year cumulative | cumulative/Q*1.5 |
| AM7 | Stability & Engagement | 7% | ≥95% resolution | resolved/received |
| AM8 | Payment Terms Improvement | 5% | 4 clients by year-end | cumulative count/4 |
| AM9 | Audit Compliance | 5% | Effective + ≥90% | closure rate + Q4 rating |

**DB Tables**: `am_ops_setup` (year, baseline_mrr, total_clients, clients_over_30_days), `am_ops_monthly` (year, month, data JSONB), `am_ops_quarterly` (year, quarter, data JSONB)
**AM Ops API**: `GET/POST /am-ops/setup`, `GET/POST /am-ops/monthly`, `GET/POST /am-ops/quarterly`, `GET /am-ops/kpi-snapshot?year=&quarter=`

### Backend HR Ops Routes (mounted at /api/hr-ops)
- `GET /hr-ops/setup?year=YYYY` — fetch year setup (cohort, leaders, clients)
- `POST /hr-ops/setup` — save year setup
- `GET /hr-ops/quarterly?year=YYYY` — fetch all quarterly KPI entries for year
- `POST /hr-ops/quarterly` — save quarterly KPI data `{ year, quarter, kpi_id, data }`
- `GET /hr-ops/timesheet?year=YYYY` — fetch all timesheet rows for year
- `POST /hr-ops/timesheet` — save timesheet rows array
- `GET /hr-ops/kpi-snapshot?year=YYYY&quarter=Q` — calculated scorecard per KPI with scores, YTD, weighted total
- `GET /hr-ops/scorecard?year=YYYY` — full year scorecard

## Application: Nextwo Portal (RPG Edition)

Internal company portal branded as **Nextwo**, transformed into a Roblox-style multiplayer RPG experience.

### Design — Roblox RPG Theme
- **Brand**: "Nextwo RPG Portal" with ⚡ icon, Fredoka One display font
- **Fonts**: Fredoka One (display/headings), Nunito (body — rounded, bold, Roblox-like)
- **Colors**: Very dark navy (#0e0e14 bg), Roblox blue (#1d8fe8 primary), gold/amber (#f59e0b accent)
- **Style**: Dark gaming UI — chunky rounded cards with glow borders, Roblox-style 3D-bottom buttons
- **Skin Themes**: 8 gradient skins per character — shadow, fire, ice, nature, gold, royal, storm, void
- **Character Classes**: 10 emoji heroes — Wizard🧙, Hero🦸, Ninja🥷, Astronaut🧑‍🚀, Hacker🧑‍💻, Fox🦊, Dragon🐉, Unicorn🦄, Robo🤖, Siren🧜

### Features — RPG Gameplay
- **Character + Skin Picker**: Sidebar character card (click to edit) opens a picker with 10 character classes + 8 animated skin gradients; saved via PATCH /users/me/profile
- **Quest Board (`/documents`)**: Documents renamed to Quests. Each approved document has trivia quiz questions (3 per quest). Employees click "Start Quest" → answer trivia → earn Gold coins. Animated confetti on completion.
- **Boss Fights (`/objectives`)**: KPI/OKR objectives are bosses with HP bars. "Attack!" button reduces HP with damage-number pop animations. Boss defeated → victory modal + confetti.
- **Loot Shop (`/shop`)**: Shop grid with 8 seeded items (Dragon Border, Crystal Hat, Golden Aura, etc.). Buy items with Gold. Shows live gold balance. Category filters.
- **KPI Tasks (`/tasks`)**: Task management system linked to KPI objectives. Managers create tasks and assign to employees; employees update progress via slider. KPI progress auto-recalculates as avg of all linked task percentages.
- **Workspace (`/workspace`)**: Manager dashboard with employee cards, task review queue, inline approve/reject, + Add Task modal, and **Assign KPI** button (creates an objective directly linked to a specific employee).
- **HR Analytics (`/hr-dashboard`)**: Real-time HR dashboard with 2 tabs — "Analytics" (hires/resignations/turnover/charts) and "HR Tasks" (task list for onboarding/offboarding actions). Register Hire and Register Resignation auto-create HR tasks. 6-month trend chart, hire/resignation detail lists.
- **HR Tasks (`/hr-tasks`)**: Dedicated task management for new hire onboarding and resignation offboarding. Shows pending/in-progress/done counts, filterable task list per dept/type/status. Managers can Start, Done, Reopen, and add Notes. Tasks auto-created when hire/resignation is registered.
- **Admin Dashboard**: Shows All-Departments HR Overview (per-dept new hires, resignations, active headcount this month) + Pending HR Actions panel with inline task status management.
- **Manager Dashboard**: Shows Dept HR Stats this month (hires, resignations, active headcount, turnover rate) + Pending HR Actions panel for their department.
- **Gold Economy**: All users have `goldBalance` (default 100). Earn from quests + daily spin. Spend in shop. Shown prominently in sidebar.
- **XP + Level**: `level` and `xp` on users table. XP bar shown in sidebar character card.
- **Auth**: Email/password login with scrypt hashing, express-session, OTP email verification
- **RBAC**: Three roles — SUPER_ADMIN, MANAGER, EMPLOYEE
- **Hype Feed (`/feed`)**: Achievement feed with emoji reactions
- **AI Oracle (`/chat`)**: OpenAI-powered chat
- **Rankings (`/leaderboard`)**: Leaderboard with podium display

### Seeded Users
- `admin@company.com` / `admin123` — SUPER_ADMIN (avatar: 🧙, title: Quest Crusher)
- `manager@company.com` / `manager123` — MANAGER (HR department, avatar: 🦸, title: Policy Paladin)
- `john@company.com` / `employee123` — EMPLOYEE (HR department, avatar: 🦊, title: KPI Hunter)
- `alice@company.com` / `alice123` — EMPLOYEE (Engineering department, avatar: 🧑‍💻, title: OKR Wizard)

### API Routes (mounted at /api)
- `POST /auth/register`, `POST /auth/verify-otp`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/session`
- `GET/POST/PATCH/DELETE /users`, `PATCH /users/me/profile` (avatar, title, avatarStyle)
- `GET/POST/PATCH/DELETE /departments`
- `GET/POST/PATCH/DELETE /documents`, `POST /documents/:id/approve` (manager/admin only)
- `GET/POST/PATCH/DELETE /objectives`
- `GET/POST /feed`, `POST /feed/:id/react` (fire/party/rocket reactions)
- `POST/GET /openai/conversations`, `POST /openai/conversations/:id/messages` (SSE stream)
- `GET /shop/items` — list available shop items (all authenticated users)
- `POST /shop/purchase/:itemId` — buy item (deducts gold, records transaction)
- `POST /shop/items` — admin only: create a new shop item (name, description, emoji, cost, category)
- `DELETE /shop/items/:itemId` — admin only: mark item unavailable (soft delete)
- `GET /kpi-tasks` — list tasks (employee: own tasks; manager: all dept tasks; admin: all)
- `POST /kpi-tasks` — manager/admin: create task linked to a KPI, assigned to employee
- `PATCH /kpi-tasks/:id` — update task (employee: only progressPercentage; manager: all fields)
- `DELETE /kpi-tasks/:id` — manager/admin: delete task; KPI progress auto-recalculates

### Frontend Routes
- `/login`, `/register`, `/verify` — Auth pages
- `/` — Dashboard (role-specific KPI/OKR view, avatar widget, streak counter)
- `/feed` — Hype Board (achievement feed with emoji reactions)
- `/documents` — Quest Board: employees submit evidence with file attachments, managers review/approve/reject completions; file upload on create/edit
- `/objectives` — Objectives (all roles, employees see "My Objectives")
- `/departments` — Departments (admin only)
- `/users` — User management (admin/manager)
- `/chat` — AI Assistant chat (all roles)
- `/hr-dashboard` — Dept Analytics (admin/manager)
- `/hr-kpis` — KPI Framework (all roles)
- `/hr-weekly` — Weekly KPI Report (admin/manager)
- `/hr-ops` — HR Operations Scorecard (admin/manager); 4-tab view with auto-calculated weighted scores
- `/scorecard` — All-Departments KPI Scorecard (admin/manager); quarterly breakdown for every guild from War Room data, expandable rows per guild
- `/company-structure` — Company Structure org chart (SUPER_ADMIN only); visual department hierarchy, add/edit/delete employees and departments

### Database Schema (PostgreSQL + Drizzle)
- `departments` — id, name, description
- `users` — id, username, email, passwordHash, role, departmentId, isVerified, avatarEmoji, title, currentStreak, lastStreakUpdate, **level** (int, default 1), **xp** (int, default 0), **goldBalance** (int, default 100), **avatarStyle** (text, default 'shadow'), **lastSpinDate** (text), recognitionPoints, birthday, workStartDate
- `otp_codes` — id, userId, code, expiresAt
- `documents` — id, title, content, type (POLICY/PROCEDURE/GUIDE/KPI/OKR), status (DRAFT/APPROVED), departmentId, authorId, fileUrl, fileName
- `objectives` — id, title, type (KPI/OKR), targetValue, currentValue, departmentId, assignedUserId
- `feed_posts` — id, content, authorId, departmentId, isAutomatedAchievement, reactions (jsonb)
- `conversations` — id, userId, title
- `messages` — id, conversationId, role, content
- `activity_logs` — id, userId, action, entityId, entityTitle, metadata (jsonb), ipAddress, createdAt
- `shop_items` — id, name, description, cost, emoji, category, createdAt
- `transactions` — id, userId, shopItemId, cost, createdAt
- `kpi_tasks` — id, title, kpiId (FK→objectives), assignedUserId (FK→users), progressPercentage (int 0-100), createdAt
- `policy_completions` — id, document_id (FK→documents), user_id (FK→users), file_url, file_name, notes, status (PENDING/APPROVED/REJECTED), reviewed_by, reviewed_at, created_at; UNIQUE(document_id, user_id)

### Gamification Constants (in `lib/db/src/schema/users.ts`)
- `AVAILABLE_AVATARS`: 10 emoji options (🧙🦸🥷🧑‍🚀🧑‍💻🦊🐉🦄🤖🧜)
- `AVAILABLE_TITLES`: 10 RPG-style titles (Newbie → Quest Crusher)
- `AVAILABLE_SKINS`: 8 skin options — shadow, fire, ice, nature, gold, royal, storm, void

### CSS Classes (in `artifacts/portal/src/index.css`)
- **New Roblox classes**: `.roblox-card`, `.roblox-btn`, `.roblox-btn-blue`, `.roblox-btn-gold`, `.roblox-btn-red`, `.roblox-btn-green`, `.roblox-input`, `.skin-{shadow|fire|ice|nature|gold|royal|storm|void}`, `.boss-hp-bar`, `.quest-card`, `.shop-item`
- **Backward-compat aliases**: `.rpg-panel`, `.rpg-input`, `.rpg-button`, `.rpg-button-primary`, `.bar-container`, `.bar-fill`, `.health-bar`, `.xp-bar`, `.mana-bar`
- **Animations**: float, damage-pop, shake, boss-pulse, badge-pop, spin-wheel, glow-pulse

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references.

- **Always typecheck from the root** — run `pnpm run typecheck`
- **`emitDeclarationOnly`** — only emit `.d.ts` files during typecheck
- **Project references** — package dependencies listed in `references` array

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly`

## Key Technical Notes

- Auth uses `crypto.scryptSync` (NOT bcrypt) for password hashing
- Session cookies use `sameSite: "lax"`, `secure` based on NODE_ENV
- OTP is only returned in API response in development mode
- Managers cannot change user roles or department assignments (RBAC hardened)
- Manager objective create/update validates assignedUserId belongs to same department
- Document approval automatically posts to the Hype Board feed
- Activity logging: sign-in/out captured in auth.ts with IP; DOC_CREATE/UPDATE/DELETE/APPROVE captured in documents.ts; admin-only `GET /activity-logs` endpoint with joins to users table
- Peer recognition (Assembly-style): `recognitions` table, `POST /recognitions` (awards points, posts to feed), `GET /recognitions` (filterable by toUserId/fromUserId), `GET /recognitions/leaderboard`; CORE_VALUES: Innovation/Teamwork/Leadership/Customer Focus/Integrity/Excellence/Growth/Creativity
- Recognition points: `recognitionPoints` integer column on `users` table, auto-incremented on recognition
- Birthday & work start date: `birthday` (MM-DD), `workStartDate` (YYYY-MM-DD) text columns on users, editable via profile modal
- Leaderboard page at `/leaderboard`: podium for top 3, full rankings table
- HypeBoardPage upgraded: Feed + Recognitions tabs, "Give Recognition" modal with teammate selector, core values checkboxes, points slider
- EmployeeDashboard: recognition points stat card, "Recognition Received" section with recent recognitions
- AdminDashboard: "Upcoming Birthdays" widget (14-day lookahead), "Recognition Leaders" mini-leaderboard, link to full Leaderboard page
- `GET /users` now accessible to all authenticated users (employees see their department, admins see all)
- AI Assistant performs keyword-based document search per message and injects up to 5 relevant approved docs as context into the system prompt
- Dashboard shows document analytics: breakdown by type (Policy/Procedure/Guide/KPI/OKR) with bar charts, approved vs pending counts, and 5 most recent documents
- Document file upload uses Replit Object Storage: two-step presigned URL flow (POST `/api/storage/uploads/request-url`, then PUT to GCS), files stored in `PRIVATE_OBJECT_DIR`
- Storage route serves files at `GET /api/storage/objects/*` with auth check; public objects at `GET /api/storage/public-objects/*`
- OpenAI uses env vars `AI_INTEGRATIONS_OPENAI_BASE_URL` and `AI_INTEGRATIONS_OPENAI_API_KEY` (auto-set by Replit)
- Model: `gpt-5.2`
- custom-fetch includes `credentials: "include"` for session cookie support
- Frontend uses Nextwo corporate branding: dark navy, steel blue accents, Manrope/Outfit fonts
- After OpenAPI spec changes, run: `pnpm --filter @workspace/api-spec run codegen`

## Packages

### `artifacts/api-server` (`@workspace/api-server`)
Express 5 API server with auth, RBAC middleware, CRUD routes, feed, and OpenAI streaming chat.

### `artifacts/portal` (`@workspace/portal`)
React Vite frontend with Nextwo branding, gamified dashboard, Hype Board, and role-based navigation.

### `lib/db` (`@workspace/db`)
Database layer using Drizzle ORM with PostgreSQL. Push schema with: `pnpm --filter @workspace/db run push`

### `lib/api-spec` (`@workspace/api-spec`)
OpenAPI 3.1 spec and Orval codegen config. Run: `pnpm --filter @workspace/api-spec run codegen`

### `lib/api-zod` (`@workspace/api-zod`)
Generated Zod schemas from OpenAPI spec.

### `lib/api-client-react` (`@workspace/api-client-react`)
Generated React Query hooks and fetch client.
