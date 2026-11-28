# Deployment

## Compose stack

`docker-compose.yml` starts four services:

| Service | Image / build | Ports | Notes |
| --- | --- | --- | --- |
| `mysql` | `mysql:8.4` | 3306 | named volume `mysql-data` |
| `vision` | `services/vision/Dockerfile` | internal 8000 | HMAC, health check |
| `api` | `apps/api/Dockerfile` | 3001 | runs migrations on startup |
| `web` | `apps/web/Dockerfile` | 3000 | Next.js standalone + BFF |

```bash
cp .env.example .env
# Replace every secret.
docker compose up -d --build
```

Containers run as non-root where the base image allows it. Health checks are
defined for every service and `depends_on` uses `service_healthy`.

## Environment

Copy `.env.example` and set at minimum:

- `MYSQL_*` database credentials and port
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (different, at least 32 characters)
- `BIOMETRIC_ENCRYPTION_KEY` (32 bytes, base64)
- `VISION_SHARED_SECRET`
- `SCHOOL_TIMEZONE` (IANA)
- `COOKIE_SECURE=true` behind HTTPS

The API validates configuration at boot with Zod and refuses to start with
invalid secrets in production (`CHANGE_ME` values are rejected).

Do not commit `.env`. Use a secret manager in production and mount or inject
values.

## Migrations and seed

- The API container runs `prisma migrate deploy` before starting.
- For a real multi-replica deployment, run migrations as a **separate job** so
  replicas never race on schema changes, then start the API.
- Seed roles/settings/audit chain with:

  ```bash
  docker compose exec api npx tsx apps/api/prisma/seed.ts
  ```

- Create administrator accounts explicitly after seeding; do not rely on demo
  data in production.

## HTTPS and cookies

- Terminate TLS at a reverse proxy (nginx, Traefik, cloud LB).
- Set `COOKIE_SECURE=true`.
- Serve the web app and API behind the same origin when possible. The browser
  only calls `/api/...` on the web origin; the API can be internal.
- If the API is exposed directly, keep the exact `CORS_ORIGINS` allow-list and
  never use a wildcard with credentials.

## Backups

- Back up MySQL with `mysqldump` or a volume snapshot tool.
- Include `audit_chain` and `audit_logs` in backups; they are required for
  audit verification.
- Test restore into a staging environment. Encrypted biometric templates cannot
  be decrypted without `BIOMETRIC_ENCRYPTION_KEY`; back up the key separately
  and securely (a lost key means templates are unrecoverable).

## Scaling

- The API is stateless except for the audit chain row lock; horizontal scaling
  works but serializes audit appends briefly. That is intentional.
- The vision service is stateless and can scale behind the internal network.
- MySQL is the single stateful component; use a managed database with backups
  and a read replica for reporting if needed (reports must still respect
  per-request access scope).
- The `sface` provider needs CPU/RAM for ONNX inference; size accordingly.
- Keep `VISION_PROVIDER=stub` only for local development and tests.

## Observability

- `GET /health` on API and vision.
- Structured NestJS logs include request ids (`X-Request-Id`).
- Audit logs are the authoritative record for attendance, biometric and settings
  changes; expose the audit UI only to `audit:read`.
- Track failed logins, lockouts, identification attempts and neutral outcomes.

## Production checklist

- [ ] Replace all secrets and remove demo seed data.
- [ ] Set the school timezone and policy thresholds.
- [ ] Replace the placeholder `biometric.approvalReference`
      (`PROJECT-OWNER-ENABLED`) with the school's real approval/DPIA reference and
      record consent. The gate ships enabled by project owner decision; disable it
      in settings if the school has not approved processing.
- [ ] Download and mount `sface` models if recognition is approved.
- [ ] Enable HTTPS, `COOKIE_SECURE`, and restrict `CORS_ORIGINS`.
- [ ] Run migrations as a separate job.
- [ ] Configure backups and a tested restore.
- [ ] Restrict Docker/MySQL ports to the private network.
- [ ] Review role assignments; grant least privilege.
