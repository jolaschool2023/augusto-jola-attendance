import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import type { AuthUser } from '../common/auth/auth-user';
import { ROLE_CODES } from '../common/auth/permissions';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import {
  AdminResetPasswordDto,
  CreateUserDto,
  SetRolesDto,
  UpdateUserDto,
  UsersQueryDto,
} from './dto/users.dto';

const userInclude = {
  roles: { include: { role: true } },
  participant: { select: { id: true, schoolId: true, firstName: true, lastName: true, type: true } },
} satisfies Prisma.UserInclude;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  async list(query: UsersQueryDto) {
    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { email: { contains: query.search } },
              { firstName: { contains: query.search } },
              { lastName: { contains: query.search } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: userInclude,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      items: items.map((user) => this.toView(user)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async roles() {
    return this.prisma.role.findMany({
      select: { code: true, name: true, description: true },
      orderBy: { name: 'asc' },
    });
  }

  async create(dto: CreateUserDto, actor: AuthUser) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('A user with this email already exists');
    const roles = await this.resolveRoles(dto.roleCodes);
    await this.validateParticipantLink(dto.participantId);

    const passwordHash = await this.passwords.hash(dto.password);
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          passwordHash,
          mustChangePassword: true,
          participantId: dto.participantId ?? null,
          roles: { create: roles.map((role) => ({ roleId: role.id })) },
        },
        include: userInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.userId,
          action: AUDIT_ACTIONS.USER_CREATED,
          entityType: 'User',
          entityId: created.id,
          metadata: { email, roleCodes: roles.map((role) => role.code) },
        },
        tx,
      );
      return created;
    });
    return this.toView(user);
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('User not found');
    if (id === actor.userId && dto.status && dto.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('You cannot disable your own account');
    }
    if (dto.participantId !== undefined) await this.validateParticipantLink(dto.participantId);

    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.participantId !== undefined ? { participantId: dto.participantId } : {}),
        },
        include: userInclude,
      });
      await this.audit.record(
        {
          actorUserId: actor.userId,
          action: AUDIT_ACTIONS.USER_UPDATED,
          entityType: 'User',
          entityId: id,
          metadata: {
            before: { status: existing.status, participantId: existing.participantId },
            after: { status: updated.status, participantId: updated.participantId },
          },
        },
        tx,
      );
      return updated;
    });
    return this.toView(user);
  }

  async setRoles(id: string, dto: SetRolesDto, actor: AuthUser) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { roles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    const roles = await this.resolveRoles(dto.roleCodes);

    const currentlySystemAdmin = user.roles.some(
      (entry) => entry.role.code === ROLE_CODES.SYSTEM_ADMIN,
    );
    const willBeSystemAdmin = roles.some((role) => role.code === ROLE_CODES.SYSTEM_ADMIN);
    if (currentlySystemAdmin && !willBeSystemAdmin) {
      const remaining = await this.prisma.user.count({
        where: {
          id: { not: id },
          status: UserStatus.ACTIVE,
          roles: { some: { role: { code: ROLE_CODES.SYSTEM_ADMIN } } },
        },
      });
      if (remaining === 0) {
        throw new BadRequestException('At least one active system administrator is required');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.createMany({
        data: roles.map((role) => ({ userId: id, roleId: role.id })),
      });
      await this.audit.record(
        {
          actorUserId: actor.userId,
          action: AUDIT_ACTIONS.USER_ROLES_CHANGED,
          entityType: 'User',
          entityId: id,
          metadata: {
            before: user.roles.map((entry) => entry.role.code),
            after: roles.map((role) => role.code),
          },
        },
        tx,
      );
    });
    const refreshed = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      include: userInclude,
    });
    return this.toView(refreshed);
  }

  async resetPassword(id: string, dto: AdminResetPasswordDto, actor: AuthUser) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    const passwordHash = await this.passwords.hash(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true, failedLoginAttempts: 0, lockedUntil: null },
      });
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          actorUserId: actor.userId,
          action: AUDIT_ACTIONS.PASSWORD_CHANGED_BY_ADMIN,
          entityType: 'User',
          entityId: id,
        },
        tx,
      );
    });
    return { success: true };
  }

  private async resolveRoles(codes: string[]) {
    const unique = Array.from(new Set(codes));
    const roles = await this.prisma.role.findMany({ where: { code: { in: unique } } });
    if (roles.length !== unique.length) {
      const found = new Set(roles.map((role) => role.code));
      throw new BadRequestException(
        `Unknown roles: ${unique.filter((code) => !found.has(code)).join(', ')}`,
      );
    }
    return roles;
  }

  private async validateParticipantLink(participantId?: string | null): Promise<void> {
    if (!participantId) return;
    const participant = await this.prisma.participant.findUnique({ where: { id: participantId } });
    if (!participant) throw new BadRequestException('Linked participant does not exist');
    if (participant.type !== 'TEACHER') {
      throw new BadRequestException('User accounts can only be linked to teacher participants');
    }
    const linked = await this.prisma.user.findUnique({ where: { participantId } });
    if (linked) throw new ConflictException('This participant is already linked to another user');
  }

  private toView(user: Prisma.UserGetPayload<{ include: typeof userInclude }>) {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      mustChangePassword: user.mustChangePassword,
      lastLoginAt: user.lastLoginAt,
      roles: user.roles.map((entry) => entry.role.code),
      participant: user.participant,
      createdAt: user.createdAt,
    };
  }
}
