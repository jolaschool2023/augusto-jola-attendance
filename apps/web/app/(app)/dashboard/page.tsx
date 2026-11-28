'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { BarChart3, ClipboardCheck, Clock, Fingerprint, UserCheck, Users } from 'lucide-react';
import { useSession } from '@/components/session-context';
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorMessage,
  PageHeader,
  Spinner,
  TableWrap,
  Td,
  Th,
  statusTone,
} from '@/components/ui';
import { queryString, useApi } from '@/lib/hooks';
import { fullName, todayIso, formatTime } from '@/lib/utils';
import type {
  AttendanceRecord,
  Paginated,
  Participant,
  SchoolClass,
  Station,
} from '@/lib/types';

export default function DashboardPage() {
  const user = useSession();
  const today = todayIso();

  const attendance = useApi<Paginated<AttendanceRecord>>(
    `/attendance${queryString({ date: today, pageSize: 8 })}`,
  );
  const participants = useApi<Paginated<Participant>>('/participants?pageSize=1');
  const classes = useApi<Paginated<SchoolClass>>('/classes?pageSize=1');
  const stations = useApi<Paginated<Station>>('/attendance-stations?pageSize=50');

  const stats = useMemo(() => {
    const records = attendance.data?.items ?? [];
    return {
      today: attendance.data?.total ?? 0,
      present: records.filter((record) => record.status === 'PRESENT').length,
      late: records.filter((record) => record.status === 'LATE').length,
      participants: participants.data?.total ?? 0,
      classes: classes.data?.total ?? 0,
      activeStations: (stations.data?.items ?? []).filter((station) => station.status === 'ACTIVE')
        .length,
    };
  }, [attendance.data, participants.data, classes.data, stations.data]);

  const quickLinks = [
    { href: '/attendance', label: 'Record attendance', icon: ClipboardCheck },
    { href: '/reports', label: 'Open reports', icon: BarChart3 },
    { href: '/participants', label: 'Participants', icon: Users },
    { href: '/biometric', label: 'Biometric register', icon: Fingerprint },
  ];

  return (
    <div>
      <PageHeader
        title={`Welcome, ${user.firstName}`}
        description="Attendance operations overview. Manual registration is available at all times and does not depend on biometric recognition."
        actions={
          <Link
            href="/attendance"
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            <ClipboardCheck className="h-4 w-4" />
            Record attendance
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Records today" value={stats.today} icon={ClipboardCheck} tone="blue" />
        <StatCard label="Present today" value={stats.present} icon={UserCheck} tone="green" />
        <StatCard label="Late today" value={stats.late} icon={Clock} tone="amber" />
        <StatCard label="Participants" value={stats.participants} icon={Users} tone="slate" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Latest activity today</h2>
            <Link href="/attendance" className="text-sm font-medium text-brand-700 hover:underline">
              View all
            </Link>
          </div>
          {attendance.loading ? <Spinner /> : null}
          <ErrorMessage error={attendance.error} />
          {attendance.data && attendance.data.items.length === 0 ? (
            <EmptyState
              title="No attendance recorded today"
              description="Use manual attendance or the camera station. Absence is derived by policy and never created automatically."
            />
          ) : null}
          {attendance.data && attendance.data.items.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Participant</Th>
                  <Th>Event</Th>
                  <Th>Status</Th>
                  <Th>Method</Th>
                  <Th>Time</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attendance.data.items.map((record) => (
                  <tr key={record.id}>
                    <Td>
                      <p className="font-medium text-slate-900">{fullName(record.participant)}</p>
                      <p className="text-xs text-slate-500">
                        {record.participant.schoolId}
                        {record.participant.studentProfile?.class
                          ? ` · ${record.participant.studentProfile.class.name}`
                          : ''}
                      </p>
                    </Td>
                    <Td>{record.eventType}</Td>
                    <Td>
                      <Badge tone={statusTone(record.status)}>{record.status}</Badge>
                    </Td>
                    <Td>
                      <Badge tone={statusTone(record.method)}>{record.method}</Badge>
                    </Td>
                    <Td>{formatTime(record.occurredAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : null}
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="text-sm font-semibold text-slate-900">Quick actions</h2>
            <div className="mt-3 grid gap-2">
              {quickLinks.map((link) => {
                const Icon = link.icon;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    <Icon className="h-4 w-4 text-brand-600" />
                    {link.label}
                  </Link>
                );
              })}
            </div>
          </Card>

          <Card>
            <h2 className="text-sm font-semibold text-slate-900">School setup</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Classes</dt>
                <dd className="font-medium text-slate-900">{stats.classes}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Active stations</dt>
                <dd className="font-medium text-slate-900">{stats.activeStations}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>

      <div className="mt-4">
        <Alert tone="info" title="Biometric processing is opt-in">
          Facial recognition only runs when the school has enabled it with a recorded approval
          reference, lawful basis, DPIA and consent. It never records attendance automatically:
          staff must confirm each candidate. Manual attendance remains the fallback.
        </Alert>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: typeof Users;
  tone: 'blue' | 'green' | 'amber' | 'slate';
}) {
  const tones: Record<typeof tone, string> = {
    blue: 'bg-blue-50 text-blue-600',
    green: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    slate: 'bg-slate-100 text-slate-600',
  };
  return (
    <Card className="flex items-center gap-3">
      <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tones[tone]}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="text-2xl font-semibold text-slate-900">{value}</p>
      </div>
    </Card>
  );
}
