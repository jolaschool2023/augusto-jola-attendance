import {
  Injectable,
  Logger,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User, UserStatus } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { AuditService } from '../common/audit/audit.service';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { PrismaService } from '../common/prisma/prisma.service';
import { parseDurationToMs } from '../common/time/school-time';
import { PasswordService } from './password.service';

type UserWithRoles = Prisma.UserGetPayload<{
  include: {
    roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } };
  };
}>;

export interface SafeUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  permissions: string[];
  participantId: string | null;
  mustChangePassword: boolean;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: SafeUser;
}

interface RequestContext {
  ip?: string;
  userAgent?: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  async login(email: string, password: string, context: RequestContext): Promise<AuthTokens> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: this.roleInclude,
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      await this.audit.record({
        action: AUDIT_ACTIONS.LOGIN_FAILED,
        entityType: 'User',
        metadata: { email: normalizedEmail, reason: 'unknown_or_inactive' },
        ip: context.ip,
        userAgent: context.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      await this.audit.record({
        actorUserId: user.id,
        action: AUDIT_ACTIONS.LOGIN_FAILED,
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'locked' },
        ip: context.ip,
        userAgent: context.userAgent,
      });
      throw new UnauthorizedException('Account is temporarily locked. Try again later.');
    }

    const valid = await this.passwords.verify(user.passwordHash, password);
    if (!valid) {
      await this.registerFailedAttempt(user);
      await this.audit.record({
        actorUserId: user.id,
        action: AUDIT_ACTIONS.LOGIN_FAILED,
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'bad_password' },
        ip: context.ip,
        userAgent: context.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now, failedLoginAttempts: 0, lockedUntil: null },
    });

    const tokens = await this.issueTokens(user, context);
    await this.audit.record({
      actorUserId: user.id,
      action: AUDIT_ACTIONS.LOGIN_SUCCEEDED,
      entityType: 'User',
      entityId: user.id,
      ip: context.ip,
      userAgent: context.userAgent,
    });
    return tokens;
  }

  async refresh(rawToken: string, context: RequestContext): Promise<AuthTokens> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { user: { include: this.roleInclude } },
    });
    if (!stored) throw new UnauthorizedException('Invalid refresh token');

    const now = new Date();
    if (stored.revokedAt) {
      // Reuse of a rotated token: revoke the whole family.
      await this.prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record({
        actorUserId: stored.userId,
        action: AUDIT_ACTIONS.REFRESH_REUSE_DETECTED,
        entityType: 'RefreshToken',
        entityId: stored.id,
        ip: context.ip,
        userAgent: context.userAgent,
      });
      throw new UnauthorizedException('Refresh token has been revoked');
    }
    if (stored.expiresAt <= now) {
      throw new UnauthorizedException('Refresh token has expired');
    }
    if (stored.user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is not active');
    }

    const rawNew = randomBytes(48).toString('base64url');
    const expiresAt = new Date(now.getTime() + this.refreshTtlMs());
    await this.prisma.$transaction(async (tx) => {
      const next = await tx.refreshToken.create({
        data: {
          userId: stored.userId,
          tokenHash: hashToken(rawNew),
          expiresAt,
          ip: context.ip,
          userAgent: context.userAgent,
        },
      });
      await tx.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: now, replacedByTokenId: next.id },
      });
      return next;
    });

    const user = stored.user;
    const access = await this.signAccessToken(user);
    return {
      accessToken: access.token,
      refreshToken: rawNew,
      tokenType: 'Bearer',
      expiresIn: access.expiresIn,
      user: this.toSafeUser(user),
    };
  }

  async logout(rawToken: string, userId: string, context: RequestContext): Promise<{ success: true }> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(rawToken), userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      actorUserId: userId,
      action: AUDIT_ACTIONS.LOGOUT,
      entityType: 'User',
      entityId: userId,
      ip: context.ip,
      userAgent: context.userAgent,
    });
    return { success: true };
  }

  async me(userId: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: this.roleInclude,
    });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is not active');
    }
    return this.toSafeUser(user);
  }

  async requestPasswordReset(email: string, context: RequestContext): Promise<{ message: string }> {
    const normalized = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (user) {
      const raw = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await this.prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        await tx.passwordResetToken.create({
          data: { userId: user.id, tokenHash: hashToken(raw), expiresAt },
        });
        await this.audit.record(
          {
            actorUserId: user.id,
            action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
            entityType: 'User',
            entityId: user.id,
            ip: context.ip,
            userAgent: context.userAgent,
          },
          tx,
        );
      });
      if (this.config.get('NODE_ENV') !== 'production') {
        const base = this.config.get<string>('PUBLIC_WEB_URL') ?? 'http://localhost:3000';
        this.logger.warn(`Development password reset link: ${base}/reset-password?token=${raw}`);
      }
      // Email delivery is an integration decision; the token is never returned by the API.
    }
    return { message: 'If the account exists, password reset instructions have been generated.' };
  }

  async resetPassword(
    rawToken: string,
    newPassword: string,
    context: RequestContext,
  ): Promise<{ success: true }> {
    const token = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { user: true },
    });
    if (!token || token.usedAt || token.expiresAt <= new Date()) {
      throw new BadRequestException('Invalid or expired password reset token');
    }
    const passwordHash = await this.passwords.hash(newPassword);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: token.userId },
        data: {
          passwordHash,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await tx.passwordResetToken.update({ where: { id: token.id }, data: { usedAt: now } });
      await tx.refreshToken.updateMany({
        where: { userId: token.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          actorUserId: token.userId,
          action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
          entityType: 'User',
          entityId: token.userId,
          ip: context.ip,
          userAgent: context.userAgent,
        },
        tx,
      );
    });
    return { success: true };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    context: RequestContext,
  ): Promise<{ success: true }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Account not found');
    if (!(await this.passwords.verify(user.passwordHash, currentPassword))) {
      throw new BadRequestException('Current password is incorrect');
    }
    if (await this.passwords.verify(user.passwordHash, newPassword)) {
      throw new BadRequestException('New password must differ from the current password');
    }
    const passwordHash = await this.passwords.hash(newPassword);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: false },
      });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
          entityType: 'User',
          entityId: userId,
          ip: context.ip,
          userAgent: context.userAgent,
        },
        tx,
      );
    });
    return { success: true };
  }

  private readonly roleInclude = {
    roles: {
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    },
  } satisfies Prisma.UserInclude;

  private async registerFailedAttempt(user: User): Promise<void> {
    const maxAttempts = Number(this.config.get('AUTH_MAX_FAILED_ATTEMPTS') ?? 5);
    const lockMinutes = Number(this.config.get('AUTH_LOCK_MINUTES') ?? 15);
    const attempts = user.failedLoginAttempts + 1;
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: attempts,
        lockedUntil:
          attempts >= maxAttempts
            ? new Date(Date.now() + lockMinutes * 60_000)
            : user.lockedUntil,
      },
    });
  }

  private async issueTokens(user: UserWithRoles, context: RequestContext): Promise<AuthTokens> {
    const access = await this.signAccessToken(user);
    const rawRefresh = randomBytes(48).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawRefresh),
        expiresAt: new Date(Date.now() + this.refreshTtlMs()),
        ip: context.ip,
        userAgent: context.userAgent,
      },
    });
    return {
      accessToken: access.token,
      refreshToken: rawRefresh,
      tokenType: 'Bearer',
      expiresIn: access.expiresIn,
      user: this.toSafeUser(user),
    };
  }

  private async signAccessToken(user: UserWithRoles): Promise<{ token: string; expiresIn: number }> {
    const safe = this.toSafeUser(user);
    const expiresIn = Math.floor(parseDurationToMs(this.config.get('JWT_ACCESS_TTL') ?? '15m') / 1000);
    const token = await this.jwt.signAsync(
      {
        sub: safe.id,
        email: safe.email,
        roles: safe.roles,
        permissions: safe.permissions,
        participantId: safe.participantId,
        type: 'access',
      },
      {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn,
      },
    );
    return { token, expiresIn };
  }

  private refreshTtlMs(): number {
    return parseDurationToMs(this.config.get('JWT_REFRESH_TTL') ?? '7d');
  }

  private toSafeUser(user: UserWithRoles): SafeUser {
    const roles = user.roles.map((entry) => entry.role.code);
    const permissions = Array.from(
      new Set(
        user.roles.flatMap((entry) =>
          entry.role.permissions.map((rolePermission) => rolePermission.permission.code),
        ),
      ),
    ).sort();
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      roles,
      permissions,
      participantId: user.participantId,
      mustChangePassword: user.mustChangePassword,
    };
  }
}
