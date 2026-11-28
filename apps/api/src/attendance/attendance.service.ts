import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AttendanceEventType,
  AttendanceMethod,
  AttendancePolicy,
  AttendanceStatus,
  Participant,
  Prisma,
} from '@prisma/client';
import { AccessControlService } from '../common/access/access-control.service';
import type { AuthUser, VerificationTokenPayload } from '../common/auth/auth-user';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { SettingsService } from '../common/settings/settings.service';
import {
  dateOnlyFromString,
  localMinutesFor,
  parseLocalTimeToMinutes,
  schoolDateFor,
  schoolDateString,
} from '../common/time/school-time';
import { BiometricService } from '../biometric/biometric.service';
import type { VisionDecision } from '../biometric/vision.client';
import { PoliciesService } from '../policies/policies.service';
import { StationsService } from '../stations/stations.service';
import {
  AttendanceQueryDto,
  CorrectionDto,
  IdentifyDto,
  ManualAttendanceDto,
  VerifyAttendanceDto,
} from './dto/attendance.dto';

const VERIFICATION_TTL_SECONDS = 120;

const baseInclude = {
  participant: {
    select: {
      id: true,
      schoolId: true,
      firstName: true,
      lastName: true,
      type: true,
      status: true,
      studentProfile: {
        select: { classId: true, class: { select: { id: true, code: true, name: true } } },
      },
    },
  },
  station: { select: { id: true, code: true, name: true, location: true } },
  createdBy: { select: { id: true, email: true, firstName: true, lastName: true } },
  verifiedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
} satisfies Prisma.AttendanceRecordInclude;

const detailInclude = {
  ...baseInclude,
  corrections: {
    include: {
      correctedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
    },
    orderBy: { createdAt: 'desc' as const },
  },
} satisfies Prisma.AttendanceRecordInclude;

type AttendanceView = Prisma.AttendanceRecordGetPayload<{ include: typeof baseInclude }>;
type AttendanceDetail = Prisma.AttendanceRecordGetPayload<{ include: typeof detailInclude }>;

