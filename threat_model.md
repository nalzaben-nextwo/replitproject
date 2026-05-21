# Threat Model

## Project Overview

Nextwo Portal is an internal HR and performance-management application built as a pnpm monorepo. The production system consists of an Express 5 API server in `artifacts/api-server`, a React + Vite frontend in `artifacts/portal`, PostgreSQL via Drizzle ORM in `lib/db`, object storage for uploaded files, and OpenAI-backed chat features. Users authenticate with email/password and server-side sessions, and authorization is split across `SUPER_ADMIN`, `MANAGER`, and `EMPLOYEE` roles with department-level isolation for many workflows.

Production assumptions for this repository:
- `NODE_ENV` is `production` in deployed environments.
- Traffic is protected by platform-managed TLS.
- `artifacts/mockup-sandbox` is dev-only and should be ignored unless production reachability is demonstrated.

## Assets

- **User accounts and sessions** — email addresses, password hashes, session identifiers, role assignments, and department membership. Compromise allows impersonation and privilege abuse.
- **HR and employee records** — user profiles, birthdays, employment status, KPI data, scorecards, activity logs, and recognition history. This is sensitive internal personnel data.
- **Department-scoped business data** — documents, objectives, KPI tasks, policy completions, shop transactions, and department analytics. Exposure across departments would violate the app’s core isolation model.
- **Uploaded files and document evidence** — object-storage-backed files referenced by documents and policy completion submissions. These may contain internal policies, procedures, or employee evidence artifacts.
- **AI conversation history and policy context** — stored conversations/messages and any policy text injected into prompts for chat responses.
- **Application secrets and service credentials** — database connection details, `SESSION_SECRET`, and Replit-managed OpenAI/Object Storage credentials.

## Trust Boundaries

- **Browser to API** — all portal requests cross from an untrusted client into `artifacts/api-server/src/routes`. The server must validate every request independently of frontend behavior.
- **API to PostgreSQL** — the API has broad access to user, document, KPI, and conversation tables. Broken authorization or injection at the route layer exposes the full dataset.
- **API to Object Storage** — the server issues upload URLs and serves stored objects. It must enforce which uploaded files are public versus private and who may read them.
- **API to OpenAI integration** — chat requests send stored conversation history and selected policy content to an external model provider. Prompt context must be limited to data the requesting user may access.
- **Public to Authenticated boundary** — health checks and static assets are public; business routes under `/api` are mostly authenticated. This boundary must be enforced server-side.
- **Authenticated to privileged roles boundary** — many routes differentiate `EMPLOYEE`, `MANAGER`, and `SUPER_ADMIN`, often with department scoping for managers.
- **Production to dev-only boundary** — `artifacts/mockup-sandbox`, codegen inputs, and build tooling are not production-reachable and should not drive production findings unless their outputs are actually served.

## Scan Anchors

- **Production entry points**: `artifacts/api-server/src/index.ts`, `artifacts/api-server/src/app.ts`, `artifacts/api-server/src/routes/**`, `artifacts/portal/src/main.tsx`
- **Highest-risk code areas**: `artifacts/api-server/src/routes/auth.ts`, `artifacts/api-server/src/middlewares/auth.ts`, `artifacts/api-server/src/routes/storage.ts`, `artifacts/api-server/src/routes/documents.ts`, `artifacts/api-server/src/routes/policies.ts`, `artifacts/api-server/src/routes/openai.ts`, `artifacts/api-server/src/routes/users.ts`, `artifacts/api-server/src/routes/hr.ts`, `artifacts/api-server/src/routes/hr-ops.ts`, `artifacts/api-server/src/routes/am-ops.ts`, `artifacts/api-server/src/routes/hrbp-ops.ts`, `artifacts/api-server/src/routes/objectives.ts`, `artifacts/api-server/src/routes/employee-kpis.ts`, `artifacts/api-server/src/routes/kpiTasks.ts`, `artifacts/api-server/src/routes/feed.ts`, `artifacts/api-server/src/routes/recognitions.ts`, `artifacts/api-server/src/routes/shop.ts`, `artifacts/api-server/src/routes/spin.ts`, `artifacts/api-server/src/lib/objectStorage.ts`, `artifacts/api-server/src/lib/objectAcl.ts`
- **Public surface**: `/healthz`, static frontend assets, any explicitly public storage objects route
- **Authenticated surface**: most `/api/*` business routes using `requireAuth`
- **Privileged surface**: manager/admin user management, document approval, department management, activity logs, HR ops, KPI/task mutation endpoints
- **Usually dev-only**: `artifacts/mockup-sandbox/**`, `lib/api-spec/**`, build configs, scripts

