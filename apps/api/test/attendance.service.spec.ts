import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import type { AttendancePolicy, Participant } from '@prisma/client';
import { AttendanceService } from '../src/attendance/attendance.service';
import type { AuthUser } from '../src/common/auth/auth-user';
import type { AccessControlService } from '../src/common/access/access-control.service';
import type { AuditService } from '../src/common/audit/audit.service';
import type { PrismaService } from '../src/common/prisma/prisma.service';
import type { SettingsService } from '../src/common/settings/settings.service';
import type { BiometricService } from '../src/biometric/biometric.service';
import type { PoliciesService } from '../src/policies/policies.service';
import type { StationsService } from '../src/stations/stations.service';

const user: AuthUser = {
  userId: 'user-1',
  email: 'staff@jola.school',
  roles: ['ATTENDANCE_STAFF'],
  permissions: [],
  participantId: null,
};

const participant = {
  id: 'participant-1',
  schoolId: 'JLS-0001',
  type: 'STUDENT',
  firstName: 'Amina',
  lastName: 'Diallo',
  status: 'ACTIVE',
} as Participant;

const policy = {
  id: 'policy-1',
  code: 'STUDENT-DEFAULT',
  name: 'Student default',
  participantType: 'STUDENT',
  requireEntry: true,
  requireExit: true,
  allowMultipleEntries: false,
  allowExitWithoutEntry: false,
  requireReasonForManual: true,
  lateAfterLocal: '08:15',
  earlyExitBeforeLocal: '14:30',
  active: true,
  effectiveFrom: null,
  effectiveTo: null,
  createdAt: new Date(),
  updatedAt: new Date(),
} as AttendancePolicy;

const record = {
  id: 'record-1',
  participantId: participant.id,
  eventType: 'ENTRY',
  schoolDate: new Date('2026-11-16T00:00:00.000Z'),
  occurredAt: new Date('2026-11-16T08:00:00.000Z'),
  method: 'MANUAL',
  status: 'PRESENT',
  confirmationStatus: 'CONFIRMED',
  note: null,
  voidedAt: null,
  participant: {},
  station: null,
  createdBy: null,
  verifiedBy: null,
};

function build(overrides: {
  policy?: Partial<AttendancePolicy>;
  participant?: Partial<Participant>;
} = {}) {
  const tx = {
    $queryRaw: jest.fn(),
    attendanceRecord: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }) => ({ ...record, ...data })),
      update: jest.fn(),
    },
    attendanceCorrection: { create: jest.fn().mockResolvedValue({}) },
  };

  const prisma = {
    participant: { findUnique: jest.fn().mockResolvedValue({ ...participant, ...overrides.participant }) },
    attendanceRecord: {
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn(),
    },
    $transaction: jest.fn().mockImplementation(async (callback) => callback(tx)),
  };

  const access = {
    assertParticipantAccess: jest.fn().mockResolvedValue(undefined),
    attendanceScope: jest.fn(),
    isPrivileged: jest.fn().mockReturnValue(true),
  };
  const settings = {
    getSchoolTimezone: jest.fn().mockResolvedValue('UTC'),
    getRecognitionConfig: jest.fn().mockResolvedValue({ threshold: 0.45, margin: 0.05 }),
  };
  const policies = {
    resolve: jest.fn().mockResolvedValue({ ...policy, ...overrides.policy }),
  };
  const stations = {
    requireActive: jest.fn().mockResolvedValue(undefined),
    touch: jest.fn().mockResolvedValue(undefined),
  };
  const biometric = {
    identify: jest.fn(),
    assertEligible: jest.fn().mockResolvedValue(participant),
    markTemplateUsed: jest.fn().mockResolvedValue(undefined),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const jwt = {
    signAsync: jest.fn().mockResolvedValue('signed-verification-token'),
    verifyAsync: jest.fn(),
  };
  const config = {
    getOrThrow: jest.fn().mockReturnValue('x'.repeat(32)),
  };

  const service = new AttendanceService(
    prisma as unknown as PrismaService,
    access as unknown as AccessControlService,
    settings as unknown as SettingsService,
    policies as unknown as PoliciesService,
    stations as unknown as StationsService,
    biometric as unknown as BiometricService,
    audit as unknown as AuditService,
    jwt as unknown as JwtService,
    config as unknown as ConfigService,
  );

  return { service, prisma, tx, access, settings, policies, stations, biometric, audit, jwt };
}

