# Database

MySQL 8.4 with Prisma 6. Schema: `apps/api/prisma/schema.prisma`.
Migrations: `apps/api/prisma/migrations/` (`0001_init`).
Seed: `apps/api/prisma/seed.ts`.

## Core tables

| Table | Purpose |
| --- | --- |
| `users` | Login accounts, lockout counters, optional teacher link |
| `roles`, `permissions`, `role_permissions`, `user_roles` | RBAC |
| `refresh_tokens`, `password_reset_tokens` | Hashed token storage with revocation |
| `participants` | Students and teachers |
| `student_profiles`, `teacher_profiles` | Type-specific data |
| `classes`, `teacher_assignments` | Class rosters and teacher scope |
| `guardian_links` | Parent → student access |
| `attendance_stations` | Physical camera locations |
| `attendance_policies` | Entry/exit rules and thresholds |
| `attendance_records` | The only place attendance is written |
| `attendance_corrections` | Immutable before/after correction history |
| `biometric_authorizations` | Consent, lawful basis, validity window |
| `biometric_templates` | Encrypted templates only (never raw images) |
| `audit_logs`, `audit_chain` | Append-only hash-chained audit |
| `system_settings` | Key/value configuration |

## Attendance writes

- `attendance_records.dedupeKey` is a nullable unique column. It is generated as
  `participantId:schoolDate:eventType` for policies that do not allow multiple
  entries. Voiding clears it so the same person can be re-registered.
- Multi-entry policies leave `dedupeKey` null and rely on row locks + sequence
  checks (for example, exit without a matching entry).
- Timestamps come from the server (`occurredAt`, `createdAt`). School dates are
  derived in `school.timezone`.
- Indexes: `(participantId, schoolDate, eventType)`, `(schoolDate, eventType)`,
  `(stationId, occurredAt)`, `(confirmationStatus, schoolDate)`.

## Corrections

`attendance_corrections` stores `reason`, `before` JSON and `after` JSON. The
original record is never rewritten for status/note changes; only the correction
row is added. Voiding sets `voidedAt`, clears `dedupeKey`, and records the reason.

## Duplicate protection

1. Compute the dedupe key for single-entry policies.
2. Use a unique index so a concurrent insert fails safely.
3. Translate a unique violation (`P2002`) into `{ record, duplicate: true }`
   rather than an error, so a retry is idempotent.
4. Voided records release the key.

## Biometric isolation

- `biometric_templates` contains only AES-256-GCM `ciphertext`, `iv`, `authTag`,
  `keyVersion`, `qualityScore`, `templateHash` and lifecycle fields.
- `ciphertext` is `@db.LongText` because embeddings can be large.
- Raw images never enter the database.
- `biometric_authorizations.participantId` is unique: one authorization per
  participant.

## Audit chain

`audit_logs` rows are linked by `prevHash`/`hash`. A single `audit_chain` row
(id = 1) stores `lastHash`. Appending:

1. Locks the chain row (`SELECT ... FOR UPDATE`).
2. Builds a canonical JSON payload (keys sorted) including the event id, actor,
   action, entity, reason, metadata and previous hash.
3. Computes `hash = sha256(prevHash + canonical payload)`.
4. Inserts the audit row and updates the chain row in the same transaction.

This makes silent edits detectable. Deleting an audit row breaks the chain and is
therefore observable during verification.

## Seed

`npm run db:seed` creates:

- All permission codes.
- Six roles: `SYSTEM_ADMIN`, `ATTENDANCE_ADMIN`, `ATTENDANCE_STAFF`, `TEACHER`,
  `PARENT`, `BIOMETRIC_ADMIN`.
- System settings with `biometric.enabled=true` and the placeholder approval
  reference `PROJECT-OWNER-ENABLED` (replace with the school's real reference).
  Re-running the seed refreshes only these two gate settings; other setting values
  edited by administrators are preserved.
- The audit chain singleton.
- Optional admin/demo data when `SEED_DEMO_DATA=true`.

The seed is idempotent and safe to re-run.

## Migrations

Use `prisma migrate deploy` in production (applied by the API container in
Compose) and `prisma migrate dev` for local development. Never edit applied
migrations; create a new one.
