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
│   ├── portal/             # React Vite frontend (RPG-themed company portal)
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

## Application: Nexus Portal

Internal company portal with dark fantasy RPG theme ("Nexus Portal").

### Features
- **Auth**: Email/password login with scrypt hashing, express-session, OTP email verification (dev: OTP returned in response)
- **RBAC**: Three roles — SUPER_ADMIN (global access), MANAGER (department-scoped), EMPLOYEE (own data only)
- **Gamified Dashboard**: RPG-styled KPI/OKR tracking with health/XP progress bars, confetti animations on completion, level badges
- **Documents**: Department document management (policies & procedures)
- **AI Chat (Oracle)**: OpenAI-powered chat with SSE streaming via Replit AI Integrations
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
- `/` — Dashboard (gamified KPI/OKR view)
- `/documents` — Guild Lore (all roles)
- `/objectives` — Quests (admin/manager)
- `/departments` — Departments (admin only)
- `/users` — User management (admin/manager)
- `/chat` — Oracle AI chat (all roles)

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
- OpenAI uses env vars `AI_INTEGRATIONS_OPENAI_BASE_URL` and `AI_INTEGRATIONS_OPENAI_API_KEY` (auto-set by Replit)
- Model: `gpt-5.2`
- custom-fetch includes `credentials: "include"` for session cookie support
- Frontend uses RPG theming: neon cyan glows, runic backgrounds, fantasy fonts

## Packages

### `artifacts/api-server` (`@workspace/api-server`)
Express 5 API server with auth, RBAC middleware, CRUD routes, and OpenAI streaming chat.

### `artifacts/portal` (`@workspace/portal`)
React Vite frontend with dark fantasy RPG theme, gamified dashboard, and role-based navigation.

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
