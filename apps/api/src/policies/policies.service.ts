import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AttendancePolicy, ParticipantType } from '@prisma/client';
import type { AuthUser } from '../common/auth/auth-user';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { dateOnlyFromString } from '../common/time/school-time';
import { CreatePolicyDto, UpdatePolicyDto } from './dto/policies.dto';

@Injectable()
export class PoliciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<AttendancePolicy[]> {
    return this.prisma.attendancePolicy.findMany({
      orderBy: [{ participantType: 'asc' }, { name: 'asc' }],
    });
  }

  async create(dto: CreatePolicyDto, user: AuthUser): Promise<AttendancePolicy> {
    const code = dto.code.trim();
    const existing = await this.prisma.attendancePolicy.findUnique({ where: { code } });
    if (existing) throw new ConflictException('A policy with this code already exists');
    this.assertDateRange(dto.effectiveFrom, dto.effectiveTo);

    return this.prisma.$transaction(async (tx) => {
      const policy = await tx.attendancePolicy.create({
        data: {
          code,
          name: dto.name.trim(),
          participantType: dto.participantType,
          requireEntry: dto.requireEntry ?? true,
          requireExit: dto.requireExit ?? true,
          allowMultipleEntries: dto.allowMultipleEntries ?? false,
          allowExitWithoutEntry: dto.allowExitWithoutEntry ?? false,
          requireReasonForManual: dto.requireReasonForManual ?? true,
          lateAfterLocal: dto.lateAfterLocal ?? null,
          earlyExitBeforeLocal: dto.earlyExitBeforeLocal ?? null,
          active: dto.active ?? true,
          effectiveFrom: this.dateOrNull(dto.effectiveFrom, 'effectiveFrom'),
          effectiveTo: this.dateOrNull(dto.effectiveTo, 'effectiveTo'),
        },
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.POLICY_CREATED,
          entityType: 'AttendancePolicy',
          entityId: policy.id,
          metadata: { code, participantType: policy.participantType },
        },
        tx,
      );
      return policy;
    });
  }

  async update(id: string, dto: UpdatePolicyDto, user: AuthUser): Promise<AttendancePolicy> {
    const existing = await this.prisma.attendancePolicy.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Attendance policy not found');
    this.assertDateRange(dto.effectiveFrom, dto.effectiveTo);

    return this.prisma.$transaction(async (tx) => {
      const policy = await tx.attendancePolicy.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.requireEntry !== undefined ? { requireEntry: dto.requireEntry } : {}),
          ...(dto.requireExit !== undefined ? { requireExit: dto.requireExit } : {}),
          ...(dto.allowMultipleEntries !== undefined
            ? { allowMultipleEntries: dto.allowMultipleEntries }
            : {}),
          ...(dto.allowExitWithoutEntry !== undefined
            ? { allowExitWithoutEntry: dto.allowExitWithoutEntry }
            : {}),
          ...(dto.requireReasonForManual !== undefined
            ? { requireReasonForManual: dto.requireReasonForManual }
            : {}),
          ...(dto.lateAfterLocal !== undefined ? { lateAfterLocal: dto.lateAfterLocal } : {}),
          ...(dto.earlyExitBeforeLocal !== undefined
            ? { earlyExitBeforeLocal: dto.earlyExitBeforeLocal }
            : {}),
          ...(dto.active !== undefined ? { active: dto.active } : {}),
          ...(dto.effectiveFrom !== undefined
            ? { effectiveFrom: this.dateOrNull(dto.effectiveFrom, 'effectiveFrom') }
            : {}),
          ...(dto.effectiveTo !== undefined
            ? { effectiveTo: this.dateOrNull(dto.effectiveTo, 'effectiveTo') }
            : {}),
        },
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.POLICY_UPDATED,
          entityType: 'AttendancePolicy',
          entityId: id,
          metadata: { changed: Object.keys(dto) },
        },
        tx,
      );
      return policy;
    });
  }

  /**
   * Resolves the policy in force for a participant type and school date.
   * Throws instead of inventing a default policy.
   */
  async resolve(participantType: ParticipantType, schoolDate: Date): Promise<AttendancePolicy> {
    const policy = await this.prisma.attendancePolicy.findFirst({
      where: {
        participantType,
        active: true,
        AND: [
          { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: schoolDate } }] },
          { OR: [{ effectiveTo: null }, { effectiveTo: { gte: schoolDate } }] },
        ],
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
    if (!policy) {
      throw new ConflictException({
        code: 'ATTENDANCE_POLICY_NOT_CONFIGURED',
        message: `No active attendance policy is configured for ${participantType}. Configure one before recording attendance.`,
      });
    }
    return policy;
  }

  private assertDateRange(from?: string, to?: string): void {
    if (from && to && from > to) {
      throw new BadRequestException('effectiveFrom cannot be after effectiveTo');
    }
  }

  private dateOrNull(value: string | undefined, field: string): Date | null {
    if (value === undefined) return null;
    try {
      return dateOnlyFromString(value);
    } catch {
      throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
    }
  }
}
