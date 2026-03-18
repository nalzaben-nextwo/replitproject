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
│   └── src/                # Utility scripts (seed.ts)
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
└── package.json
```

## Application: Nextwo Portal

Internal company portal branded as **Nextwo** (matching nextwo.com design).

### Design
- **Brand**: Nextwo logo (NT mark), "Nex" in blue + "two" in grey
- **Fonts**: Manrope (display/headings), Outfit (body text)
- **Colors**: Dark navy background (#0f1825), steel blue primary (#4EA8C8), grey secondary, teal accent
- **Style**: Modern corporate dark theme with subtle gradients, rounded cards, clean shadows
- **Gamification**: Progress bars with smooth animations and confetti on completion (KPI/OKR tracking)

### Features
- **Auth**: Email/password login with scrypt hashing, express-session, OTP email verification (dev: OTP returned in response)
- **RBAC**: Three roles — SUPER_ADMIN (global access), MANAGER (department-scoped), EMPLOYEE (own data only)
- **Dashboard**: Role-specific dashboards with KPI/OKR progress bars, stat cards, completion rates
- **Documents**: Department document management (policies & procedures)
- **AI Chat**: OpenAI-powered chat with SSE streaming via Replit AI Integrations
- **User Management**: Role-based user CRUD (admin/manager only)
- **Department Management**: Admin-only department CRUD

### Seeded Users
- `admin@company.com` / `admin123` — SUPER_ADMIN
- `manager@company.com` / `manager123` — MANAGER (HR department)
- `john@company.com` / `employee123` — EMPLOYEE (HR department)

### API Routes (mounted at /api)
- `POST /auth/register`, `POST /auth/verify-otp`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/session`
- `GET/PATCH/DELETE /users`, `GET/POST/PATCH/DELETE /departments`
- `GET/POST/PATCH/DELETE /documents`, `GET/POST/PATCH/DELETE /objectives`
- `POST/GET /openai/conversations`, `POST /openai/conversations/:id/messages` (SSE stream)

### Frontend Routes
- `/login`, `/register`, `/verify` — Auth pages
- `/` — Dashboard (role-specific KPI/OKR view)
- `/documents` — Documents (all roles)
- `/objectives` — Objectives (all roles, employees see "My Objectives")
- `/departments` — Departments (admin only)
- `/users` — User management (admin/manager)
- `/chat` — AI Assistant chat (all roles)

### Database Schema (PostgreSQL + Drizzle)
- `departments` — id, name, description
- `users` — id, username, email, passwordHash, role, departmentId, isVerified
- `otp_codes` — id, userId, code, expiresAt
- `documents` — id, title, content, type (POLICY/PROCEDURE/GUIDE), departmentId
- `objectives` — id, title, type (KPI/OKR), targetValue, currentValue, departmentId, assignedUserId
- `conversations` — id, userId, title
- `messages` — id, conversationId, role, content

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
- OpenAI uses env vars `AI_INTEGRATIONS_OPENAI_BASE_URL` and `AI_INTEGRATIONS_OPENAI_API_KEY` (auto-set by Replit)
- Model: `gpt-5.2`
- custom-fetch includes `credentials: "include"` for session cookie support
- Frontend uses Nextwo corporate branding: dark navy, steel blue accents, Manrope/Outfit fonts

## Packages

### `artifacts/api-server` (`@workspace/api-server`)
Express 5 API server with auth, RBAC middleware, CRUD routes, and OpenAI streaming chat.

### `artifacts/portal` (`@workspace/portal`)
React Vite frontend with Nextwo branding, gamified dashboard, and role-based navigation.

### `lib/db` (`@workspace/db`)
Database layer using Drizzle ORM with PostgreSQL.

### `lib/api-spec` (`@workspace/api-spec`)
OpenAPI 3.1 spec and Orval codegen config. Run: `pnpm --filter @workspace/api-spec run codegen`

### `lib/api-zod` (`@workspace/api-zod`)
Generated Zod schemas from OpenAPI spec.

### `lib/api-client-react` (`@workspace/api-client-react`)
Generated React Query hooks and fetch client.

### `scripts` (`@workspace/scripts`)
Utility scripts (seed.ts for database seeding).
