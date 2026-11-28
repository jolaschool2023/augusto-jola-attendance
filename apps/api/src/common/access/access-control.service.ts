import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { PRIVILEGED_ROLES, ROLE_CODES } from '../auth/permissions';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AccessControlService {
  constructor(private readonly prisma: PrismaService) {}

  isPrivileged(user: AuthUser): boolean {
    return user.roles.some((role) => PRIVILEGED_ROLES.includes(role));
  }

  isTeacher(user: AuthUser): boolean {
    return user.roles.includes(ROLE_CODES.TEACHER);
  }

  isParent(user: AuthUser): boolean {
    return user.roles.includes(ROLE_CODES.PARENT);
  }

  async assignedClassIds(user: AuthUser): Promise<string[]> {
    if (!user.participantId) return [];
    const assignments = await this.prisma.teacherAssignment.findMany({
      where: { participantId: user.participantId },
      select: { classId: true },
    });
    return assignments.map((assignment) => assignment.classId);
  }

  async participantScope(user: AuthUser): Promise<Prisma.ParticipantWhereInput> {
    if (this.isPrivileged(user)) return {};
    if (this.isTeacher(user)) {
      const classIds = await this.assignedClassIds(user);
      return {
        OR: [
          ...(user.participantId ? [{ id: user.participantId }] : []),
          ...(classIds.length > 0
            ? [{ type: 'STUDENT' as const, studentProfile: { classId: { in: classIds } } }]
            : []),
        ],
      };
    }
    if (this.isParent(user)) {
      return { guardianLinks: { some: { parentUserId: user.userId } } };
    }
    return { id: '__no_access__' };
  }

  async attendanceScope(
    user: AuthUser,
    extra: Prisma.AttendanceRecordWhereInput = {},
  ): Promise<Prisma.AttendanceRecordWhereInput> {
    if (this.isPrivileged(user)) return extra;
    const participant = await this.participantScope(user);
    return {
      AND: [extra, { participant }, { confirmationStatus: 'CONFIRMED' }],
    };
  }

  async canAccessParticipant(user: AuthUser, participantId: string): Promise<boolean> {
    if (this.isPrivileged(user)) return true;
    const scope = await this.participantScope(user);
    const count = await this.prisma.participant.count({
      where: { AND: [{ id: participantId }, scope] },
    });
    return count > 0;
  }

  async assertParticipantAccess(user: AuthUser, participantId: string): Promise<void> {
    if (!(await this.canAccessParticipant(user, participantId))) {
      throw new ForbiddenException('You do not have access to this participant');
    }
  }
}
