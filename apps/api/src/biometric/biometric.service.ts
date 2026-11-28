import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../common/auth/auth-user';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { BiometricCryptoService } from '../common/crypto/biometric-crypto.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { SettingsService } from '../common/settings/settings.service';
import { dateOnlyFromString } from '../common/time/school-time';
import {
  BiometricQueryDto,
  ConfirmDeletionDto,
  DeletionRequestDto,
  EnrollBiometricDto,
  GrantAuthorizationDto,
  RevokeAuthorizationDto,
} from './dto/biometric.dto';
import { VisionClient, type VisionDecision } from './vision.client';

const MAX_CANDIDATES = 5000;

const templateMetadata = {
  id: true,
  status: true,
  algorithm: true,
  algorithmVersion: true,
  qualityScore: true,
  enrolledAt: true,
  lastUsedAt: true,
  deletionRequestedAt: true,
  deletedAt: true,
} satisfies Prisma.BiometricTemplateSelect;

@Injectable()
export class BiometricService {
  private readonly logger = new Logger(BiometricService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly crypto: BiometricCryptoService,
    private readonly vision: VisionClient,
    private readonly audit: AuditService,
  ) {}

  async listAuthorizations(query: BiometricQueryDto) {
    const where: Prisma.BiometricAuthorizationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.participantId ? { participantId: query.participantId } : {}),
      ...(query.search
        ? {
            participant: {
              OR: [
                { schoolId: { contains: query.search } },
                { firstName: { contains: query.search } },
                { lastName: { contains: query.search } },
              ],
            },
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.biometricAuthorization.findMany({
        where,
        include: {
          participant: {
            select: {
              id: true,
              schoolId: true,
              firstName: true,
              lastName: true,
              type: true,
              status: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        skip: query.skip,
        take: query.pageSize,
      }),
      this.prisma.biometricAuthorization.count({ where }),
    ]);

    const templates = await this.prisma.biometricTemplate.findMany({
      where: { participantId: { in: items.map((item) => item.participantId) } },
      select: { participantId: true, ...templateMetadata },
    });
    const byParticipant = new Map(templates.map((template) => [template.participantId, template]));

    return {
      items: items.map((item) => ({
        ...item,
        biometricTemplate: byParticipant.get(item.participantId) ?? null,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async grantAuthorization(dto: GrantAuthorizationDto, user: AuthUser) {
    const participant = await this.prisma.participant.findUnique({
      where: { id: dto.participantId },
    });
    if (!participant) throw new NotFoundException('Participant not found');
    if (dto.guardianConsentRequired && !dto.guardianConsentObtained) {
      throw new BadRequestException(
        'Guardian consent must be obtained before recording this authorization',
      );
    }
    const validFrom = this.parseDate(dto.validFrom, 'validFrom');
    const validUntil = dto.validUntil ? this.parseDate(dto.validUntil, 'validUntil') : null;
    if (validUntil && validUntil <= validFrom) {
      throw new BadRequestException('validUntil must be after validFrom');
    }

    const now = new Date();
    const saved = await this.prisma.$transaction(async (tx) => {
      const authorization = await tx.biometricAuthorization.upsert({
        where: { participantId: dto.participantId },
        create: {
          participantId: dto.participantId,
          status: 'GRANTED',
          lawfulBasis: dto.lawfulBasis,
          consentEvidenceRef: dto.consentEvidenceRef,
          consentRecordedByUserId: user.userId,
          consentRecordedAt: now,
          guardianConsentRequired: dto.guardianConsentRequired ?? false,
          guardianConsentObtained: dto.guardianConsentObtained ?? false,
          validFrom,
          validUntil,
        },
        update: {
          status: 'GRANTED',
          lawfulBasis: dto.lawfulBasis,
          consentEvidenceRef: dto.consentEvidenceRef,
          consentRecordedByUserId: user.userId,
          consentRecordedAt: now,
          guardianConsentRequired: dto.guardianConsentRequired ?? false,
          guardianConsentObtained: dto.guardianConsentObtained ?? false,
          validFrom,
          validUntil,
          withdrawnAt: null,
          withdrawalReason: null,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.BIOMETRIC_AUTHORIZATION_RECORDED,
          entityType: 'BiometricAuthorization',
          entityId: authorization.id,
          metadata: {
            participantId: dto.participantId,
            guardianConsentRequired: authorization.guardianConsentRequired,
            guardianConsentObtained: authorization.guardianConsentObtained,
            validFrom: dto.validFrom,
            validUntil: dto.validUntil ?? null,
            evidenceRef: dto.consentEvidenceRef,
          },
        },
        tx,
      );
      return authorization;
    });

    return saved;
  }

  async revokeAuthorization(id: string, dto: RevokeAuthorizationDto, user: AuthUser) {
    const authorization = await this.prisma.biometricAuthorization.findUnique({
      where: { id },
    });
    if (!authorization) throw new NotFoundException('Biometric authorization not found');
    if (authorization.status === 'REVOKED') {
      throw new ConflictException('Authorization is already revoked');
    }
    const template = await this.prisma.biometricTemplate.findUnique({
      where: { participantId: authorization.participantId },
    });
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.biometricAuthorization.update({
        where: { id },
        data: { status: 'REVOKED', withdrawnAt: now, withdrawalReason: dto.reason },
      });
      if (template?.status === 'ACTIVE') {
        await tx.biometricTemplate.update({
          where: { id: template.id },
          data: { status: 'SUSPENDED' },
        });
      }
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.BIOMETRIC_AUTHORIZATION_REVOKED,
          entityType: 'BiometricAuthorization',
          entityId: id,
          reason: dto.reason,
          metadata: { participantId: authorization.participantId },
        },
        tx,
      );
    });
    return { success: true };
  }

  async enroll(dto: EnrollBiometricDto, user: AuthUser) {
    await this.assertBiometricEnabled();
    const participant = await this.prisma.participant.findUnique({
      where: { id: dto.participantId },
      include: { biometricAuthorization: true },
    });
    if (!participant) throw new NotFoundException('Participant not found');
    if (participant.status !== 'ACTIVE') {
      throw new BadRequestException('Only active participants can be enrolled');
    }
    this.assertAuthorizationValid(participant.biometricAuthorization, new Date());

    const enrolled = await this.vision.enroll(dto.imageBase64);
    const encrypted = this.crypto.encryptEmbedding(enrolled.embedding);

    const template = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.biometricTemplate.upsert({
        where: { participantId: dto.participantId },
        create: {
          participantId: dto.participantId,
          status: 'ACTIVE',
          algorithm: enrolled.algorithm,
          algorithmVersion: enrolled.algorithmVersion,
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          keyVersion: encrypted.keyVersion,
          qualityScore: enrolled.quality,
          templateHash: encrypted.templateHash,
          enrolledByUserId: user.userId,
        },
        update: {
          status: 'ACTIVE',
          algorithm: enrolled.algorithm,
          algorithmVersion: enrolled.algorithmVersion,
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          keyVersion: encrypted.keyVersion,
          qualityScore: enrolled.quality,
          templateHash: encrypted.templateHash,
          enrolledByUserId: user.userId,
          enrolledAt: new Date(),
          lastUsedAt: null,
          deletionRequestedAt: null,
          deletionRequestedByUserId: null,
          deletedAt: null,
          deletedByUserId: null,
          deletionReason: null,
        },
        select: templateMetadata,
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.BIOMETRIC_ENROLLED,
          entityType: 'BiometricTemplate',
          entityId: saved.id,
          metadata: {
            participantId: dto.participantId,
            algorithm: enrolled.algorithm,
            algorithmVersion: enrolled.algorithmVersion,
            quality: Number(enrolled.quality.toFixed(3)),
          },
        },
        tx,
      );
      return saved;
    });

    return template;
  }

  /**
   * Internal identification result. The HTTP layer must only expose a candidate
   * summary to an authorized station operator, and only after human confirmation.
   */
  async identify(
    imageBase64: string,
    user: AuthUser,
  ): Promise<{
    decision: VisionDecision;
    participantId: string | null;
    score: number | null;
    secondBestScore: number | null;
    quality: number | null;
  }> {
    await this.assertBiometricEnabled();
    const now = new Date();
    const rows = await this.prisma.participant.findMany({
      where: {
        status: 'ACTIVE',
        biometricAuthorization: {
          is: {
            AND: [
              { status: 'GRANTED' },
              { validFrom: { lte: now } },
              { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
              {
                OR: [
                  { guardianConsentRequired: false },
                  { guardianConsentObtained: true },
                ],
              },
            ],
          },
        },
        biometricTemplate: { is: { status: 'ACTIVE' } },
      },
      select: {
        id: true,
        biometricTemplate: {
          select: { ciphertext: true, iv: true, authTag: true, keyVersion: true },
        },
      },
      take: MAX_CANDIDATES + 1,
    });

    if (rows.length > MAX_CANDIDATES) {
      throw new ServiceUnavailableException({
        code: 'CANDIDATE_LIMIT_EXCEEDED',
        message:
          'The number of authorized biometric templates exceeds the safe identification limit. Contact the system administrator.',
      });
    }

    const candidates: { ref: string; embedding: number[] }[] = [];
    for (const row of rows) {
      if (!row.biometricTemplate) continue;
      try {
        candidates.push({
          ref: row.id,
          embedding: this.crypto.decryptEmbedding(row.biometricTemplate),
        });
      } catch (error) {
        this.logger.error(
          `Unable to decrypt biometric template for participant ${row.id}`,
          error instanceof Error ? error.message : undefined,
        );
      }
    }

    if (candidates.length === 0) {
      return {
        decision: 'NO_MATCH',
        participantId: null,
        score: null,
        secondBestScore: null,
        quality: null,
      };
    }

    const { threshold, margin } = await this.settings.getRecognitionConfig();
    const result = await this.vision.identify(imageBase64, candidates, threshold, margin);

    let participantId: string | null = null;
    let decision: VisionDecision = result.decision;
    if (result.decision === 'MATCH' && result.candidateRef) {
      if (!candidates.some((candidate) => candidate.ref === result.candidateRef)) {
        decision = 'NO_MATCH';
      } else {
        try {
          await this.assertEligible(result.candidateRef);
          participantId = result.candidateRef;
        } catch {
          decision = 'NO_MATCH';
        }
      }
    }

    await this.audit.record({
      actorUserId: user.userId,
      action: AUDIT_ACTIONS.ATTENDANCE_IDENTIFICATION_ATTEMPT,
      entityType: 'AttendanceStation',
      metadata: {
        decision,
        score: result.score === null ? null : Number(result.score.toFixed(3)),
        eligibleTemplates: candidates.length,
      },
    });

    return {
      decision,
      participantId,
      score: result.score,
      secondBestScore: result.secondBestScore,
      quality: result.quality,
    };
  }

  async assertEligible(participantId: string) {
    const participant = await this.prisma.participant.findUnique({
      where: { id: participantId },
      include: { biometricAuthorization: true, biometricTemplate: true },
    });
    if (!participant || participant.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'PARTICIPANT_NOT_ACTIVE',
        message: 'Participant is not active',
      });
    }
    this.assertAuthorizationValid(participant.biometricAuthorization, new Date());
    if (
      !participant.biometricTemplate ||
      participant.biometricTemplate.status !== 'ACTIVE' ||
      !participant.biometricTemplate.ciphertext
    ) {
      throw new ForbiddenException({
        code: 'BIOMETRIC_TEMPLATE_UNAVAILABLE',
        message: 'No active biometric template is available for this participant',
      });
    }
    return participant;
  }

  async markTemplateUsed(participantId: string): Promise<void> {
    await this.prisma.biometricTemplate.updateMany({
      where: { participantId, status: 'ACTIVE' },
      data: { lastUsedAt: new Date() },
    });
  }

  async getTemplateMetadata(id: string) {
    const template = await this.prisma.biometricTemplate.findUnique({
      where: { id },
      select: {
        ...templateMetadata,
        participant: {
          select: {
            id: true,
            schoolId: true,
            firstName: true,
            lastName: true,
            type: true,
            status: true,
          },
        },
      },
    });
    if (!template) throw new NotFoundException('Biometric template not found');
    return template;
  }

  async requestDeletion(id: string, dto: DeletionRequestDto, user: AuthUser) {
    const template = await this.prisma.biometricTemplate.findUnique({ where: { id } });
    if (!template) throw new NotFoundException('Biometric template not found');
    if (template.status === 'DELETED') throw new ConflictException('Template is already deleted');
    if (template.status === 'DELETION_REQUESTED') {
      throw new ConflictException('Deletion has already been requested');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.biometricTemplate.update({
        where: { id },
        data: {
          status: 'DELETION_REQUESTED',
          deletionRequestedAt: new Date(),
          deletionRequestedByUserId: user.userId,
          deletionReason: dto.reason,
        },
        select: templateMetadata,
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.BIOMETRIC_DELETION_REQUESTED,
          entityType: 'BiometricTemplate',
          entityId: id,
          reason: dto.reason,
          metadata: { participantId: template.participantId },
        },
        tx,
      );
      return saved;
    });
    return updated;
  }

