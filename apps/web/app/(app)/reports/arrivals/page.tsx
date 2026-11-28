'use client';

import { useMemo, useState } from 'react';
import { Clock3, Download } from 'lucide-react';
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
import type { ArrivalsReport, ClassSummary, Paginated } from '@/lib/types';

export default function ArrivalsReportPage() {
  const user = useSession();
  const canExport = user.permissions.includes('reports:export');

  const [date, setDate] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayIso());
  const [classId, setClassId] = useState('');
  const [onlyLate, setOnlyLate] = useState(false);

  const classes = useApi<Paginated<ClassSummary>>('/classes?pageSize=100');

  const filters = useMemo(
    () => ({
      date: date || undefined,
      from: from || undefined,
      to: to || undefined,
      classId: classId || undefined,
      onlyLate: onlyLate || undefined,
      format: 'json' as const,
    }),
    [date, from, to, classId, onlyLate],
  );

  const reportPath = useMemo(
    () => `/reports/arrivals${queryString(filters)}`,
    [filters],
  );
  const report = useApi<ArrivalsReport>(reportPath);
  const [exportError, setExportError] = useState<unknown>(null);

  async function exportCsv() {
    setExportError(null);
    const filename = `jola-arrivals-${from || date || 'all'}-${to || date || 'all'}.csv`;
    try {
      await downloadFromProxy(`/reports/arrivals${queryString({ ...filters, format: 'csv' })}`, filename);
    } catch (caught) {
      setExportError(caught);
    }
  }

  const summary = report.data?.summary;

  return (
    <div>
      <PageHeader
        title="Arrivals & tardiness"
        description="Per-student entry time, the cut-off in force for that record, and minutes late. Derived from server timestamps in the school timezone."
        actions={
          canExport ? (
            <Button variant="secondary" onClick={exportCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Date" htmlFor="a-date" hint="overrides range">
            <Input id="a-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="From" htmlFor="a-from">
            <Input id="a-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="To" htmlFor="a-to">
            <Input id="a-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label="Class" htmlFor="a-class">
            <Select id="a-class" value={classId} onChange={(event) => setClassId(event.target.value)}>
              <option value="">All classes</option>
              {(classes.data?.items ?? []).map((schoolClass) => (
                <option key={schoolClass.id} value={schoolClass.id}>
                  {schoolClass.name} ({schoolClass.code})
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={onlyLate}
                onChange={(event) => setOnlyLate(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Only late arrivals
            </label>
          </div>
        </div>
      </Card>

      {report.loading ? <Spinner /> : null}
      <ErrorMessage error={report.error} />
      <ErrorMessage error={exportError} />

      {summary ? (
        <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <SummaryCard label="Entries" value={summary.totalEntries} />
          <SummaryCard label="On time" value={summary.onTime} tone="green" />
          <SummaryCard label="Late" value={summary.late} tone="amber" />
          <SummaryCard label="Avg delay (min)" value={summary.averageLateMinutes} tone="purple" />
          <SummaryCard label="Max delay (min)" value={summary.maxLateMinutes} tone="amber" />
        </div>
      ) : null}

      {summary && summary.withoutPolicy > 0 ? (
        <div className="mb-4">
          <Alert tone="warning">
            {summary.withoutPolicy} entr{summary.withoutPolicy === 1 ? 'y' : 'ies'} had no late
            threshold configured, so their minutes late cannot be calculated.
          </Alert>
        </div>
      ) : null}

      {report.data && report.data.rows.length === 0 ? (
        <EmptyState
          title="No arrivals in this report"
          description="Widen the date range or turn off the late-only filter. Voided entries are excluded."
        />
      ) : null}

      {report.data && report.data.rows.length > 0 ? (
        <TableWrap>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Student</Th>
              <Th>Class</Th>
              <Th>Entry time</Th>
              <Th>Expected by</Th>
              <Th>Minutes late</Th>
              <Th>Status</Th>
              <Th>Method</Th>
              <Th>Station</Th>
              <Th>Recorded by</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.data.rows.map((row) => (
              <tr key={`${row.participantId}-${row.date}-${row.entryTime}`}>
                <Td>{row.date}</Td>
                <Td>
                  <p className="font-medium text-slate-900">{row.participant}</p>
                  <p className="text-xs text-slate-500">{row.schoolId}</p>
                </Td>
                <Td>{row.className || '—'}</Td>
                <Td>{row.entryTime}</Td>
                <Td>{row.expectedTime ?? '—'}</Td>
                <Td>
                  {row.lateMinutes === null ? (
                    '—'
                  ) : row.lateMinutes > 0 ? (
                    <Badge tone="amber">{row.lateMinutes} min late</Badge>
                  ) : (
                    <Badge tone="green">On time</Badge>
                  )}
                </Td>
                <Td>
                  <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                </Td>
                <Td>{row.method}</Td>
                <Td>{row.station}</Td>
                <Td>{row.recordedBy}</Td>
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
            You do not have the reports:export permission, so the CSV button is hidden. You can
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
  tone?: 'blue' | 'green' | 'amber' | 'purple';
}) {
  const tones = {
    blue: 'bg-blue-50 text-blue-600',
    green: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    purple: 'bg-violet-50 text-violet-600',
  } as const;
  return (
    <Card className="flex items-center gap-3">
      <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tones[tone]}`}>
        <Clock3 className="h-5 w-5" />
      </span>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="text-2xl font-semibold text-slate-900">{value}</p>
      </div>
    </Card>
  );
}
