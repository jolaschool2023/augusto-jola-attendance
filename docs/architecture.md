# Architecture

## Overview

The platform is a small monorepo with three runtime services:

```
Browser
  │  HTTPS / same origin
  ▼
Next.js web app (BFF)
  │  server-side fetch with httpOnly access/refresh cookies
  ▼
NestJS API  ──►  MySQL 8.4 (Prisma)
  │
  └─► Python vision service (internal, HMAC)
```

The browser never talks directly to the API in production. The Next.js server acts as a
**backend-for-frontend** and holds the short-lived access token and the longer-lived
refresh token in `httpOnly` cookies. A non-`httpOnly` `jola_session` cookie carries only
the minimal UI profile (name, roles, permissions) used for navigation and rendering.

### Why a BFF

- Keeps refresh tokens out of JavaScript and `localStorage`.
- Allows the API to be unreachable from the public internet.
- Provides refresh-on-401 without a redirect loop.
- Lets the web app proxy file downloads and preserve content-disposition headers.

---

## Web application

- **Framework:** Next.js 15 App Router, React 19, TypeScript.
- **Auth pages:** `/login` (client form posting to `/api/auth/login`).
- **BFF routes:**
  - `POST /api/auth/login` — forwards credentials, stores cookies, returns profile.
  - `POST /api/auth/logout` — revokes the refresh token and clears cookies.
  - `GET /api/auth/me` — returns the current profile, refreshing when necessary.
  - `ALL /api/proxy/[...path]` — forwards method/body/query, attaches the bearer token,
    retries once after a refresh on HTTP 401, and streams the response back.
- **Middleware:** protects non-`/api`, non-`/login` routes using the session cookie.
- **Pages:** dashboard, attendance, camera station, participants, classes, reports,
  biometric register, audit log, settings (settings/policies/stations), users, parent
  portal.
- **Data access:** `lib/client.ts` (`apiFetch`, `downloadFromProxy`) and `lib/hooks.ts`
  (`useApi`, `queryString`). Permission checks hide UI but the API always enforces them.

### Cookie design

| Cookie | httpOnly | Purpose |
| --- | --- | --- |
| `jola_access` | yes | Short-lived bearer token for API calls |
| `jola_refresh` | yes | 7-day refresh token |
| `jola_session` | no | Minimal profile JSON for UI rendering |

`COOKIE_SECURE=true` in production. Same-site `lax`.

---

## API

- **Framework:** NestJS 11 with global guards, pipes, filters and throttling.
- **Prefix:** `/api/v1` (health is `/health`).
- **Validation:** `class-validator` DTOs, whitelist + forbidNonWhitelisted.
- **Auth:** JWT access/refresh; Argon2id password hashing; login throttling and lockout.
- **RBAC:** roles → permissions. `JwtAuthGuard` authenticates, `PermissionsGuard`
  enforces `@RequirePermissions(...)`. Admin endpoints such as users require
  `users:manage`.
- **Access scoping:** `AccessControlService` narrows attendance/participant queries:
  - privileged roles see all;
  - teachers see their own record and their assigned classes' students;
  - parents see only guardian-linked children;
  - all non-privileged attendance reads are restricted to `CONFIRMED` records.
- **Audit:** every sensitive action is appended to a hash-chained log inside the same
  transaction as the change where possible.
- **Swagger:** `/docs` when `SWAGGER_ENABLED=true`.

### Modules

| Module | Responsibility |
| --- | --- |
| `auth` | login, refresh, logout, password reset/change, me |
| `users` | accounts, roles, admin password reset |
| `participants` | students/teachers, class links, guardian links |
| `classes` | class CRUD, teacher assignments, student/teacher rosters |
| `attendance-policies` | entry/exit rules, late/early thresholds, effective dates |
| `attendance-stations` | physical camera locations and status |
| `attendance` | manual registration, identify, verify, corrections |
| `biometric` | authorization, enrollment, template metadata, deletion |
| `reports` | JSON/CSV/PDF attendance and roster reports |
| `audit-logs` | read-only audit history |
| `settings` | key/value settings, including the biometric gate |
| `health` | liveness |

---

## Attendance flow

### Manual

`POST /attendance/manual`

1. Validate participant is active.
2. Reject `status=ABSENT`.
3. Optionally validate the station is active.
4. Resolve the policy for participant type + school date.
5. Require a reason when the policy demands it or a status override is used.
6. Classify status (or apply the explicit status).
7. Acquire the dedupe lock/key, insert, and handle duplicate conflicts.
8. Audit and return `{ record, duplicate }`.

### Camera

`POST /attendance/identify`

1. Require an active station.
2. Check the global biometric gate (enabled + approval reference).
3. Resolve consent-eligible templates (active authorization, active participant,
   active template).
4. Ask the vision service to detect/embed/compare.
5. If a candidate passes threshold **and** margin, return a candidate plus a
   120-second verification token. Nothing is written.
6. Otherwise return a neutral outcome. Nothing is written.

`POST /attendance/verify`

1. Verify the token belongs to this operator and station.
2. Re-check eligibility and policy.
3. Record the event with the same duplicate/policy rules as manual attendance.
4. The verification token binds the entry/exit action, so an entry token cannot be
   replayed as an exit.

### Corrections

`PATCH /attendance/:id/correction` requires a reason. It stores before/after JSON in
`AttendanceCorrection`. Status and note can change; `void: true` clears the dedupe key
and marks the record voided.

---

## Vision service

- Stateless FastAPI app with `/health`, `/v1/enroll`, `/v1/identify`.
- Requests are HMAC-SHA256 signed (`x-jola-timestamp`, `x-jola-signature`) and replay
  protected with a timestamp window.
- Providers: `stub` (deterministic, development/tests) and `sface` (OpenCV YuNet face
  detection + SFace ONNX embedding/comparison).
- The service never stores images or templates. It returns an embedding or a decision.
- The API encrypts templates and remains the only writer of attendance records.

See [`../services/vision/README.md`](../services/vision/README.md) for the protocol.

---

## Cross-cutting concerns

- **Time:** timestamps are stored in UTC; school dates are derived in
  `school.timezone`. Clients cannot supply timestamps.
- **Throttling:** global limiter plus stricter login/refresh limits.
- **Headers:** Helmet, CORS allow-list, `X-Request-Id`, `X-Content-Type-Options`.
- **Errors:** global exception filter returns consistent JSON and avoids leaking
  internals.
- **Large payloads:** JSON body limit is 15 MB to accommodate the 12 MB maximum
  base64 capture accepted by the DTO.
