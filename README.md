# JOLA SCHOOL Attendance Platform

A production-oriented attendance management platform for a school, with a **permanent
manual attendance fallback** and **optional, consent-gated facial recognition**.

The guiding rule is simple: the camera can *suggest* an identity, but a human must
confirm it; when anything is uncertain, no attendance is recorded and manual
registration remains available.

---

## Safety guarantees

- **Manual attendance always works.** Camera, vision service and biometric settings
  can all fail without removing the ability to record entry/exit.
- **Recognition never auto-confirms.** A successful match returns a short-lived,
  signed confirmation token. Authorized staff must call `/attendance/verify`.
- **Uncertain results create nothing.** `NO_MATCH`, `UNCERTAIN`, `NO_FACE`,
  `MULTIPLE_FACES` and `LOW_QUALITY` are neutral outcomes; no record, no absence.
- **Absence is derived, never recorded.** The API rejects `status=ABSENT` on manual
  registration. Absence is computed from policy and attendance data.
- **Server timestamps only.** Clients cannot submit a time.
- **Duplicate prevention.** A nullable unique `dedupeKey` plus row locks and
  sequence checks prevent double entry for the same participant/date/event type.
- **Corrections preserve originals.** Every correction is stored as before/after
  values with reason and actor; voiding is audited.
- **Biometric templates never reach the browser.** Only metadata is exposed; raw
  images are discarded by the vision service; templates are AES-256-GCM encrypted.
- **Biometric processing is enabled by default** by project owner decision
  (`biometric.enabled=true` and a placeholder `biometric.approvalReference`).
  The school must replace that reference with its real approval/DPIA reference
  and record consent per participant before real use. Manual attendance remains
  available, and identification still requires a valid, consented authorization
  and a human confirmation.
- **Everything sensitive is audited** in an append-only hash-chained log.
- **Parents and teachers are scoped** by the server on every request.

---

## Repository layout

```
apps/
  api/          NestJS 11 REST API, Prisma, MySQL, RBAC, Swagger
  web/          Next.js 15 App Router web app + same-origin BFF proxy
services/
  vision/       Python FastAPI face embedding service (OpenCV YuNet + SFace ONNX)
docs/           Architecture, database, biometric, deployment, decisions
```

| Layer | Technology |
| --- | --- |
| Web | Next.js 15 App Router, React 19, TypeScript, Tailwind, Lucide, RHF/Zod available |
| API | NestJS 11, class-validator, JWT, Argon2id, RBAC |
| Database | MySQL 8.4 + Prisma 6 migrations and seed |
| Vision | Python 3.12, FastAPI, OpenCV, ONNX Runtime (YuNet + SFace) |
| Infra | Docker Compose, health checks, non-root containers |

---

## Prerequisites

- Node.js >= 20.11 and npm (workspaces)
- Docker and Docker Compose (recommended)
- Python 3.12 if running the vision service outside Docker

---

## Quick start with Docker

```bash
cp .env.example .env
# Edit .env: replace every CHANGE_ME secret.
docker compose up -d --build
```

The API container applies migrations on startup. Seed the baseline roles/settings
and optional demo accounts with:

```bash
docker compose exec api npx tsx apps/api/prisma/seed.ts
```

| Service | URL |
| --- | --- |
| Web | http://localhost:3000 |
| API health | http://localhost:3001/health |
| Swagger (when `SWAGGER_ENABLED=true`) | http://localhost:3001/docs |
| Vision health | http://localhost:8000/health |

The default vision provider in Compose is `stub`, so the stack runs without model
files. In production set `VISION_PROVIDER=sface` and download the ONNX models as
described in [`services/vision/README.md`](services/vision/README.md).

---

## Local development (without Docker)

```bash
npm ci
cp apps/api/.env.example apps/api/.env   # fill in secrets + DATABASE_URL
cp apps/web/.env.example apps/web/.env   # API_INTERNAL_URL includes /api/v1

npm run db:generate
npm run db:migrate
npm run db:seed

npm run dev:api     # http://localhost:3001
npm run dev:web     # http://localhost:3000
```

