# JOLA vision service

Stateless face-template extraction and comparison service used by the JOLA
attendance API. It never stores images or templates; the NestJS API encrypts and
persists templates and remains the only writer of attendance records.

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | public | Liveness and provider information |
| POST | `/v1/enroll` | HMAC | Extract a face template from a capture |
| POST | `/v1/identify` | HMAC | Compare a capture against supplied templates |

Requests are signed exactly like the NestJS `VisionClient`:

```
x-jola-timestamp: <unix seconds>
x-jola-signature: HMAC-SHA256(secret, "<timestamp>.<raw json body>") as hex
```

Timestamps outside the configured window and replayed signatures are rejected.

## Providers

- `stub` — deterministic development provider. Never use in production.
- `sface` — OpenCV YuNet detector + SFace recogniser (default production choice).

Download the models once:

```bash
python scripts/download_models.py
```

or mount them read-only at `/models` in the container.

## Local development

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
pytest
VISION_SHARED_SECRET="$(python -c 'import secrets;print(secrets.token_urlsafe(48))')" \
  VISION_PROVIDER=stub uvicorn app.main:app --reload
```

## Safety properties

- Raw images are decoded in memory and discarded after the request.
- No database, no image storage, no attendance decisions.
- Multiple faces, low quality, no face and ambiguous matches return a non-match
  outcome; they never select a candidate for automatic attendance.
- The service only returns an embedding or a decision; the NestJS API enforces
  consent, authorization, policy, duplicate and confirmation rules.
