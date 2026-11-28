import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../common/auth/auth-user';
import { AccessControlService } from '../common/access/access-control.service';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { AssignTeacherDto, ClassesQueryDto, CreateClassDto, UpdateClassDto } from './dto/classes.dto';

const classInclude = {
  students: {
    include: {
      participant: { select: { id: true, schoolId: true, firstName: true, lastName: true, status: true } },
    },
  },
  teacherAssignments: {
    include: {
      participant: { select: { id: true, schoolId: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.SchoolClassInclude;

@Injectable()
export class ClassesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessControlService,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthUser, query: ClassesQueryDto) {
    const where: Prisma.SchoolClassWhereInput = {
      ...(query.search
        ? { OR: [{ code: { contains: query.search } }, { name: { contains: query.search } }] }
        : {}),
      ...(query.academicYear ? { academicYear: query.academicYear } : {}),
      ...(query.active !== undefined ? { active: query.active } : {}),
    };

    if (!this.access.isPrivileged(user)) {
      const classIds = await this.access.assignedClassIds(user);
      where.id = { in: classIds };
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.schoolClass.findMany({
        where,
        include: classInclude,
        orderBy: [{ academicYear: 'desc' }, { name: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      }),
      this.prisma.schoolClass.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async get(id: string, user: AuthUser) {
    const schoolClass = await this.prisma.schoolClass.findUnique({
      where: { id },
      include: classInclude,
    });
    if (!schoolClass) throw new NotFoundException('Class not found');
    if (!this.access.isPrivileged(user)) {
      const classIds = await this.access.assignedClassIds(user);
      if (!classIds.includes(id)) throw new ForbiddenException('You do not have access to this class');
    }
    return schoolClass;
  }

  async create(dto: CreateClassDto, user: AuthUser) {
    const code = dto.code.trim();
    const existing = await this.prisma.schoolClass.findUnique({ where: { code } });
    if (existing) throw new ConflictException('A class with this code already exists');
    const created = await this.prisma.$transaction(async (tx) => {
      const schoolClass = await tx.schoolClass.create({
        data: {
          code,
          name: dto.name.trim(),
          academicYear: dto.academicYear.trim(),
          level: dto.level ?? null,
          active: dto.active ?? true,
        },
        include: classInclude,
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.CLASS_CREATED,
          entityType: 'SchoolClass',
          entityId: schoolClass.id,
          metadata: { code, name: schoolClass.name },
        },
        tx,
      );
      return schoolClass;
    });
    return created;
  }

  async update(id: string, dto: UpdateClassDto, user: AuthUser) {
    const existing = await this.prisma.schoolClass.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Class not found');
    const updated = await this.prisma.$transaction(async (tx) => {
      const schoolClass = await tx.schoolClass.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.academicYear !== undefined ? { academicYear: dto.academicYear.trim() } : {}),
          ...(dto.level !== undefined ? { level: dto.level } : {}),
          ...(dto.active !== undefined ? { active: dto.active } : {}),
        },
        include: classInclude,
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.CLASS_UPDATED,
          entityType: 'SchoolClass',
          entityId: id,
          metadata: { changed: Object.keys(dto) },
        },
        tx,
      );
      return schoolClass;
    });
    return updated;
  }

  async assignTeacher(classId: string, dto: AssignTeacherDto, user: AuthUser) {
    const [schoolClass, teacher] = await Promise.all([
      this.prisma.schoolClass.findUnique({ where: { id: classId } }),
      this.prisma.participant.findUnique({ where: { id: dto.participantId } }),
    ]);
    if (!schoolClass) throw new NotFoundException('Class not found');
    if (!teacher || teacher.type !== 'TEACHER') {
      throw new BadRequestException('The selected participant is not a teacher');
    }
    const existing = await this.prisma.teacherAssignment.findUnique({
      where: { participantId_classId: { participantId: dto.participantId, classId } },
    });
    if (existing) throw new ConflictException('Teacher is already assigned to this class');
    await this.prisma.$transaction(async (tx) => {
      await tx.teacherAssignment.create({ data: { participantId: dto.participantId, classId } });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.CLASS_UPDATED,
          entityType: 'SchoolClass',
          entityId: classId,
          metadata: { teacherAssigned: dto.participantId },
        },
        tx,
      );
    });
    return { success: true };
  }

  async removeTeacher(classId: string, participantId: string, user: AuthUser) {
    const existing = await this.prisma.teacherAssignment.findUnique({
      where: { participantId_classId: { participantId, classId } },
    });
    if (!existing) throw new NotFoundException('Teacher assignment not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.teacherAssignment.delete({
        where: { participantId_classId: { participantId, classId } },
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.CLASS_UPDATED,
          entityType: 'SchoolClass',
          entityId: classId,
          metadata: { teacherRemoved: participantId },
        },
        tx,
      );
    });
    return { success: true };
  }
}
