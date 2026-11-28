'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CameraOff, Plus, ScanLine, Trash2, UserX } from 'lucide-react';
import { useSession } from '@/components/session-context';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorMessage,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  TableWrap,
  Td,
  Textarea,
  Th,
  statusTone,
} from '@/components/ui';
import { apiFetch, jsonBody } from '@/lib/client';
import { queryString, useApi } from '@/lib/hooks';
import { fileToBase64, formatDate, formatDateTime, fullName, todayIso } from '@/lib/utils';
import type { BiometricAuthorization, Paginated, Participant } from '@/lib/types';

const AUTHORIZATION_STATUSES = ['PENDING', 'GRANTED', 'WITHDRAWN', 'EXPIRED', 'REVOKED'] as const;

export default function BiometricPage() {
  const user = useSession();
  const canManage = user.permissions.includes('biometric:manage');
  const canEnroll = user.permissions.includes('biometric:enroll');
  const canDelete = user.permissions.includes('biometric:delete');

  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const path = useMemo(
    () =>
      `/biometric/authorizations${queryString({
        status: status || undefined,
        search: search || undefined,
        page,
        pageSize: 25,
      })}`,
    [status, search, page],
  );

  const authorizations = useApi<Paginated<BiometricAuthorization>>(path);

  const [grantOpen, setGrantOpen] = useState(false);
  const [revoking, setRevoking] = useState<BiometricAuthorization | null>(null);
  const [enrollTarget, setEnrollTarget] = useState<BiometricAuthorization | null | undefined>(
    undefined,
  );
  const [deleting, setDeleting] = useState<BiometricAuthorization | null>(null);

  return (
    <div>
      <PageHeader
        title="Biometric register"
        description="Authorization, consent evidence, template lifecycle and deletion. Templates are encrypted and never exposed to the browser."
        actions={
          <>
            {canManage ? (
              <Button onClick={() => setGrantOpen(true)}>
                <Plus className="h-4 w-4" />
                Grant authorization
              </Button>
            ) : null}
            {canEnroll ? (
              <Button variant="secondary" onClick={() => setEnrollTarget(null)}>
                <ScanLine className="h-4 w-4" />
                Enroll participant
              </Button>
            ) : null}
          </>
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Status" htmlFor="b-status">
            <Select id="b-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {AUTHORIZATION_STATUSES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field label="Search" htmlFor="b-search">
            <Input
              id="b-search"
              placeholder="Participant name or ID"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            />
          </Field>
        </div>
      </Card>

      {authorizations.loading ? <Spinner /> : null}
      <ErrorMessage error={authorizations.error} />

      {authorizations.data && authorizations.data.items.length === 0 ? (
        <EmptyState
          title="No biometric authorizations recorded"
          description="Authorization is only possible after the school's legal basis and consent requirements are documented."
        />
      ) : null}

      {authorizations.data && authorizations.data.items.length > 0 ? (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Participant</Th>
                <Th>Authorization</Th>
                <Th>Lawful basis</Th>
                <Th>Guardian consent</Th>
                <Th>Template</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {authorizations.data.items.map((entry) => (
                <tr key={entry.id}>
                  <Td>
                    <p className="font-medium text-slate-900">{fullName(entry.participant)}</p>
                    <p className="text-xs text-slate-500">{entry.participant.schoolId}</p>
                  </Td>
                  <Td>
                    <Badge tone={statusTone(entry.status)}>{entry.status}</Badge>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatDate(entry.validFrom)} → {entry.validUntil ? formatDate(entry.validUntil) : 'open'}
                    </p>
                  </Td>
                  <Td>
                    <p className="max-w-xs text-xs text-slate-600">{entry.lawfulBasis}</p>
                    <p className="mt-1 text-xs text-slate-500">Evidence: {entry.consentEvidenceRef}</p>
                  </Td>
                  <Td>
                    {entry.guardianConsentRequired ? (
                      <Badge tone={entry.guardianConsentObtained ? 'green' : 'amber'}>
                        {entry.guardianConsentObtained ? 'OBTAINED' : 'MISSING'}
                      </Badge>
                    ) : (
                      <span className="text-xs text-slate-500">Not required</span>
                    )}
                  </Td>
                  <Td>
                    {entry.biometricTemplate ? (
                      <>
                        <Badge tone={statusTone(entry.biometricTemplate.status)}>
                          {entry.biometricTemplate.status}
                        </Badge>
                        <p className="mt-1 text-xs text-slate-500">
                          {entry.biometricTemplate.algorithm} v{entry.biometricTemplate.algorithmVersion}
                        </p>
                        <p className="text-xs text-slate-500">
                          Quality {entry.biometricTemplate.qualityScore ?? '—'} · Enrolled{' '}
                          {formatDate(entry.biometricTemplate.enrolledAt)}
                        </p>
                        <p className="text-xs text-slate-500">
                          Last used {formatDateTime(entry.biometricTemplate.lastUsedAt)}
                        </p>
                        {entry.biometricTemplate.deletionRequestedAt ? (
                          <p className="text-xs text-amber-700">
                            Deletion requested {formatDateTime(entry.biometricTemplate.deletionRequestedAt)}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-xs text-slate-500">No template</span>
                    )}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap justify-end gap-2">
                      {canEnroll && !entry.biometricTemplate && entry.status === 'GRANTED' ? (
                        <Button variant="secondary" onClick={() => setEnrollTarget(entry)}>
                          Enroll
                        </Button>
                      ) : null}
                      {canManage && ['PENDING', 'GRANTED'].includes(entry.status) ? (
                        <Button variant="ghost" onClick={() => setRevoking(entry)}>
                          <UserX className="h-4 w-4" />
                          Revoke
                        </Button>
                      ) : null}
                      {canDelete && entry.biometricTemplate && entry.biometricTemplate.status !== 'DELETED' ? (
                        <Button variant="ghost" onClick={() => setDeleting(entry)}>
                          <Trash2 className="h-4 w-4" />
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={authorizations.data.page}
            pageSize={authorizations.data.pageSize}
            total={authorizations.data.total}
            onPage={setPage}
          />
        </>
      ) : null}

      <GrantModal
        open={grantOpen}
        onClose={() => setGrantOpen(false)}
        onSaved={() => {
          setGrantOpen(false);
          authorizations.refresh();
        }}
      />

      <EnrollModal
        authorization={enrollTarget === undefined ? null : enrollTarget}
        open={enrollTarget !== undefined}
        onClose={() => setEnrollTarget(undefined)}
        onSaved={() => {
          setEnrollTarget(undefined);
          authorizations.refresh();
        }}
      />

      <RevokeModal
        authorization={revoking}
        onClose={() => setRevoking(null)}
        onSaved={() => {
          setRevoking(null);
          authorizations.refresh();
        }}
      />

      <DeleteModal
        authorization={deleting}
        onClose={() => setDeleting(null)}
        onSaved={() => {
          setDeleting(null);
          authorizations.refresh();
        }}
      />
    </div>
  );
}

function GrantModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const participants = useApi<Paginated<Participant>>(
    open ? `/participants?status=ACTIVE&pageSize=100` : null,
  );
  const [participantId, setParticipantId] = useState('');
  const [lawfulBasis, setLawfulBasis] = useState('');
  const [consentEvidenceRef, setConsentEvidenceRef] = useState('');
  const [guardianConsentRequired, setGuardianConsentRequired] = useState(false);
  const [guardianConsentObtained, setGuardianConsentObtained] = useState(false);
  const [validFrom, setValidFrom] = useState(todayIso());
  const [validUntil, setValidUntil] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState(false);

  if (open && !initialized) {
    setInitialized(true);
    setParticipantId('');
    setLawfulBasis('');
    setConsentEvidenceRef('');
    setGuardianConsentRequired(false);
    setGuardianConsentObtained(false);
    setValidFrom(todayIso());
    setValidUntil('');
    setError(null);
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/biometric/authorizations', {
        method: 'POST',
        body: jsonBody({
          participantId,
          lawfulBasis,
          consentEvidenceRef,
          guardianConsentRequired,
          guardianConsentObtained: guardianConsentRequired ? guardianConsentObtained : false,
          validFrom,
          validUntil: validUntil || undefined,
        }),
      });
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Grant biometric authorization"
      description="Record the legal basis and consent evidence reference exactly as approved by the school. Do not enable processing without a DPIA and documented approval."
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={
              saving || !participantId || lawfulBasis.trim().length < 3 || consentEvidenceRef.trim().length < 3
            }
          >
            {saving ? 'Saving…' : 'Record authorization'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <Field label="Participant" htmlFor="g-participant">
          <Select id="g-participant" value={participantId} onChange={(event) => setParticipantId(event.target.value)}>
            <option value="">Select an active participant…</option>
            {(participants.data?.items ?? []).map((participant) => (
              <option key={participant.id} value={participant.id}>
                {fullName(participant)} · {participant.schoolId}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Lawful basis" htmlFor="g-lawful">
          <Textarea
            id="g-lawful"
            value={lawfulBasis}
            onChange={(event) => setLawfulBasis(event.target.value)}
            placeholder="For example: legitimate interest / consent under the school's biometric policy"
          />
        </Field>
        <Field label="Consent evidence reference" htmlFor="g-evidence">
          <Input
            id="g-evidence"
            value={consentEvidenceRef}
            onChange={(event) => setConsentEvidenceRef(event.target.value)}
            placeholder="Document reference for signed consent or institutional approval"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Valid from" htmlFor="g-from">
            <Input id="g-from" type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} />
          </Field>
          <Field label="Valid until" htmlFor="g-until" hint="optional">
            <Input
              id="g-until"
              type="date"
              value={validUntil}
              onChange={(event) => setValidUntil(event.target.value)}
            />
          </Field>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={guardianConsentRequired}
              onChange={(event) => {
                setGuardianConsentRequired(event.target.checked);
                if (!event.target.checked) setGuardianConsentObtained(false);
              }}
              className="h-4 w-4 rounded border-slate-300"
            />
            Guardian consent required
          </label>
          {guardianConsentRequired ? (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={guardianConsentObtained}
                onChange={(event) => setGuardianConsentObtained(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Guardian consent obtained
            </label>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

function EnrollModal({
  authorization,
  open,
  onClose,
  onSaved,
}: {
  authorization: BiometricAuthorization | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const participants = useApi<Paginated<Participant>>(
    authorization ? null : '/participants?status=ACTIVE&pageSize=100',
  );
  const fileRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [participantId, setParticipantId] = useState('');
  const [fileName, setFileName] = useState('');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState(false);
  const [initialized, setInitialized] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!open && streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraOn(false);
    }
  }, [open]);

  const key = authorization?.id ?? 'any';
  if (open && initialized !== key) {
    setInitialized(key);
    setParticipantId('');
    setFileName('');
    setCapturedImage(null);
    setCameraError(null);
    setError(null);
    setSuccess(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function startCamera() {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch {
      setCameraError(
        'The camera could not be started. Check browser permissions or upload a photo instead.',
      );
      setCameraOn(false);
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setCameraError('The camera is not ready yet');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setCameraError('Unable to capture the camera image');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    setCapturedImage(canvas.toDataURL('image/jpeg', 0.9).split(',')[1]);
    setFileName('');
    if (fileRef.current) fileRef.current.value = '';
    stopCamera();
    setCameraError(null);
  }

  async function submit() {
    const file = fileRef.current?.files?.[0];
    const targetId = authorization?.participantId ?? participantId;
    const imageBase64 = capturedImage ?? (file ? await fileToBase64(file) : null);
    if (!targetId || !imageBase64) {
      setError(new Error('Select a participant and capture or choose a photo'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/biometric/enrollments', {
        method: 'POST',
        body: jsonBody({ participantId: targetId, imageBase64 }),
      });
      setSuccess(true);
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Enroll biometric template"
      description="The raw image is used to derive a template and is never stored. Recognition remains gated by the school's settings."
      onClose={onClose}
      footer={
        success ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={saving}>
              {saving ? 'Enrolling…' : 'Enroll template'}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        {success ? (
          <Alert tone="success" title="Template enrolled">
            The participant can now be identified when the biometric gate is enabled and staff
            confirm each result.
          </Alert>
        ) : (
          <>
            {!authorization ? (
              <Field label="Participant" htmlFor="e-participant">
                <Select
                  id="e-participant"
                  value={participantId}
                  onChange={(event) => setParticipantId(event.target.value)}
                >
                  <option value="">Select an active participant…</option>
                  {(participants.data?.items ?? []).map((participant) => (
                    <option key={participant.id} value={participant.id}>
                      {fullName(participant)} · {participant.schoolId}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-medium text-slate-900">{fullName(authorization.participant)}</p>
                <p className="text-xs text-slate-500">{authorization.participant.schoolId}</p>
              </div>
            )}
            <Field
              label="Face image"
              htmlFor="e-file"
              hint="Capture with the camera or upload a JPEG/PNG, front-facing"
            >
              <div className="space-y-3">
                <div
                  className={`overflow-hidden rounded-xl border border-slate-200 bg-slate-900 ${cameraOn ? '' : 'hidden'}`}
                >
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="aspect-video w-full object-cover"
                    aria-label="Enrollment camera preview"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {!cameraOn ? (
                    <Button variant="secondary" type="button" onClick={startCamera}>
                      <Camera className="h-4 w-4" />
                      Use camera
                    </Button>
                  ) : (
                    <>
                      <Button type="button" onClick={capturePhoto}>
                        <Camera className="h-4 w-4" />
                        Capture photo
                      </Button>
                      <Button variant="secondary" type="button" onClick={stopCamera}>
                        <CameraOff className="h-4 w-4" />
                        Stop camera
                      </Button>
                    </>
                  )}
                  {capturedImage ? (
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={() => {
                        setCapturedImage(null);
                        setFileName('');
                        if (fileRef.current) fileRef.current.value = '';
                      }}
                    >
                      Discard photo
                    </Button>
                  ) : null}
                </div>
                {cameraError ? <Alert tone="warning">{cameraError}</Alert> : null}
                {capturedImage ? (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500">Captured photo — ready to enroll</p>
                    <div
                      role="img"
                      aria-label="Captured enrollment photo"
                      className="h-32 rounded-lg border border-slate-200 bg-cover bg-center"
                      style={{ backgroundImage: `url(data:image/jpeg;base64,${capturedImage})` }}
                    />
                  </div>
                ) : (
                  <>
                    <input
                      id="e-file"
                      ref={fileRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={(event) => {
                        setFileName(event.target.files?.[0]?.name ?? '');
                        setCapturedImage(null);
                      }}
                      className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:text-sm file:text-slate-700 hover:file:bg-slate-50"
                    />
                    {fileName ? <p className="text-xs text-slate-500">Selected: {fileName}</p> : null}
                  </>
                )}
              </div>
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}

function RevokeModal({
  authorization,
  onClose,
  onSaved,
}: {
  authorization: BiometricAuthorization | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit() {
    if (!authorization) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/biometric/authorizations/${authorization.id}/revoke`, {
        method: 'POST',
        body: jsonBody({ reason }),
      });
      setReason('');
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(authorization)}
      title="Revoke biometric authorization"
      description="Revoking stops recognition. The template remains until deletion is requested and confirmed."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submit} disabled={saving || reason.trim().length < 5}>
            {saving ? 'Revoking…' : 'Revoke authorization'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <Field label="Reason" htmlFor="revoke-reason">
          <Textarea
            id="revoke-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="For example: consent withdrawn by guardian"
          />
        </Field>
      </div>
    </Modal>
  );
}

function DeleteModal({
  authorization,
  onClose,
  onSaved,
}: {
  authorization: BiometricAuthorization | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [mode, setMode] = useState<'request' | 'confirm'>('request');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function reset(nextMode: 'request' | 'confirm') {
    setMode(nextMode);
    setReason('');
    setConfirm(false);
    setError(null);
  }

  async function requestDeletion() {
    if (!authorization?.biometricTemplate) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/biometric/templates/${authorization.biometricTemplate.id}/deletion-request`, {
        method: 'POST',
        body: jsonBody({ reason }),
      });
      onSaved();
      setMode('confirm');
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeletion() {
    if (!authorization?.biometricTemplate) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/biometric/templates/${authorization.biometricTemplate.id}`, {
        method: 'DELETE',
        body: jsonBody({ confirm: true, reason }),
      });
      setReason('');
      setConfirm(false);
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  const template = authorization?.biometricTemplate;

  return (
    <Modal
      open={Boolean(authorization)}
      title={mode === 'request' ? 'Request template deletion' : 'Confirm template deletion'}
      description={
        mode === 'request'
          ? 'A deletion request suspends recognition immediately. A second explicit confirmation permanently removes the template.'
          : 'This action permanently deletes the encrypted template. It cannot be undone.'
      }
      onClose={onClose}
      footer={
        <>
          {mode === 'request' && template?.deletionRequestedAt ? (
            <Button variant="secondary" onClick={() => reset('confirm')}>
              Go to confirmation
            </Button>
          ) : null}
          {mode === 'confirm' ? (
            <Button variant="secondary" onClick={() => reset('request')}>
              Back to request
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          {mode === 'request' ? (
            <Button variant="danger" onClick={requestDeletion} disabled={saving || reason.trim().length < 5}>
              {saving ? 'Requesting…' : 'Request deletion'}
            </Button>
          ) : (
            <Button
              variant="danger"
              onClick={confirmDeletion}
              disabled={saving || !confirm || reason.trim().length < 5}
            >
              {saving ? 'Deleting…' : 'Permanently delete template'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        {template ? (
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="font-medium text-slate-900">
              {template.algorithm} v{template.algorithmVersion} · {template.status}
            </p>
            <p className="text-xs text-slate-500">Enrolled {formatDateTime(template.enrolledAt)}</p>
            {template.deletionRequestedAt ? (
              <p className="mt-1 text-xs text-amber-700">
                Deletion requested {formatDateTime(template.deletionRequestedAt)}
              </p>
            ) : null}
          </div>
        ) : null}
        <Field label="Reason" htmlFor="delete-reason">
          <Textarea
            id="delete-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Documented reason for deletion"
          />
        </Field>
        {mode === 'confirm' ? (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(event) => setConfirm(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            I understand the template will be permanently deleted
          </label>
        ) : null}
      </div>
    </Modal>
  );
}
