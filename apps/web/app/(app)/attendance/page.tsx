'use client';

import { useMemo, useState } from 'react';
import { ClipboardPlus, Filter, PencilLine, Search } from 'lucide-react';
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
import { formatDate, formatDateTime, formatTime, fullName, todayIso } from '@/lib/utils';
import type {
  AttendanceCorrection,
  AttendanceRecord,
  Paginated,
  Participant,
  Station,
} from '@/lib/types';

const EVENT_TYPES = ['ENTRY', 'EXIT'] as const;
const STATUSES = ['PRESENT', 'LATE', 'EARLY_DEPARTURE', 'EXCUSED', 'PENDING_REVIEW'] as const;

interface ManualResult {
  record: AttendanceRecord;
  duplicate: boolean;
}

export default function AttendancePage() {
  const user = useSession();
  const canManual = user.permissions.includes('attendance:create:manual');
  const canCorrect = user.permissions.includes('attendance:correct');

  const [date, setDate] = useState(todayIso());
  const [eventType, setEventType] = useState('');
  const [status, setStatus] = useState('');
  const [method, setMethod] = useState('');
  const [page, setPage] = useState(1);

  const path = useMemo(
    () =>
      `/attendance${queryString({
        date: date || undefined,
        eventType: eventType || undefined,
        status: status || undefined,
        method: method || undefined,
        page,
        pageSize: 25,
      })}`,
    [date, eventType, status, method, page],
  );

  const attendance = useApi<Paginated<AttendanceRecord>>(path);
  const stations = useApi<Paginated<Station>>('/attendance-stations?pageSize=100');

  const [manualOpen, setManualOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<AttendanceRecord | null>(null);

  return (
    <div>
      <PageHeader
        title="Attendance"
        description="Server-timestamped entry and exit events. Duplicate events are blocked by policy, and corrections preserve the original record."
        actions={
          canManual ? (
            <Button onClick={() => setManualOpen(true)}>
              <ClipboardPlus className="h-4 w-4" />
              Record manually
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="School date" htmlFor="date">
            <Input id="date" type="date" value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} />
          </Field>
          <Field label="Event" htmlFor="eventType">
            <Select id="eventType" value={eventType} onChange={(e) => { setEventType(e.target.value); setPage(1); }}>
              <option value="">All events</option>
              {EVENT_TYPES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="status">
            <Select id="status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field label="Method" htmlFor="method">
            <Select id="method" value={method} onChange={(e) => { setMethod(e.target.value); setPage(1); }}>
              <option value="">All methods</option>
              <option value="MANUAL">MANUAL</option>
              <option value="CAMERA">CAMERA</option>
            </Select>
          </Field>
          <div className="flex items-end">
            <Button variant="secondary" className="w-full" onClick={attendance.refresh}>
              <Filter className="h-4 w-4" />
              Apply filters
            </Button>
          </div>
        </div>
      </Card>

      {attendance.loading ? <Spinner /> : null}
      <ErrorMessage error={attendance.error} />

      {attendance.data && attendance.data.items.length === 0 ? (
        <EmptyState
          title="No attendance records match these filters"
          description="Manual attendance is always available, even when cameras or biometric processing are unavailable."
        />
      ) : null}

      {attendance.data && attendance.data.items.length > 0 ? (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Participant</Th>
                <Th>Event</Th>
                <Th>Status</Th>
                <Th>Method</Th>
                <Th>Recorded</Th>
                <Th>Station</Th>
                <Th>Flags</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attendance.data.items.map((record) => (
                <tr key={record.id} className={record.voidedAt ? 'opacity-60' : undefined}>
                  <Td>
                    <p className="font-medium text-slate-900">{fullName(record.participant)}</p>
                    <p className="text-xs text-slate-500">
                      {record.participant.schoolId}
                      {record.participant.studentProfile?.class
                        ? ` · ${record.participant.studentProfile.class.name}`
                        : ''}
                    </p>
                  </Td>
                  <Td>
                    <Badge tone={record.eventType === 'ENTRY' ? 'blue' : 'purple'}>
                      {record.eventType}
                    </Badge>
                  </Td>
                  <Td>
                    <Badge tone={statusTone(record.status)}>{record.status}</Badge>
                  </Td>
                  <Td>
                    <Badge tone={statusTone(record.method)}>{record.method}</Badge>
                  </Td>
                  <Td>
                    <p>{formatDate(record.schoolDate)}</p>
                    <p className="text-xs text-slate-500">{formatTime(record.occurredAt)}</p>
                  </Td>
                  <Td>{record.station?.name ?? '—'}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {record.confirmationStatus !== 'CONFIRMED' ? (
                        <Badge tone="amber">{record.confirmationStatus}</Badge>
                      ) : null}
                      {record.voidedAt ? <Badge tone="red">VOIDED</Badge> : null}
                      {(record._count?.corrections ?? 0) > 0 ? (
                        <Badge tone="amber">
                          {record._count?.corrections} correction
                          {(record._count?.corrections ?? 0) === 1 ? '' : 's'}
                        </Badge>
                      ) : null}
                    </div>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" onClick={() => setDetailId(record.id)}>
                        Details
                      </Button>
                      {canCorrect && !record.voidedAt ? (
                        <Button variant="secondary" onClick={() => setCorrecting(record)}>
                          <PencilLine className="h-4 w-4" />
                          Correct
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={attendance.data.page}
            pageSize={attendance.data.pageSize}
            total={attendance.data.total}
            onPage={setPage}
          />
        </>
      ) : null}

      {canManual ? (
        <ManualModal
          open={manualOpen}
          onClose={() => setManualOpen(false)}
          stations={stations.data?.items ?? []}
          onRecorded={() => {
            setManualOpen(false);
            attendance.refresh();
          }}
        />
      ) : null}

      <DetailModal id={detailId} onClose={() => setDetailId(null)} />

      {canCorrect ? (
        <CorrectionModal
          record={correcting}
          onClose={() => setCorrecting(null)}
          onSaved={() => {
            setCorrecting(null);
            attendance.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function ManualModal({
  open,
  onClose,
  stations,
  onRecorded,
}: {
  open: boolean;
  onClose: () => void;
  stations: Station[];
  onRecorded: () => void;
}) {
  const [search, setSearch] = useState('');
  const [participantId, setParticipantId] = useState('');
  const [eventType, setEventType] = useState<'ENTRY' | 'EXIT'>('ENTRY');
  const [stationId, setStationId] = useState('');
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<ManualResult | null>(null);

  const participants = useApi<Paginated<Participant>>(
    open
      ? `/participants${queryString({ status: 'ACTIVE', pageSize: 50, search: search || undefined })}`
      : null,
  );

  async function submit() {
    if (!participantId) {
      setError(new Error('Select a participant'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await apiFetch<ManualResult>('/attendance/manual', {
        method: 'POST',
        body: jsonBody({
          participantId,
          eventType,
          ...(stationId ? { stationId } : {}),
          ...(status ? { status } : {}),
          ...(reason ? { reason } : {}),
          ...(note ? { note } : {}),
        }),
      });
      setResult(response);
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  function close() {
    setSearch('');
    setParticipantId('');
    setEventType('ENTRY');
    setStationId('');
    setStatus('');
    setReason('');
    setNote('');
    setError(null);
    setResult(null);
    onClose();
  }

  return (
    <Modal
      open={open}
      title="Record manual attendance"
      description="The server records the timestamp. Absence cannot be entered manually; it is derived from policy."
      onClose={close}
      footer={
        result ? (
          <Button onClick={onRecorded}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={saving || !participantId}>
              {saving ? 'Recording…' : 'Record attendance'}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3">
          <Alert tone={result.duplicate ? 'warning' : 'success'} title={result.duplicate ? 'Already recorded' : 'Attendance recorded'}>
            {result.duplicate
              ? 'A matching event already exists for this participant, date and event type. The original record was returned unchanged.'
              : `${fullName(result.record.participant)} · ${result.record.eventType} · ${result.record.status}`}
          </Alert>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-slate-500">School date</dt>
              <dd>{formatDate(result.record.schoolDate)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Recorded at</dt>
              <dd>{formatDateTime(result.record.occurredAt)}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="space-y-3">
          <ErrorMessage error={error} />
          <Field label="Find participant" htmlFor="manual-search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                id="manual-search"
                className="pl-9"
                placeholder="Search by name or school ID"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </Field>
          <Field label="Participant" htmlFor="manual-participant">
            <Select
              id="manual-participant"
              value={participantId}
              onChange={(event) => setParticipantId(event.target.value)}
            >
              <option value="">Select a participant…</option>
              {(participants.data?.items ?? []).map((participant) => (
                <option key={participant.id} value={participant.id}>
                  {fullName(participant)} · {participant.schoolId}
                  {participant.studentProfile?.class ? ` · ${participant.studentProfile.class.name}` : ''}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Event type" htmlFor="manual-event">
              <Select
                id="manual-event"
                value={eventType}
                onChange={(event) => setEventType(event.target.value as 'ENTRY' | 'EXIT')}
              >
                <option value="ENTRY">ENTRY</option>
                <option value="EXIT">EXIT</option>
              </Select>
            </Field>
            <Field label="Status override" htmlFor="manual-status" hint="optional">
              <Select id="manual-status" value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Automatic (PRESENT / LATE)</option>
                {STATUSES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Station" htmlFor="manual-station" hint="optional">
            <Select id="manual-station" value={stationId} onChange={(event) => setStationId(event.target.value)}>
              <option value="">No station</option>
              {stations.map((station) => (
                <option key={station.id} value={station.id}>
                  {station.name} ({station.code})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reason" htmlFor="manual-reason" hint="required by some policies">
            <Textarea
              id="manual-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Documented reason, for example: late arrival at reception"
            />
          </Field>
          <Field label="Note" htmlFor="manual-note" hint="optional">
            <Textarea id="manual-note" value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function DetailModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const detail = useApi<AttendanceRecord>(id ? `/attendance/${id}` : null);

  return (
    <Modal open={Boolean(id)} title="Attendance record" onClose={onClose} wide>
      {detail.loading ? <Spinner /> : null}
      <ErrorMessage error={detail.error} />
      {detail.data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Detail label="Participant" value={fullName(detail.data.participant)} />
            <Detail label="School ID" value={detail.data.participant.schoolId} />
            <Detail label="Event" value={detail.data.eventType} />
            <Detail label="Status" value={detail.data.status} />
            <Detail label="Method" value={detail.data.method} />
            <Detail label="Confirmation" value={detail.data.confirmationStatus} />
            <Detail label="School date" value={formatDate(detail.data.schoolDate)} />
            <Detail label="Recorded at" value={formatDateTime(detail.data.occurredAt)} />
            <Detail label="Station" value={detail.data.station?.name ?? '—'} />
            <Detail
              label="Recorded by"
              value={detail.data.createdBy ? fullName(detail.data.createdBy) : '—'}
            />
            <Detail
              label="Verified by"
              value={detail.data.verifiedBy ? fullName(detail.data.verifiedBy) : '—'}
            />
            <Detail
              label="Recognition score"
              value={detail.data.recognitionScore === null ? '—' : String(detail.data.recognitionScore)}
            />
            <Detail label="Reason" value={detail.data.reason ?? '—'} />
            <Detail label="Note" value={detail.data.note ?? '—'} />
            {detail.data.voidedAt ? <Detail label="Voided at" value={formatDateTime(detail.data.voidedAt)} /> : null}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Correction history</h3>
            {detail.data.corrections && detail.data.corrections.length > 0 ? (
              <div className="space-y-2">
                {detail.data.corrections.map((correction: AttendanceCorrection) => (
                  <div key={correction.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                    <p className="font-medium text-slate-800">{correction.reason}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {fullName(correction.correctedBy)} · {formatDateTime(correction.createdAt)}
                    </p>
                    <pre className="mt-2 overflow-x-auto rounded bg-slate-50 p-2 text-xs text-slate-600">
                      {JSON.stringify({ before: correction.before, after: correction.after }, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No corrections recorded.</p>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function CorrectionModal({
  record,
  onClose,
  onSaved,
}: {
  record: AttendanceRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [voidRecord, setVoidRecord] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit() {
    if (!record) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/attendance/${record.id}/correction`, {
        method: 'PATCH',
        body: jsonBody({
          reason,
          ...(status ? { status } : {}),
          ...(note ? { note } : {}),
          ...(voidRecord ? { void: true } : {}),
        }),
      });
      setStatus('');
      setNote('');
      setVoidRecord(false);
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
      open={Boolean(record)}
      title="Correct attendance record"
      description="The original values are preserved in the audit trail. A documented reason is required."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving || reason.trim().length < 5}>
            {saving ? 'Saving…' : 'Save correction'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        {record ? (
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="font-medium text-slate-900">{fullName(record.participant)}</p>
            <p className="text-slate-600">
              {record.eventType} · {record.status} · {formatDateTime(record.occurredAt)}
            </p>
          </div>
        ) : null}
        <Field label="New status" htmlFor="correction-status" hint="optional">
          <Select id="correction-status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Keep current status</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </Select>
        </Field>
        <Field label="New note" htmlFor="correction-note" hint="optional">
          <Textarea id="correction-note" value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={voidRecord}
            onChange={(event) => setVoidRecord(event.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          Void this record
        </label>
        <Field label="Reason" htmlFor="correction-reason">
          <Textarea
            id="correction-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explain why this correction is needed (minimum 5 characters)"
          />
        </Field>
      </div>
    </Modal>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-sm text-slate-900">{value}</p>
    </div>
  );
}