interface RecordEventInput {
  participant: Participant;
  eventType: AttendanceEventType;
  method: AttendanceMethod;
  policy: AttendancePolicy;
  stationId?: string | null;
  status?: AttendanceStatus;
  reason?: string;
  note?: string;
  createdByUserId: string;
  verifiedByUserId?: string | null;
  recognitionScore?: number | null;
  recognitionDecision?: string | null;
  now: Date;
  timezone: string;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessControlService,
    private readonly settings: SettingsService,
    private readonly policies: PoliciesService,
    private readonly stations: StationsService,
    private readonly biometric: BiometricService,
    private readonly audit: AuditService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async list(user: AuthUser, query: AttendanceQueryDto) {
    const extra: Prisma.AttendanceRecordWhereInput = {
      ...(query.date ? { schoolDate: this.parseDate(query.date, 'date') } : {}),
      ...(query.from || query.to
        ? {
            schoolDate: {
              ...(query.from ? { gte: this.parseDate(query.from, 'from') } : {}),
              ...(query.to ? { lte: this.parseDate(query.to, 'to') } : {}),
            },
          }
        : {}),
      ...(query.participantId ? { participantId: query.participantId } : {}),
      ...(query.classId ? { participant: { studentProfile: { classId: query.classId } } } : {}),
      ...(query.eventType ? { eventType: query.eventType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.stationId ? { stationId: query.stationId } : {}),
      ...(query.confirmationStatus ? { confirmationStatus: query.confirmationStatus } : {}),
    };

    const where = await this.access.attendanceScope(user, extra);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.attendanceRecord.findMany({
        where,
        include: baseInclude,
        orderBy: [{ occurredAt: 'desc' }],
        skip: query.skip,
        take: query.pageSize,
      }),
      this.prisma.attendanceRecord.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async get(id: string, user: AuthUser): Promise<AttendanceDetail> {
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id },
      include: detailInclude,
    });
    if (!record) throw new NotFoundException('Attendance record not found');
    await this.access.assertParticipantAccess(user, record.participantId);
    if (!this.access.isPrivileged(user) && record.confirmationStatus !== 'CONFIRMED') {
      throw new ForbiddenException('This attendance record is not confirmed');
    }
    return record;
  }

  async manual(user: AuthUser, dto: ManualAttendanceDto) {
    const participant = await this.prisma.participant.findUnique({
      where: { id: dto.participantId },
    });
    if (!participant) throw new NotFoundException('Participant not found');
    if (participant.status !== 'ACTIVE') {
      throw new BadRequestException('Attendance can only be recorded for active participants');
    }
    if (dto.status === 'ABSENT') {
      throw new BadRequestException(
        'Absence is derived from the school attendance policy, not recorded as an event',
      );
    }
    if (dto.stationId) await this.stations.requireActive(dto.stationId);

    const now = new Date();
    const timezone = await this.settings.getSchoolTimezone();
    const schoolDate = schoolDateFor(now, timezone);
    const policy = await this.policies.resolve(participant.type, schoolDate);
    const reason = dto.reason?.trim();
    if ((policy.requireReasonForManual || dto.status) && !reason) {
      throw new BadRequestException({
        code: 'REASON_REQUIRED',
        message: 'A documented reason is required for this manual attendance registration',
      });
    }

    const result = await this.recordEvent({
      participant,
      eventType: dto.eventType,
      method: 'MANUAL',
      policy,
      stationId: dto.stationId ?? null,
      status: dto.status,
      reason,
      note: dto.note,
      createdByUserId: user.userId,
      now,
      timezone,
    });
    return result;
  }

  async identify(user: AuthUser, dto: IdentifyDto) {
    await this.stations.requireActive(dto.stationId);
    const result = await this.biometric.identify(dto.imageBase64, user);
    await this.stations.touch(dto.stationId);

    if (result.decision === 'MATCH' && result.participantId) {
      const participant = await this.prisma.participant.findUnique({
        where: { id: result.participantId },
        select: {
          id: true,
          schoolId: true,
          firstName: true,
          lastName: true,
          type: true,
          studentProfile: { select: { class: { select: { id: true, code: true, name: true } } } },
        },
      });
      if (!participant) {
        return this.neutralResponse('NO_MATCH');
      }
      const verificationToken = await this.jwt.signAsync(
        {
          sub: user.userId,
          participantId: participant.id,
          stationId: dto.stationId,
          eventType: dto.eventType,
          score: result.score ?? 0,
          decision: result.decision,
          type: 'attendance-verification',
        },
        { secret: this.verificationSecret, expiresIn: VERIFICATION_TTL_SECONDS },
      );
      return {
        decision: 'MATCH',
        requiresConfirmation: true,
        expiresIn: VERIFICATION_TTL_SECONDS,
        verificationToken,
        score: result.score === null ? null : Number(result.score.toFixed(4)),
        candidate: {
          participantId: participant.id,
          schoolId: participant.schoolId,
          firstName: participant.firstName,
          lastName: participant.lastName,
          type: participant.type,
          className: participant.studentProfile?.class?.name ?? null,
        },
        message: 'Candidate identity found. Confirm before recording attendance.',
      };
    }

    return this.neutralResponse(result.decision);
  }

  async verify(user: AuthUser, dto: VerifyAttendanceDto) {
    await this.stations.requireActive(dto.stationId);
    let payload: VerificationTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<VerificationTokenPayload>(dto.verificationToken, {
        secret: this.verificationSecret,
      });
    } catch {
      throw new BadRequestException('Verification token is invalid or expired');
    }
    if (
      payload.type !== 'attendance-verification' ||
      payload.sub !== user.userId ||
      payload.stationId !== dto.stationId
    ) {
      throw new BadRequestException('Verification token does not match this station or operator');
    }

    const participant = await this.biometric.assertEligible(payload.participantId);
    const now = new Date();
    const timezone = await this.settings.getSchoolTimezone();
    const schoolDate = schoolDateFor(now, timezone);
    const policy = await this.policies.resolve(participant.type, schoolDate);

    const result = await this.recordEvent({
      participant,
      eventType: payload.eventType,
      method: 'CAMERA',
      policy,
      stationId: dto.stationId,
      createdByUserId: user.userId,
      verifiedByUserId: user.userId,
      recognitionScore: payload.score,
      recognitionDecision: payload.decision,
      now,
      timezone,
    });

    if (!result.duplicate) await this.biometric.markTemplateUsed(participant.id);
    return result;
  }

  async correct(id: string, user: AuthUser, dto: CorrectionDto) {
    const record = await this.prisma.attendanceRecord.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('Attendance record not found');
    await this.access.assertParticipantAccess(user, record.participantId);
    if (record.voidedAt) throw new ConflictException('Attendance record is already voided');
    if (dto.void !== true && dto.status === undefined && dto.note === undefined) {
      throw new BadRequestException('Specify a status, note, or void action');
    }

    const now = new Date();
    const before = {
      status: record.status,
      note: record.note,
      occurredAt: record.occurredAt.toISOString(),
      schoolDate: schoolDateString(record.schoolDate),
      eventType: record.eventType,
      method: record.method,
      confirmationStatus: record.confirmationStatus,
      voidedAt: null,
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      const after = {
        ...before,
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.note !== undefined ? { note: dto.note } : {}),
        ...(dto.void === true
          ? {
              voidedAt: now.toISOString(),
              voidedByUserId: user.userId,
              voidReason: dto.reason,
            }
          : {}),
      };

      const saved = await tx.attendanceRecord.update({
        where: { id },
        data: {
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.note !== undefined ? { note: dto.note } : {}),
          ...(dto.void === true
            ? {
                voidedAt: now,
                voidedByUserId: user.userId,
                voidReason: dto.reason,
                dedupeKey: null,
              }
            : {}),
        },
        include: detailInclude,
      });

      await tx.attendanceCorrection.create({
        data: {
          attendanceRecordId: id,
          correctedByUserId: user.userId,
          reason: dto.reason,
          before: before as Prisma.InputJsonValue,
          after: after as Prisma.InputJsonValue,
        },
      });

      await this.audit.record(
        {
          actorUserId: user.userId,
          action:
            dto.void === true
              ? AUDIT_ACTIONS.ATTENDANCE_VOIDED
              : AUDIT_ACTIONS.ATTENDANCE_CORRECTED,
          entityType: 'AttendanceRecord',
          entityId: id,
          reason: dto.reason,
          metadata: { before, after },
        },
        tx,
      );
      return saved;
    });

    return updated;
  }

  private async recordEvent(
    input: RecordEventInput,
  ): Promise<{ record: AttendanceView; duplicate: boolean }> {
    const schoolDate = schoolDateFor(input.now, input.timezone);
    const dedupeKey = input.policy.allowMultipleEntries
      ? null
      : `${input.participant.id}:${schoolDateString(schoolDate)}:${input.eventType}`;
    const status =
      input.status ??
      this.classifyStatus(input.eventType, input.policy, input.now, input.timezone);

    if (dedupeKey) {
      const existing = await this.prisma.attendanceRecord.findUnique({
        where: { dedupeKey },
        include: baseInclude,
      });
      if (existing) return { record: existing, duplicate: true };
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (input.policy.allowMultipleEntries) {
          await tx.$queryRaw`SELECT id FROM participants WHERE id = ${input.participant.id} FOR UPDATE`;
          const last = await tx.attendanceRecord.findFirst({
            where: {
              participantId: input.participant.id,
              schoolDate,
              voidedAt: null,
            },
            orderBy: { occurredAt: 'desc' },
          });
          if (last?.eventType === input.eventType) {
            throw new ConflictException({
              code: 'INVALID_EVENT_SEQUENCE',
              message: `The last recorded event is already ${input.eventType}`,
            });
          }
        }

        if (
          input.eventType === 'EXIT' &&
          input.policy.requireEntry &&
          !input.policy.allowExitWithoutEntry
        ) {
          const entry = await tx.attendanceRecord.findFirst({
            where: {
              participantId: input.participant.id,
              schoolDate,
              eventType: 'ENTRY',
              voidedAt: null,
            },
          });
          if (!entry) {
            throw new ConflictException({
              code: 'ENTRY_REQUIRED',
              message: 'An exit cannot be recorded before an entry under the configured policy',
            });
          }
        }

        const created = await tx.attendanceRecord.create({
          data: {
            participantId: input.participant.id,
            stationId: input.stationId ?? null,
            eventType: input.eventType,
            schoolDate,
            occurredAt: input.now,
            method: input.method,
            status,
            confirmationStatus: 'CONFIRMED',
            policyId: input.policy.id,
            createdByUserId: input.createdByUserId,
            verifiedByUserId: input.verifiedByUserId ?? null,
            note: input.note ?? null,
            reason: input.reason ?? null,
            dedupeKey,
            recognitionScore: input.recognitionScore ?? null,
            recognitionDecision: input.recognitionDecision ?? null,
          },
          include: baseInclude,
        });

        await this.audit.record(
          {
            actorUserId: input.createdByUserId,
            action: AUDIT_ACTIONS.ATTENDANCE_RECORDED,
            entityType: 'AttendanceRecord',
            entityId: created.id,
            reason: input.reason ?? null,
            metadata: {
              participantId: input.participant.id,
              eventType: input.eventType,
              method: input.method,
              stationId: input.stationId ?? null,
              schoolDate: schoolDateString(schoolDate),
              status,
            },
          },
          tx,
        );

        return { record: created, duplicate: false };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        dedupeKey
      ) {
        const existing = await this.prisma.attendanceRecord.findUnique({
          where: { dedupeKey },
          include: baseInclude,
        });
        if (existing) return { record: existing, duplicate: true };
      }
      throw error;
    }
  }

  private classifyStatus(
    eventType: AttendanceEventType,
    policy: AttendancePolicy,
    now: Date,
    timezone: string,
  ): AttendanceStatus {
    const minutes = localMinutesFor(now, timezone);
    if (eventType === 'ENTRY') {
      const lateAfter = parseLocalTimeToMinutes(policy.lateAfterLocal);
      return lateAfter !== null && minutes > lateAfter ? 'LATE' : 'PRESENT';
    }
    const earlyBefore = parseLocalTimeToMinutes(policy.earlyExitBeforeLocal);
    return earlyBefore !== null && minutes < earlyBefore ? 'EARLY_DEPARTURE' : 'PRESENT';
  }

  /**
   * Camera confirmation still passes through every policy and duplicate check.
   * The requested entry/exit action is bound into the verification token.
   */
  private neutralResponse(decision: VisionDecision) {
    const messages: Record<VisionDecision, string> = {
      MATCH: 'No attendance was recorded automatically.',
      NO_MATCH:
        'No reliable match was found. No attendance was recorded. Use manual attendance or ask staff for assistance.',
      UNCERTAIN:
        'The identification result is uncertain. No attendance was recorded. Use manual attendance or ask staff for assistance.',
      NO_FACE: 'No usable face was detected. No attendance was recorded. Use manual attendance.',
      MULTIPLE_FACES:
        'More than one face was detected. No attendance was recorded. Use manual attendance.',
      LOW_QUALITY:
        'The capture quality is insufficient. No attendance was recorded. Use manual attendance.',
    };
    return {
      decision,
      requiresConfirmation: false,
      message: messages[decision],
    };
  }

  private parseDate(value: string, field: string): Date {
    try {
      return dateOnlyFromString(value);
    } catch {
      throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
    }
  }

  private get verificationSecret(): string {
    return `${this.config.getOrThrow<string>('JWT_ACCESS_SECRET')}:attendance-verification`;
  }
}
