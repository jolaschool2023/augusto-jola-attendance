# Biometric processing

Facial recognition is **optional, consent-gated and never automatic**. This document
describes the technical controls; it does not define the school's legal policy.
The school must record its own approval, lawful basis, DPIA, consent, retention and
withdrawal decisions before real use. The technical gate ships enabled by project
owner decision, but that is not a substitute for those decisions.

## The gate

Two independent conditions must hold:

1. `biometric.enabled = true` in system settings.
2. `biometric.approvalReference` is non-empty.

The API refuses enrollment and identification when either condition fails, even if
templates exist. The shipped defaults leave the gate **enabled**: the project owner
chose to enable biometric processing in every environment, with the placeholder
approval reference `PROJECT-OWNER-ENABLED`. Replace that value with the school's
real approval/DPIA reference before deployment.

Settings also include `attendance.recognitionThreshold`,
`attendance.recognitionMargin` and `biometric.retentionDays`. These are pending
school approval; changing them is audited.

## Authorization

`biometric_authorizations` has one row per participant and records:

- `lawfulBasis`
- `consentEvidenceRef`
- `guardianConsentRequired` / `guardianConsentObtained`
- `validFrom` / `validUntil`
- `consentRecordedByUserId` / `consentRecordedAt`

A participant is eligible for identification only when all of the following hold:

- participant status is `ACTIVE`;
- authorization status is `GRANTED`;
- today is inside the validity window;
- if guardian consent is required, it has been obtained;
- the template status is `ACTIVE`.

Revoking authorization immediately suspends an active template.

## Templates

- The vision service receives a raw image and returns an embedding. It stores
  nothing.
- The API encrypts the embedding with AES-256-GCM (`ciphertext`, `iv`,
  `authTag`, `keyVersion`, `templateHash`).
- Raw images are never persisted.
- API responses expose only metadata: status, algorithm, version, quality,
  enrolledAt, lastUsedAt and deletion timestamps.
- Deletion is two-step: a request (which suspends recognition) followed by an
  explicit confirmation that permanently removes the encrypted template.

## Recognition flow

1. Staff open the camera station and choose a station plus ENTRY or EXIT.
2. The API checks the gate and loads eligible templates.
3. Templates are decrypted only in the API process and sent to the vision service
   as candidates.
4. The vision service returns a decision:
   - `MATCH` (score above threshold **and** margin above the runner-up),
   - `NO_MATCH`, `UNCERTAIN`, `NO_FACE`, `MULTIPLE_FACES`, `LOW_QUALITY`.
5. Only `MATCH` returns a candidate. The API returns a 120-second signed
   verification token bound to the operator, station and event type.
6. Staff must confirm via `/attendance/verify`. The token cannot be used at
   another station, by another operator, or for the other event type.
7. Confirmation runs the same eligibility, policy and duplicate checks as manual
   attendance, then writes the record with `method=CAMERA`.

Any neutral outcome writes nothing. No absence is ever created by recognition.

## Vision service protocol

Internal service, HMAC authenticated:

```
x-jola-timestamp: <unix seconds>
x-jola-signature: hex(HMAC_SHA256(secret, "<timestamp>.<raw body>"))
```

- Timestamp outside the configured window is rejected (replay guard).
- Providers:
  - `stub`: deterministic, development and tests only.
  - `sface`: OpenCV YuNet detection + SFace ONNX embedding/comparison.
- The service has no database and no image storage.

See [`../services/vision/README.md`](../services/vision/README.md).

## Security

- Templates are encrypted at rest with a 32-byte key supplied via
  `BIOMETRIC_ENCRYPTION_KEY`.
- The key never leaves the API server.
- `BIOMETRIC_KEY_VERSION` supports future key rotation.
- The maximum candidate count is capped to avoid unbounded work.
- Login, biometric authorization, enrollment, identification attempts, revocation
  and deletion are all audited.

## Operational notes

- The global gate can be turned off at any time without deleting templates;
  recognition stops immediately while manual attendance continues.
- Retention is not enforced automatically by the current implementation;
  `biometric.retentionDays` is recorded as a pending policy value. Deletion
  remains a manual, audited operation.
- Before production, the school must decide whether recognition is appropriate,
  document the lawful basis and DPIA, and put consent/withdrawal processes in
  place. See [`decisions.md`](decisions.md).