## Threat Categories

### Spoofing

Authentication relies on session cookies backed by `express-session` and a PostgreSQL session store. The application must require a valid session on every protected route, use a strong production `SESSION_SECRET`, and prevent attackers from forging or reusing sessions. Login and registration flows must not weaken identity assurance through inconsistent verification or session handling.

Account lifecycle state is part of this boundary. Users marked unverified, resigned, on hold, or otherwise deactivated should not retain active sessions or continue authenticating just because their database row still exists.

Because the app uses cookie-backed API authentication, origin controls also matter: permissive credentialed CORS or missing origin checks can turn a signed-in browser into a cross-origin API client when the deployment topology permits attacker-controlled same-site origins.

### Tampering

Clients can submit profile edits, documents, policy completion evidence, KPI/task updates, HR metrics, and chat messages. The API must validate request bodies, ignore client-supplied authority decisions, and ensure object-storage paths and cross-record references cannot be altered to affect data outside the caller’s intended scope.

### Repudiation

The portal performs sensitive actions such as logins, document approval, user administration, KPI changes, and HR operations. Activity logging should preserve who performed these actions and when, especially for privileged routes, so sensitive changes remain attributable.

### Information Disclosure

The main confidentiality risk is unauthorized access to department-scoped data: employee records, internal documents, completion evidence, HR analytics, AI conversations, and uploaded files. API responses, storage routes, and prompt-building logic must never expose data across department boundaries or to unauthenticated users. Error responses and logs must not leak secrets or internal infrastructure details.

Publication state matters as well as department scope. Internal policies and clauses that are still drafts or archived should not be retrievable by ordinary employees through either direct policy APIs or AI retrieval paths unless the product explicitly intends that visibility.

### Denial of Service

Public or broadly reachable endpoints such as login, registration, AI chat, file upload URL issuance, and large JSON request bodies can be abused for resource exhaustion. The system should bound request sizes, streaming workloads, external calls, and repeated authentication attempts so a single actor cannot degrade service for the organization.

Manager-reachable policy-processing paths deserve special scrutiny: multipart policy import expands uploaded office documents in-process, and policy clause synchronization can fan out into many external embedding requests. Future scans should keep `artifacts/api-server/src/routes/policies.ts` in scope for archive/parser-bomb resistance, bounded background work, and per-request cost controls.

### Elevation of Privilege

The app’s core security property is server-side enforcement of role and department boundaries. Managers must stay confined to their own department, employees must be limited to their own resources where applicable, and object-storage or record identifiers must not become insecure direct object references. Every privileged route must re-check ownership, role, and department membership on the server before reading or mutating data.

Explicit product exception: the War Room all-departments scorecard (`GET /war-room/scorecard`, surfaced by `/scorecard`) is intentionally available to both `MANAGER` and `SUPER_ADMIN` roles, as documented in `replit.md` and the portal UI. Future scans should not report that specific cross-department view as a vulnerability unless the intended role access changes.

Department-specialized operational dashboards such as HR Ops and AM Ops are part of this privileged surface and must not rely on frontend navigation rules for isolation. They should use stable department identifiers or explicit role grants for authorization decisions, not hardcoded numeric IDs or fuzzy department-name matching, because environment data and naming conventions can drift in production.

Manager-reachable account-management routes also need explicit target-role protections. Same-department scoping alone is not sufficient if it still allows a manager to disable peer managers or department-assigned super admins through lifecycle fields such as verification or employment status.

Department transfer flows are another authorization boundary. When a user changes departments, the system must revoke or re-scope prior department assignments and grants — not just storage access, but also ongoing objectives, KPI tasks, and similar records — or stale cross-department read/write access will persist after an otherwise legitimate transfer.
