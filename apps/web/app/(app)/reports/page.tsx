'use client';

import { useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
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
  PageHeader,
  Select,
  Spinner,
  TableWrap,
  Td,
  Th,
  statusTone,
} from '@/components/ui';
import { downloadFromProxy } from '@/lib/client';
import { queryString, useApi } from '@/lib/hooks';
import { todayIso } from '@/lib/utils';
import type { AttendanceReport, ClassSummary, Paginated } from '@/lib/types';

interface ReportRow {
  date: string;
  time: string;
  schoolId: string;
  participant: string;
  type: string;
  className: string;
  eventType: string;
  status: string;
  expectedTime: string | null;
  lateMinutes: number | null;
  method: string;
  station: string;
  recordedBy: string;
  verifiedBy: string;
  corrected: string;
  voided: string;
}

type ReportPayload = Omit<AttendanceReport, 'rows'> & { rows: ReportRow[] };

export default function ReportsPage() {
  const user = useSession();
  const canExport = user.permissions.includes('reports:export');

  const [date, setDate] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayIso());
  const [classId, setClassId] = useState('');
  const [eventType, setEventType] = useState('');
  const [status, setStatus] = useState('');
  const [method, setMethod] = useState('');
  const [includeVoided, setIncludeVoided] = useState(false);

  const classes = useApi<Paginated<ClassSummary>>('/classes?pageSize=100');

  const filters = useMemo(
    () => ({
      date: date || undefined,
      from: from || undefined,
      to: to || undefined,
      classId: classId || undefined,
      eventType: eventType || undefined,
      status: status || undefined,
      method: method || undefined,
      includeVoided: includeVoided || undefined,
      format: 'json' as const,
    }),
    [date, from, to, classId, eventType, status, method, includeVoided],
  );

  const reportPath = useMemo(
    () => `/reports/attendance${queryString(filters)}`,
    [filters],
  );

  const report = useApi<ReportPayload>(reportPath);
  const [exportError, setExportError] = useState<unknown>(null);

  async function exportReport(format: 'csv' | 'pdf') {
    setExportError(null);
    const filename = `jola-attendance-${from || date || 'all'}-${to || date || 'all'}.${format}`;
    try {
      await downloadFromProxy(`/reports/attendance${queryString({ ...filters, format })}`, filename);
    } catch (caught) {
      setExportError(caught);
    }
  }

  const summary = report.data?.summary;

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Server-generated reports using server timestamps. Exports are audited."
        actions={
          canExport ? (
            <>
              <Button variant="secondary" onClick={() => exportReport('csv')}>
                <Download className="h-4 w-4" />
                Export CSV
              </Button>
              <Button variant="secondary" onClick={() => exportReport('pdf')}>
                <FileText className="h-4 w-4" />
                Export PDF
              </Button>
            </>
          ) : null
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Date" htmlFor="r-date" hint="overrides range">
            <Input id="r-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="From" htmlFor="r-from">
            <Input id="r-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="To" htmlFor="r-to">
            <Input id="r-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label="Class" htmlFor="r-class">
            <Select id="r-class" value={classId} onChange={(event) => setClassId(event.target.value)}>
              <option value="">All classes</option>
              {(classes.data?.items ?? []).map((schoolClass) => (
                <option key={schoolClass.id} value={schoolClass.id}>
                  {schoolClass.name} ({schoolClass.code})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Event" htmlFor="r-event">
            <Select id="r-event" value={eventType} onChange={(event) => setEventType(event.target.value)}>
              <option value="">All events</option>
              <option value="ENTRY">ENTRY</option>
              <option value="EXIT">EXIT</option>
            </Select>
          </Field>
          <Field label="Status" htmlFor="r-status">
            <Select id="r-status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              {['PRESENT', 'LATE', 'EARLY_DEPARTURE', 'EXCUSED', 'PENDING_REVIEW'].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field label="Method" htmlFor="r-method">
            <Select id="r-method" value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="">All methods</option>
              <option value="MANUAL">MANUAL</option>
              <option value="CAMERA">CAMERA</option>
            </Select>
          </Field>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={includeVoided}
                onChange={(event) => setIncludeVoided(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Include voided
            </label>
          </div>
        </div>
      </Card>

      {report.loading ? <Spinner /> : null}
      <ErrorMessage error={report.error} />
      <ErrorMessage error={exportError} />

      {summary ? (
        <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard label="Rows" value={summary.total} />
          <SummaryCard label="Corrected" value={summary.corrected} tone="amber" />
          <SummaryCard
            label="Manual"
            value={summary.byMethod?.MANUAL ?? 0}
            tone="purple"
          />
          <SummaryCard
            label="Camera"
            value={summary.byMethod?.CAMERA ?? 0}
            tone="blue"
          />
        </div>
      ) : null}

      {report.data && report.data.rows.length === 0 ? (
        <EmptyState
          title="No rows in this report"
          description="Narrow or widen the date range. Voided records are excluded unless requested."
        />
      ) : null}

      {report.data && report.data.rows.length > 0 ? (
        <TableWrap>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Time</Th>
              <Th>Participant</Th>
              <Th>Type</Th>
              <Th>Class</Th>
              <Th>Event</Th>
              <Th>Status</Th>
              <Th>Expected by</Th>
              <Th>Minutes late</Th>
              <Th>Method</Th>
              <Th>Station</Th>
              <Th>Recorded by</Th>
              <Th>Verified by</Th>
              <Th>Flags</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.data.rows.map((row, index) => (
              <tr key={`${row.schoolId}-${row.date}-${row.time}-${index}`}>
                <Td>{row.date}</Td>
                <Td>{row.time}</Td>
                <Td>
                  <p className="font-medium text-slate-900">{row.participant}</p>
                  <p className="text-xs text-slate-500">{row.schoolId}</p>
                </Td>
                <Td>{row.type}</Td>
                <Td>{row.className}</Td>
                <Td>{row.eventType}</Td>
                <Td>
                  <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                </Td>
                <Td>{row.expectedTime ?? '—'}</Td>
                <Td>{row.lateMinutes === null ? '—' : row.lateMinutes}</Td>
                <Td>{row.method}</Td>
                <Td>{row.station}</Td>
                <Td>{row.recordedBy}</Td>
                <Td>{row.verifiedBy}</Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {row.corrected !== 'No' ? <Badge tone="amber">CORRECTED</Badge> : null}
                    {row.voided !== 'No' ? <Badge tone="red">VOIDED</Badge> : null}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      ) : null}

      {report.data ? (
        <p className="mt-3 text-xs text-slate-500">
          Generated {report.data.generatedAt} · {report.data.schoolName} · timezone{' '}
          {report.data.timezone}
        </p>
      ) : null}

      {!canExport ? (
        <div className="mt-4">
          <Alert tone="info">
            You do not have the reports:export permission, so export buttons are hidden. You can
            still view the report.
          </Alert>
        </div>
      ) : null}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  tone = 'blue',
}: {
  label: string;
  value: number;
  tone?: 'blue' | 'amber' | 'purple';
}) {
  const tones = {
    blue: 'bg-blue-50 text-blue-600',
    amber: 'bg-amber-50 text-amber-600',
    purple: 'bg-violet-50 text-violet-600',
  } as const;
  return (
    <Card className="flex items-center gap-3">
      <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tones[tone]}`}>
        <Download className="h-5 w-5" />
      </span>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="text-2xl font-semibold text-slate-900">{value}</p>
      </div>
    </Card>
  );
}
