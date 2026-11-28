import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../src/common/auth/auth-user';
import { ReportsService } from '../src/reports/reports.service';

const user: AuthUser = {
  userId: 'user-1',
  email: 'admin@jola.school',
  roles: ['SYSTEM_ADMIN'],
  permissions: ['reports:read', 'reports:export'],
  participantId: null,
};

const policies = [
  { id: 'policy-1', participantType: 'STUDENT', lateAfterLocal: '08:15', active: true },
  { id: 'policy-none', participantType: 'STUDENT', lateAfterLocal: null, active: false },
];

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'record-1',
    participantId: 'participant-1',
    eventType: 'ENTRY',
    schoolDate: new Date('2026-11-20T00:00:00.000Z'),
    // 06:30 UTC = 09:30 in Africa/Nairobi.
    occurredAt: new Date('2026-11-20T06:30:00.000Z'),
    status: 'LATE',
    method: 'MANUAL',
    policyId: 'policy-1',
    voidedAt: null,
    participant: {
      id: 'participant-1',
      schoolId: 'JLS-2026-0001',
      firstName: 'Amina',
      lastName: 'Diallo',
      type: 'STUDENT',
      studentProfile: {
        classId: 'class-1',
        class: { code: 'G1-A', name: 'Grade 1 — A' },
      },
    },
    station: { code: 'MAIN-GATE', name: 'Main gate' },
    createdBy: { firstName: 'Grace', lastName: 'Njoroge' },
    verifiedBy: null,
    _count: { corrections: 0 },
    ...overrides,
  };
}

function build(rows: ReturnType<typeof makeRow>[]) {
  const prisma = {
    attendanceRecord: { findMany: jest.fn().mockResolvedValue(rows) },
    attendancePolicy: { findMany: jest.fn().mockResolvedValue(policies) },
  };
  const access = {
    attendanceScope: jest.fn(async (_user: AuthUser, extra: object) => extra),
    participantScope: jest.fn().mockResolvedValue({}),
    isPrivileged: jest.fn().mockReturnValue(true),
    assignedClassIds: jest.fn().mockResolvedValue([]),
  };
  const settings = {
    getSchoolTimezone: jest.fn().mockResolvedValue('Africa/Nairobi'),
    getString: jest.fn().mockResolvedValue('JOLA School'),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new ReportsService(
    prisma as never,
    access as never,
    settings as never,
    audit as never,
  );
  return { service, prisma, audit };
}

describe('ReportsService arrival report', () => {
  it('computes minutes late from the policy attached to each entry', async () => {
    const { service } = build([makeRow()]);
    const report = await service.arrivalsReport(user, { format: 'json' });

    expect(report).not.toHaveProperty('contentType');
    const json = report as { rows: Array<{ entryTime: string; expectedTime: string; lateMinutes: number }>; summary: Record<string, number> };
    expect(json.rows[0].entryTime).toBe('09:30:00');
    expect(json.rows[0].expectedTime).toBe('08:15');
    expect(json.rows[0].lateMinutes).toBe(75);
    expect(json.summary).toMatchObject({ totalEntries: 1, late: 1, onTime: 0, maxLateMinutes: 75 });
  });

  it('falls back to the active policy when a record has no policy', async () => {
    const { service } = build([
      makeRow({ id: 'record-2', policyId: null, occurredAt: new Date('2026-11-20T05:00:00.000Z') }),
    ]);
    const report = (await service.arrivalsReport(user, { format: 'json' })) as {
      rows: Array<{ expectedTime: string; lateMinutes: number }>;
      summary: Record<string, number>;
    };

    expect(report.rows[0].expectedTime).toBe('08:15');
    expect(report.rows[0].lateMinutes).toBe(0);
    expect(report.summary.onTime).toBe(1);
  });

  it('leaves minutes late empty when no threshold is configured', async () => {
    const { service } = build([makeRow({ policyId: 'policy-none' })]);
    const report = (await service.arrivalsReport(user, { format: 'json' })) as {
      rows: Array<{ expectedTime: string | null; lateMinutes: number | null }>;
      summary: Record<string, number>;
    };

    expect(report.rows[0].expectedTime).toBeNull();
    expect(report.rows[0].lateMinutes).toBeNull();
    expect(report.summary.withoutPolicy).toBe(1);
  });

  it('onlyLate narrows the rows without changing the summary', async () => {
    const { service } = build([
      makeRow({ id: 'late' }),
      makeRow({
        id: 'on-time',
        occurredAt: new Date('2026-11-20T05:00:00.000Z'),
        status: 'PRESENT',
      }),
    ]);
    const report = (await service.arrivalsReport(user, { format: 'json', onlyLate: true })) as {
      rows: Array<{ id?: string; lateMinutes: number }>;
      summary: Record<string, number>;
    };

    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].lateMinutes).toBe(75);
    expect(report.summary).toMatchObject({ totalEntries: 2, late: 1, onTime: 1 });
  });

  it('exports a CSV with the tardiness columns and audits the export', async () => {
    const { service, audit } = build([makeRow()]);
    const result = (await service.arrivalsReport(user, { format: 'csv' })) as {
      contentType: string;
      filename: string;
      body: string;
    };

    expect(result.contentType).toContain('text/csv');
    expect(result.body).toContain('Minutes late');
    expect(result.body).toContain('75');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: 'ArrivalsReport' }),
    );
  });

  it('refuses CSV export without the export permission', async () => {
    const { service } = build([makeRow()]);
    await expect(
      service.arrivalsReport(
        { ...user, permissions: ['reports:read'] },
        { format: 'csv' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('adds expected time and minutes late to the attendance report', async () => {
    const { service } = build([makeRow()]);
    const report = (await service.attendanceReport(user, { format: 'json' })) as {
      rows: Array<{ expectedTime: string; lateMinutes: number }>;
    };

    expect(report.rows[0].expectedTime).toBe('08:15');
    expect(report.rows[0].lateMinutes).toBe(75);
  });
});