describe('AttendanceService', () => {
  it('rejects recording ABSENT as an attendance event', async () => {
    const { service } = build();
    await expect(
      service.manual(user, { participantId: participant.id, eventType: 'ENTRY', status: 'ABSENT' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires a documented reason when the policy demands it', async () => {
    const { service } = build();
    await expect(
      service.manual(user, { participantId: participant.id, eventType: 'ENTRY' }),
    ).rejects.toMatchObject({ response: { code: 'REASON_REQUIRED' } });
  });

  it('uses the server timestamp for manual attendance', async () => {
    const { service, tx } = build({ policy: { requireReasonForManual: false } });
    const before = Date.now();
    const result = await service.manual(user, {
      participantId: participant.id,
      eventType: 'ENTRY',
    });
    const after = Date.now();

    expect(result.duplicate).toBe(false);
    const created = tx.attendanceRecord.create.mock.calls[0][0].data;
    expect(created.occurredAt).toBeInstanceOf(Date);
    expect(created.occurredAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(created.occurredAt.getTime()).toBeLessThanOrEqual(after);
    expect(created.method).toBe('MANUAL');
    expect(created.createdByUserId).toBe(user.userId);
  });

  it('returns the existing record instead of creating a duplicate', async () => {
    const { service, prisma, tx } = build({ policy: { requireReasonForManual: false } });
    prisma.attendanceRecord.findUnique.mockResolvedValue(record);

    const result = await service.manual(user, {
      participantId: participant.id,
      eventType: 'ENTRY',
    });

    expect(result.duplicate).toBe(true);
    expect(result.record.id).toBe(record.id);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.attendanceRecord.create).not.toHaveBeenCalled();
  });

  it('blocks an exit before an entry when the policy requires entry first', async () => {
    const { service, tx } = build({ policy: { requireReasonForManual: false } });
    tx.attendanceRecord.findFirst.mockResolvedValue(null);

    await expect(
      service.manual(user, { participantId: participant.id, eventType: 'EXIT' }),
    ).rejects.toMatchObject({ response: { code: 'ENTRY_REQUIRED' } });
    expect(tx.attendanceRecord.create).not.toHaveBeenCalled();
  });

  it('preserves original values and clears the dedupe key when voiding', async () => {
    const { service, prisma, tx, access } = build();
    const existing = {
      ...record,
      note: 'Original note',
      reason: 'Original reason',
    };
    prisma.attendanceRecord.findUnique.mockResolvedValue(existing);
    tx.attendanceRecord.update.mockResolvedValue({ ...existing, voidedAt: new Date() });

    await service.correct(existing.id, user, { reason: 'Recorded in error', void: true });

    const update = tx.attendanceRecord.update.mock.calls[0][0];
    expect(update.data.dedupeKey).toBeNull();
    expect(update.data.voidedAt).toBeInstanceOf(Date);
    const correction = tx.attendanceCorrection.create.mock.calls[0][0].data;
    expect(correction.before.status).toBe('PRESENT');
    expect(correction.before.occurredAt).toBe(existing.occurredAt.toISOString());
    expect(correction.after.voidedAt).toBeTruthy();
    expect(access.assertParticipantAccess).toHaveBeenCalledWith(user, participant.id);
  });

  it('does not record attendance or issue a token for an uncertain identification', async () => {
    const { service, biometric, jwt } = build();
    biometric.identify.mockResolvedValue({
      decision: 'UNCERTAIN',
      participantId: null,
      score: 0.3,
      secondBestScore: 0.28,
      quality: 0.9,
    });

    const result = await service.identify(user, {
      stationId: 'station-1',
      eventType: 'ENTRY',
      imageBase64: 'x'.repeat(200),
    });

    expect(result).toMatchObject({ decision: 'UNCERTAIN', requiresConfirmation: false });
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });

  it('issues a short-lived verification token for a match but records nothing yet', async () => {
    const { service, biometric, jwt, tx } = build();
    biometric.identify.mockResolvedValue({
      decision: 'MATCH',
      participantId: participant.id,
      score: 0.91,
      secondBestScore: 0.4,
      quality: 0.95,
    });
    prismaParticipantLookup(service);

    const result = await service.identify(user, {
      stationId: 'station-1',
      eventType: 'ENTRY',
      imageBase64: 'x'.repeat(200),
    });

    expect(result.requiresConfirmation).toBe(true);
    if (!('verificationToken' in result)) throw new Error('Expected a verification token');
    expect(result.verificationToken).toBe('signed-verification-token');
    expect(jwt.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        participantId: participant.id,
        stationId: 'station-1',
        eventType: 'ENTRY',
        type: 'attendance-verification',
      }),
      expect.objectContaining({ expiresIn: 120 }),
    );
    expect(tx.attendanceRecord.create).not.toHaveBeenCalled();
  });

  it('rejects a verification token issued to another operator', async () => {
    const { service, jwt, tx } = build();
    jwt.verifyAsync.mockResolvedValue({
      type: 'attendance-verification',
      sub: 'someone-else',
      participantId: participant.id,
      stationId: 'station-1',
      eventType: 'ENTRY',
      score: 0.9,
      decision: 'MATCH',
    });

    await expect(
      service.verify(user, { stationId: 'station-1', verificationToken: 'token' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.attendanceRecord.create).not.toHaveBeenCalled();
  });

  it('rejects a correction with no status, note or void action', async () => {
    const { service, prisma } = build();
    prisma.attendanceRecord.findUnique.mockResolvedValue(record);
    await expect(
      service.correct(record.id, user, { reason: 'valid reason' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

function prismaParticipantLookup(service: AttendanceService) {
  // The identify path looks up the candidate summary through the same service's
  // prisma instance; tests replace the participant lookup with a rich view.
  const target = service as unknown as {
    prisma: { participant: { findUnique: jest.Mock } };
  };
  target.prisma.participant.findUnique.mockResolvedValue({
    id: participant.id,
    schoolId: participant.schoolId,
    firstName: participant.firstName,
    lastName: participant.lastName,
    type: participant.type,
    studentProfile: { class: { id: 'class-1', code: 'G1-A', name: 'Grade 1 — A' } },
  });
}
