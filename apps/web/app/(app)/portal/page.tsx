'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CalendarDays, ShieldCheck, UserRound } from 'lucide-react';
import { useSession } from '@/components/session-context';
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  Spinner,
  TableWrap,
  Td,
  Th,
  statusTone,
} from '@/components/ui';
import { queryString, useApi } from '@/lib/hooks';
import { formatDate, formatTime, fullName, todayIso } from '@/lib/utils';
import type { AttendanceRecord, Paginated, Participant } from '@/lib/types';

export default function PortalPage() {
  const user = useSession();
  const [date, setDate] = useState(todayIso());
  const [childId, setChildId] = useState('');

  const children = useApi<Paginated<Participant>>('/participants?pageSize=100');
  const attendance = useApi<Paginated<AttendanceRecord>>(
    `/attendance${queryString({ date: date || undefined, pageSize: 100 })}`,
  );

  const visible = useMemo(() => {
    if (!childId) return attendance.data?.items ?? [];
    return (attendance.data?.items ?? []).filter((record) => record.participantId === childId);
  }, [attendance.data, childId]);

  const childNames = useMemo(() => {
    const map = new Map<string, Participant>();
    for (const child of children.data?.items ?? []) map.set(child.id, child);
    return map;
  }, [children.data]);

  return (
    <div>
      <PageHeader
        title="Parent portal"
        description={`Signed in as ${user.firstName} ${user.lastName}. You can see attendance only for your linked children.`}
      />

      <Alert tone="info" title="Attendance information">
        Records show confirmed server-timestamped entries and exits. Absence is derived by
        the school attendance policy and is never created by the camera. If something looks
        wrong, contact the school office.
      </Alert>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <h2 className="text-sm font-semibold text-slate-900">Your children</h2>
          {children.loading ? <Spinner /> : null}
          <ErrorMessage error={children.error} />
          {children.data && children.data.items.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">
              No children are linked to this account. Ask the school office to link your guardian
              account.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {(children.data?.items ?? []).map((child) => {
                const count = (attendance.data?.items ?? []).filter(
                  (record) => record.participantId === child.id,
                ).length;
                return (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setChildId(childId === child.id ? '' : child.id)}
                    className={
                      'flex w-full items-center justify-between rounded-lg border p-3 text-left text-sm transition ' +
                      (childId === child.id
                        ? 'border-brand-500 bg-brand-50'
                        : 'border-slate-200 hover:bg-slate-50')
                    }
                  >
                    <span className="flex items-center gap-2">
                      <UserRound className="h-4 w-4 text-brand-600" />
                      <span>
                        <span className="block font-medium text-slate-900">{fullName(child)}</span>
                        {child.studentProfile?.class ? (
                          <span className="block text-xs text-slate-500">
                            {child.studentProfile.class.name}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <Badge tone="blue">{count} records</Badge>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Attendance {childId && childNames.get(childId) ? `— ${fullName(childNames.get(childId)!)}` : ''}
            </h2>
            <Field label="School date" htmlFor="portal-date">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-slate-400" />
                <Input
                  id="portal-date"
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </div>
            </Field>
          </div>

          {attendance.loading ? <Spinner /> : null}
          <ErrorMessage error={attendance.error} />

          {visible.length === 0 ? (
            <EmptyState
              title="No confirmed attendance records"
              description="Only confirmed records are shown to parents. Check another date or contact the school office."
            />
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Child</Th>
                  <Th>Event</Th>
                  <Th>Status</Th>
                  <Th>Method</Th>
                  <Th>Time</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((record) => (
                  <tr key={record.id}>
                    <Td>
                      {childNames.get(record.participantId)
                        ? fullName(childNames.get(record.participantId)!)
                        : fullName(record.participant)}
                    </Td>
                    <Td>
                      <Badge tone={record.eventType === 'ENTRY' ? 'blue' : 'purple'}>
                        {record.eventType}
                      </Badge>
                    </Td>
                    <Td>
                      <Badge tone={statusTone(record.status)}>{record.status}</Badge>
                    </Td>
                    <Td>{record.method}</Td>
                    <Td>
                      {formatDate(record.schoolDate)} · {formatTime(record.occurredAt)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Card>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h2 className="text-sm font-semibold text-slate-900">Your data</h2>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            This account can only access your linked children. Facial recognition is never enabled
            without a recorded legal basis and consent, and it never records attendance
            automatically. Manual attendance remains available.
          </p>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold text-slate-900">Need help?</h2>
          <p className="mt-2 text-sm text-slate-600">
            Contact the school office to link or unlink children, or if a record appears incorrect.
            <Link href="/attendance" className="ml-1 text-brand-700 hover:underline">
              View the full attendance register
            </Link>
            .
          </p>
        </Card>
      </div>
    </div>
  );
}