> **Nota:** no ejecutes `npm run build` mientras `next dev` esté activo: ambos
> usan `.next` y pueden corromper la caché (`__webpack_modules__[moduleId] is not a
> function`). Si ocurre, detén la web, elimina `apps/web/.next` y vuelve a
> iniciar `npm run dev:web`.

Vision service:

```bash
cd services/vision
python -m venv .venv && . .venv/Scripts/activate   # Windows
pip install -r requirements-dev.txt
python -m pytest
VISION_PROVIDER=stub VISION_SHARED_SECRET=... uvicorn app.main:app --reload
```

---

## Acceso desde dispositivos de la misma WiFi

La web, la API y el servicio de visión escuchan en `0.0.0.0`, por lo que cualquier
dispositivo conectado a la misma red puede abrir la aplicación:

```
https://192.168.88.36:3000        <- web (URL para celulares/tablets)
http://192.168.88.36:3001/health  <- API
http://192.168.88.36:8000/health  <- visión (SFace)
```

La web usa HTTPS con un certificado autofirmado creado con `mkcert` para
`localhost`, `127.0.0.1`, `::1` y `192.168.88.36`. El primer acceso desde cada
dispositivo mostrará una advertencia de certificado:acepta el riesgo para poder
entrar. Ese mismo HTTPS es necesario para que la cámara funcione fuera de `localhost`.

`192.168.88.36` es la IP WiFi de la máquina que ejecuta la app. Para obtenerla:

```powershell
Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.InterfaceAlias -eq 'Wi-Fi' } |
  Select-Object IPAddress
```

Si la IP cambia (DHCP), actualízala en `apps/api/.env` (`CORS_ORIGINS`,
`PUBLIC_WEB_URL`) y reinicia la API. En `apps/web/next.config.mjs` se puede
sobrescribir la lista de hostnames permitidos con `WEB_ALLOWED_DEV_ORIGINS`.

- MySQL **no** debe exponerse a la LAN: la app solo la usa por `localhost:3306`.
- Si un dispositivo no conecta, verifica que esté en la misma WiFi y que el
  firewall de Windows permita el tráfico entrante para `node.exe` y `python.exe`
  (los perfiles Público/Privado deben estar activos para esos programas).
- **Certificado:** si la IP WiFi cambia, vuelve a generar el certificado con
  `mkcert -key-file apps/web/certificates/lan-key.pem -cert-file apps/web/certificates/lan-cert.pem localhost 127.0.0.1 ::1 <NUEVA-IP>`
  y reinicia la web. Si prefieres HTTP sin cámara, usa `npm run dev:http -w @jola/web`.
- La API ya acepta el origen `https://192.168.88.36:3000` en `CORS_ORIGINS`.
  Para producción usa un certificado válido detrás de un proxy inverso.

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run build` | Build API and web |
| `npm test` | API Jest tests |
| `npm run lint` | ESLint for API and web |
| `npm run format` | Prettier for API and web |
| `npm run db:generate` | Generate Prisma client |
| `npm run db:migrate` | Apply migrations |
| `npm run db:seed` | Seed roles, settings, audit chain and optional demo data |

Python vision tests:

```bash
cd services/vision && python -m pytest -q
```

---

## Documentation

- [Architecture](docs/architecture.md) — components, request flows, RBAC, modules.
- [Database](docs/database.md) — schema, indexes, duplicate keys, audit chain.
- [Biometric processing](docs/biometrics.md) — consent gate, encryption, vision protocol.
- [Deployment](docs/deployment.md) — Compose, secrets, migrations, backups, scaling.
- [Pending decisions](docs/decisions.md) — decisions the school must still make.

---

## Important

Biometric processing is a school policy and legal decision, not a technical default.
This repository does **not** invent that policy. Before enabling recognition the
school must record: institutional approval, lawful basis, DPIA, consent process,
retention period and withdrawal procedure. See
[`docs/biometrics.md`](docs/biometrics.md) and
[`docs/decisions.md`](docs/decisions.md).
