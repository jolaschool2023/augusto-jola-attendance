import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { AccessControlService } from '../common/access/access-control.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { SettingsService } from '../common/settings/settings.service';
import { dateOnlyFromString, schoolDateFor } from '../common/time/school-time';
import {
  CreateParticipantDto,
  GuardianLinkDto,
  ParticipantsQueryDto,
  UpdateParticipantDto,
} from './dto/participants.dto';

const participantInclude = {
  studentProfile: { include: { class: true } },
  teacherProfile: true,
  teacherAssignments: { include: { class: true } },
  biometricAuthorization: {
    select: {
      id: true,
      status: true,
      lawfulBasis: true,
      guardianConsentRequired: true,
      guardianConsentObtained: true,
      validFrom: true,
      validUntil: true,
      withdrawnAt: true,
      updatedAt: true,
    },
  },
  guardianLinks: {
    include: {
      parentUser: { select: { id: true, email: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.ParticipantInclude;

type ParticipantWithRelations = Prisma.ParticipantGetPayload<{ include: typeof participantInclude }>;

@Injectable()
export class ParticipantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessControlService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthUser, query: ParticipantsQueryDto) {
    const scope = await this.access.participantScope(user);
    const where: Prisma.ParticipantWhereInput = {
      AND: [
        scope,
        {
          ...(query.type ? { type: query.type } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(query.classId ? { studentProfile: { classId: query.classId } } : {}),
          ...(query.search
            ? {
                OR: [
                  { schoolId: { contains: query.search } },
                  { firstName: { contains: query.search } },
                  { lastName: { contains: query.search } },
                ],
              }
            : {}),
        },
      ],
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.participant.findMany({
        where,
        include: participantInclude,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      }),
      this.prisma.participant.count({ where }),
    ]);

    return {
      items: items.map((participant) => this.toView(participant, user)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async get(id: string, user: AuthUser) {
    const participant = await this.prisma.participant.findUnique({
      where: { id },
      include: participantInclude,
    });
    if (!participant) throw new NotFoundException('Participant not found');
    await this.access.assertParticipantAccess(user, id);
    return this.toView(participant, user);
  }

  async create(dto: CreateParticipantDto, user: AuthUser) {
    const schoolId = dto.schoolId.trim();
    const duplicate = await this.prisma.participant.findUnique({ where: { schoolId } });
    if (duplicate) throw new ConflictException('A participant with this school ID already exists');

    if (dto.type === 'STUDENT') {
      if (dto.classIds?.length) throw new BadRequestException('Students have one class, not classIds');
      if (dto.classId) await this.assertClassExists(dto.classId);
    } else {
      if (dto.classId) throw new BadRequestException('Teachers are assigned classes via classIds');
      await this.assertClassesExist(dto.classIds ?? []);
    }

    const timezone = await this.settings.getSchoolTimezone();
    const registrationDate = schoolDateFor(new Date(), timezone);

    const participant = await this.prisma.$transaction(async (tx) => {
      const created = await tx.participant.create({
        data: {
          schoolId,
          type: dto.type,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          dateOfBirth: this.parseOptionalDate(dto.dateOfBirth, 'dateOfBirth'),
          email: dto.email?.trim().toLowerCase() ?? null,
          phone: dto.phone?.trim() ?? null,
          status: dto.status ?? 'ACTIVE',
          notes: dto.notes ?? null,
          registrationDate,
          ...(dto.type === 'STUDENT'
            ? {
                studentProfile: {
                  create: {
                    ...(dto.classId ? { class: { connect: { id: dto.classId } } } : {}),
                    enrollmentStatus: dto.enrollmentStatus ?? 'ENROLLED',
                    admissionDate: this.parseOptionalDate(dto.admissionDate, 'admissionDate'),
                  },
                },
              }
            : {
                teacherProfile: {
                  create: {
                    employmentStatus: dto.employmentStatus ?? 'ACTIVE',
                    hiredAt: this.parseOptionalDate(dto.hiredAt, 'hiredAt'),
                    title: dto.title ?? null,
                  },
                },
              }),
        },
      });

      if (dto.type === 'TEACHER' && dto.classIds?.length) {
        await tx.teacherAssignment.createMany({
          data: dto.classIds.map((classId) => ({ participantId: created.id, classId })),
          skipDuplicates: true,
        });
      }

      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.PARTICIPANT_CREATED,
          entityType: 'Participant',
          entityId: created.id,
          metadata: { schoolId, type: dto.type },
        },
        tx,
      );

      return tx.participant.findUniqueOrThrow({ where: { id: created.id }, include: participantInclude });
    });

    return this.toView(participant, user);
  }

  async update(id: string, dto: UpdateParticipantDto, user: AuthUser) {
    const existing = await this.prisma.participant.findUnique({
      where: { id },
      include: { studentProfile: true, teacherProfile: true },
    });
    if (!existing) throw new NotFoundException('Participant not found');

    if (existing.type === 'STUDENT' && dto.classIds?.length) {
      throw new BadRequestException('Students have one class, not classIds');
    }
    if (existing.type === 'TEACHER' && dto.classId !== undefined) {
      throw new BadRequestException('Teachers are assigned classes via classIds');
    }
    if (dto.classId) await this.assertClassExists(dto.classId);
    if (dto.classIds) await this.assertClassesExist(dto.classIds);

    const participant = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.participant.update({
        where: { id },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
          ...(dto.dateOfBirth !== undefined
            ? { dateOfBirth: this.parseOptionalDate(dto.dateOfBirth, 'dateOfBirth') }
            : {}),
          ...(dto.email !== undefined ? { email: dto.email?.trim().toLowerCase() ?? null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone?.trim() ?? null } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(existing.type === 'STUDENT' &&
          (dto.classId !== undefined ||
            dto.enrollmentStatus !== undefined ||
            dto.admissionDate !== undefined)
            ? {
                studentProfile: {
                  update: {
                    ...(dto.classId === null
                      ? { class: { disconnect: true } }
                      : dto.classId
                        ? { class: { connect: { id: dto.classId } } }
                        : {}),
                    ...(dto.enrollmentStatus !== undefined
                      ? { enrollmentStatus: dto.enrollmentStatus }
                      : {}),
                    ...(dto.admissionDate !== undefined
                      ? { admissionDate: this.parseOptionalDate(dto.admissionDate, 'admissionDate') }
                      : {}),
                  },
                },
              }
            : {}),
          ...(existing.type === 'TEACHER' &&
          (dto.employmentStatus !== undefined || dto.hiredAt !== undefined || dto.title !== undefined)
            ? {
                teacherProfile: {
                  update: {
                    ...(dto.employmentStatus !== undefined
                      ? { employmentStatus: dto.employmentStatus }
                      : {}),
                    ...(dto.hiredAt !== undefined
                      ? { hiredAt: this.parseOptionalDate(dto.hiredAt, 'hiredAt') }
                      : {}),
                    ...(dto.title !== undefined ? { title: dto.title } : {}),
                  },
                },
              }
            : {}),
        },
      });

      if (existing.type === 'TEACHER' && dto.classIds !== undefined) {
        await tx.teacherAssignment.deleteMany({ where: { participantId: id } });
        if (dto.classIds.length > 0) {
          await tx.teacherAssignment.createMany({
            data: dto.classIds.map((classId) => ({ participantId: id, classId })),
            skipDuplicates: true,
          });
        }
      }

      if (dto.status !== undefined && dto.status !== 'ACTIVE') {
        await tx.biometricTemplate.updateMany({
          where: { participantId: id, status: 'ACTIVE' },
          data: { status: 'SUSPENDED' },
        });
      }

      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.PARTICIPANT_UPDATED,
          entityType: 'Participant',
          entityId: id,
          metadata: {
            before: { status: existing.status, classId: existing.studentProfile?.classId ?? null },
            after: { status: updated.status, changed: Object.keys(dto) },
          },
        },
        tx,
      );

      return tx.participant.findUniqueOrThrow({ where: { id }, include: participantInclude });
    });

    return this.toView(participant, user);
  }

  async addGuardian(participantId: string, dto: GuardianLinkDto, user: AuthUser) {
    const participant = await this.prisma.participant.findUnique({ where: { id: participantId } });
    if (!participant) throw new NotFoundException('Participant not found');
    if (participant.type !== 'STUDENT') {
      throw new BadRequestException('Guardian links are only supported for students');
    }
    const parent = await this.prisma.user.findUnique({
      where: { id: dto.parentUserId },
      include: { roles: { include: { role: true } } },
    });
    if (!parent) throw new BadRequestException('Parent user not found');
    if (!parent.roles.some((entry) => entry.role.code === 'PARENT')) {
      throw new BadRequestException('The selected user does not have the PARENT role');
    }
    const existing = await this.prisma.guardianLink.findUnique({
      where: { parentUserId_participantId: { parentUserId: dto.parentUserId, participantId } },
    });
    if (existing) throw new ConflictException('This guardian is already linked to the student');

    const link = await this.prisma.$transaction(async (tx) => {
      const created = await tx.guardianLink.create({
        data: {
          participantId,
          parentUserId: dto.parentUserId,
          relationship: dto.relationship,
          isPrimary: dto.isPrimary ?? false,
          canReceiveNotifications: dto.canReceiveNotifications ?? false,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.PARTICIPANT_UPDATED,
          entityType: 'Participant',
          entityId: participantId,
          metadata: { guardianLinkAdded: created.id },
        },
        tx,
      );
      return created;
    });
    return link;
  }

  async removeGuardian(participantId: string, linkId: string, user: AuthUser) {
    const link = await this.prisma.guardianLink.findUnique({ where: { id: linkId } });
    if (!link || link.participantId !== participantId) {
      throw new NotFoundException('Guardian link not found');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.guardianLink.delete({ where: { id: linkId } });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.PARTICIPANT_UPDATED,
          entityType: 'Participant',
          entityId: participantId,
          metadata: { guardianLinkRemoved: linkId },
        },
        tx,
      );
    });
    return { success: true };
  }

  private parseOptionalDate(value: string | undefined, field: string): Date | undefined {
    if (value === undefined) return undefined;
    try {
      return dateOnlyFromString(value);
    } catch {
      throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
    }
  }

  private async assertClassExists(classId: string): Promise<void> {
    const count = await this.prisma.schoolClass.count({ where: { id: classId } });
    if (count === 0) throw new BadRequestException('Class not found');
  }

  private async assertClassesExist(classIds: string[]): Promise<void> {
    if (classIds.length === 0) return;
    const count = await this.prisma.schoolClass.count({ where: { id: { in: classIds } } });
    if (count !== new Set(classIds).size) {
      throw new BadRequestException('One or more classes were not found');
    }
  }

  private toView(participant: ParticipantWithRelations, user: AuthUser) {
    const canSeeBiometric = user.permissions.includes(PERMISSIONS.BIOMETRIC_READ);
    const canSeeGuardians = user.permissions.includes(PERMISSIONS.PARTICIPANTS_MANAGE);
    const { biometricAuthorization, guardianLinks, ...rest } = participant;
    return {
      ...rest,
      ...(canSeeBiometric ? { biometricAuthorization } : {}),
      ...(canSeeGuardians ? { guardianLinks } : {}),
    };
  }
}
