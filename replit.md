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
- **HR Analytics (`/hr-dashboard`)**: Real-time HR dashboard showing new hires by month, resignations, active headcount, and automatic turnover rate calculation. Includes 6-month bar chart, new hires by client pie chart, hire/resignation detail lists. Register Hire and Register Resignation modals let managers log events.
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
- `GET /campaigns` — list campaigns (managers: all; employees: only ones with assigned bounties)
- `POST /campaigns` — manager/admin: create a new campaign boss
- `PATCH /campaigns/:id` — update campaign boss (title, emoji, dept, due date, status)
- `DELETE /campaigns/:id` — delete campaign and all its bounties
- `GET /campaigns/:id/bounties` — list bounties for a campaign (with assigned user info)
- `POST /campaigns/:id/bounties` — manager/admin: add bounty to a campaign
- `PATCH /bounties/:id` — update bounty (employee: progress only; manager: all fields); auto-logs to damage_log
- `DELETE /bounties/:id` — manager/admin: remove bounty; boss HP recalculates
- `GET /campaigns/:id/damage-log` — latest 100 damage log entries for a campaign
- `GET /campaigns/:id/report` — export last 7 days as a weekly report text file

### Frontend Routes
- `/login`, `/register`, `/verify` — Auth pages
- `/` — Dashboard (role-specific KPI/OKR view, avatar widget, streak counter)
- `/feed` — Hype Board (achievement feed with emoji reactions)
- `/campaign` — **Campaign Dashboard** (all roles): unified Boss Fights + Tasks + Damage Log
- `/documents` — Quest Board (all roles; employees submit drafts, managers approve)
- `/departments` — Departments (admin only)
- `/users` — User management (admin/manager)
- `/chat` — AI Assistant chat (all roles)
- `/hr-dashboard` — Dept Analytics (admin/manager)
- `/hr-ops` — HR Operations Scorecard (admin/manager); 4-tab view with auto-calculated weighted scores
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
- `campaign_bosses` — id, title, description, bossEmoji, departmentId, createdBy, status, currentValue (auto-computed), dueDate, createdAt, updatedAt
- `bounties` — id, bossId (FK→campaign_bosses CASCADE), title, description, type (TASK|QUEST), assignedUserId, progressPercentage, status, weight, dueDate, managerComment, createdAt, updatedAt
- `damage_log` — id, bountyId, bossId, userId, bountyTitle, progressBefore, progressAfter, damageDealt, note (auto-generated), loggedAt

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
