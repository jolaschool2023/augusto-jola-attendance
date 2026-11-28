# Pending decisions

This project deliberately does **not** decide school policy. The items below must
be answered by the school's leadership, data-protection officer and, where
required, legal counsel before biometric processing is enabled.

## 1. Biometric approval and lawful basis

- [ ] Institutional approval reference recorded in
      `biometric.approvalReference`.
- [ ] Lawful basis identified and documented per participant group.
- [ ] DPIA completed, including purpose, necessity, data minimisation and
      retention.
- [ ] Whether recognition is used at all, or only manual attendance.

**Current state (changed at the project owner's explicit request):**
`biometric.enabled=true` with the placeholder approval reference
`PROJECT-OWNER-ENABLED` in all environments. The technical gate is open, so the
checkboxes above are **not** evidence of school approval. The school must still
complete them and replace the placeholder before real deployment. Per-participant
authorization and consent are still enforced, recognition never auto-confirms, and
manual attendance remains available.

## 2. Consent and guardians

- [ ] Consent form wording and evidence reference process.
- [ ] Whether guardian consent is required for all students or specific ages.
- [ ] How consent is recorded, refreshed and audited.
- [ ] Withdrawal procedure and who can execute it.

**Current state:** the authorization model records `guardianConsentRequired` and
`guardianConsentObtained`; the API blocks authorization when required consent is
missing.

## 3. Retention and deletion

- [ ] Retention period (`biometric.retentionDays`, currently a pending value).
- [ ] Who reviews retention and deletes expired templates.
- [ ] Procedure for deletion requests and proof of deletion.

**Current state:** deletion is manual, two-step and audited. Automatic retention
enforcement is not implemented.

## 4. Recognition thresholds

- [ ] Approved `attendance.recognitionThreshold` and `attendance.recognitionMargin`
      for the school's environment.
- [ ] Camera placement, lighting and capture quality standards.

**Current state:** defaults `0.45` / `0.05` are placeholders pending approval.
Neutral results never record attendance.

## 5. Attendance policy

- [ ] Whether entry and exit are required for students and teachers.
- [ ] Late and early-exit thresholds.
- [ ] Whether multiple entries are allowed.
- [ ] Whether a reason is mandatory for manual registration.
- [ ] How absence is derived and communicated.

**Current state:** seed creates default policies, but the school must review and
approve them.

## 6. Roles and access

- [ ] Which staff members receive which roles.
- [ ] Who may confirm camera identifications (`attendance:verify`).
- [ ] Who may correct/void records and manage biometric authorizations.
- [ ] Parent/guardian linking process.

## 7. Operational

- [ ] School timezone (`SCHOOL_TIMEZONE` and the `school.timezone` setting).
- [ ] Report recipients and export controls.
- [ ] Backup, restore and key-management procedures.
- [ ] Incident response and audit review cadence.

## 8. Known implementation gaps

These are intentional or documented, not hidden:

- Timestamp correction is not exposed in the UI/API today; corrections cover
  status, note and void. Decide whether occurred-at corrections are required and
  how they should be audited.
- Automatic retention enforcement is not implemented.
- `attendance.autoConfirmCamera` exists as a reserved setting and is intentionally
  not implemented; human confirmation is mandatory.
- No SMS/email notifications are included; `canReceiveNotifications` is stored
  but no provider is configured.