  async confirmDeletion(id: string, dto: ConfirmDeletionDto, user: AuthUser) {
    if (!dto.confirm) throw new BadRequestException('Deletion must be explicitly confirmed');
    const template = await this.prisma.biometricTemplate.findUnique({ where: { id } });
    if (!template) throw new NotFoundException('Biometric template not found');
    if (template.status === 'DELETED') throw new ConflictException('Template is already deleted');
    if (template.status !== 'DELETION_REQUESTED') {
      throw new BadRequestException('A deletion request must be recorded before confirmation');
    }

    const deleted = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.biometricTemplate.update({
        where: { id },
        data: {
          status: 'DELETED',
          ciphertext: null,
          iv: null,
          authTag: null,
          templateHash: null,
          deletedAt: new Date(),
          deletedByUserId: user.userId,
          deletionReason: dto.reason,
        },
        select: templateMetadata,
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.BIOMETRIC_TEMPLATE_DELETED,
          entityType: 'BiometricTemplate',
          entityId: id,
          reason: dto.reason,
          metadata: { participantId: template.participantId },
        },
        tx,
      );
      return saved;
    });
    return deleted;
  }

  private async assertBiometricEnabled(): Promise<void> {
    const gate = await this.settings.getBiometricGate();
    if (!gate.enabled) {
      throw new ForbiddenException({
        code: 'BIOMETRIC_DISABLED',
        message:
          'Biometric processing is disabled. Complete institutional approval and consent procedures, then enable it in system settings.',
      });
    }
    if (!gate.approvalReference.trim()) {
      throw new ForbiddenException({
        code: 'BIOMETRIC_APPROVAL_MISSING',
        message: 'Record the institutional/legal approval reference before biometric processing.',
      });
    }
  }

  private assertAuthorizationValid(
    authorization: {
      status: string;
      validFrom: Date;
      validUntil: Date | null;
      guardianConsentRequired: boolean;
      guardianConsentObtained: boolean;
    } | null,
    now: Date,
  ): void {
    if (
      !authorization ||
      authorization.status !== 'GRANTED' ||
      authorization.validFrom > now ||
      (authorization.validUntil !== null && authorization.validUntil <= now) ||
      (authorization.guardianConsentRequired && !authorization.guardianConsentObtained)
    ) {
      throw new ForbiddenException({
        code: 'BIOMETRIC_NOT_AUTHORIZED',
        message: 'The participant does not have a valid biometric authorization',
      });
    }
  }

  private parseDate(value: string, field: string): Date {
    try {
      return dateOnlyFromString(value);
    } catch {
      throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
    }
  }
}
