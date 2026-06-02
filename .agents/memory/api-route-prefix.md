---
name: API route prefix convention
description: Routes in routes/*.ts must NOT include /api/ prefix — the router is mounted at /api in app.ts
---

All Express route handlers in `artifacts/api-server/src/routes/*.ts` must use paths **without** the `/api/` prefix.

- ✅ `router.get("/sales-ops/scorecard", ...)` → accessible as `/api/sales-ops/scorecard`
- ❌ `router.get("/api/sales-ops/scorecard", ...)` → accessible as `/api/api/sales-ops/scorecard` (double prefix, 404)

**Why:** `app.ts` mounts the entire router at `/api` via `app.use("/api", router)`. Any `/api/` in the route path itself creates a double prefix.

**How to apply:** When adding new routes, confirm the mount point in app.ts, then strip the /api/ prefix from the route path string.
