import { ForbiddenException } from '@nestjs/common';
import { BiometricService } from '../src/biometric/biometric.service';
import type { AuthUser } from '../src/common/auth/auth-user';
import type { AuditService } from '../src/common/audit/audit.service';
import type { BiometricCryptoService } from '../src/common/crypto/biometric-crypto.service';
import type { PrismaService } from '../src/common/prisma/prisma.service';
import type { SettingsService } from '../src/common/settings/settings.service';
import type { VisionClient } from '../src/biometric/vision.client';

const user: AuthUser = {
  userId: 'admin-1',
  email: 'biometric@jola.school',
  roles: ['BIOMETRIC_ADMIN'],
  permissions: [],
  participantId: null,
};

function build(gate: { enabled: boolean; approvalReference: string }) {
  const tx = {
    biometricAuthorization: { update: jest.fn().mockResolvedValue({}) },
    biometricTemplate: {
      upsert: jest.fn(),
      update: jest.fn().mockImplementation(({ data }) => ({ id: 'template-1', ...data })),
    },
  };

  const prisma = {
    participant: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    biometricAuthorization: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    biometricTemplate: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: jest.fn().mockImplementation(async (callback) => callback(tx)),
  };
  const settings = {
    getBiometricGate: jest.fn().mockResolvedValue(gate),
    getRecognitionConfig: jest.fn().mockResolvedValue({ threshold: 0.45, margin: 0.05 }),
  };
  const crypto = {
    encryptEmbedding: jest.fn().mockReturnValue({
      ciphertext: 'ciphertext',
      iv: 'iv',
      authTag: 'tag',
      keyVersion: 1,
      templateHash: 'hash',
    }),
    decryptEmbedding: jest.fn().mockReturnValue([0.1, 0.2, 0.3]),
  };
  const vision = {
    enroll: jest.fn(),
    identify: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  const service = new BiometricService(
    prisma as unknown as PrismaService,
    settings as unknown as SettingsService,
    crypto as unknown as BiometricCryptoService,
    vision as unknown as VisionClient,
    audit as unknown as AuditService,
  );
  return { service, prisma, tx, settings, crypto, vision, audit };
}

describe('BiometricService gating', () => {
  it('refuses identification while the global biometric switch is off', async () => {
    const { service, prisma } = build({ enabled: false, approvalReference: '' });
    await expect(service.identify('image', user)).rejects.toMatchObject({
      response: { code: 'BIOMETRIC_DISABLED' },
    });
    expect(prisma.participant.findMany).not.toHaveBeenCalled();
  });

  it('refuses identification when approval evidence is missing', async () => {
    const { service } = build({ enabled: true, approvalReference: '  ' });
    await expect(service.identify('image', user)).rejects.toMatchObject({
      response: { code: 'BIOMETRIC_APPROVAL_MISSING' },
    });
  });

  it('refuses enrolment while biometric processing is disabled', async () => {
    const { service, vision } = build({ enabled: false, approvalReference: '' });
    await expect(
      service.enroll({ participantId: 'participant-1', imageBase64: 'image' }, user),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(vision.enroll).not.toHaveBeenCalled();
  });
});

describe('BiometricService identification safety', () => {
  const candidateRow = {
    id: 'participant-1',
    biometricTemplate: { ciphertext: 'c', iv: 'i', authTag: 't', keyVersion: 1 },
  };

  it('never returns a participant for an uncertain decision', async () => {
    const { service, prisma, vision, audit } = build({ enabled: true, approvalReference: 'DPIA-1' });
    prisma.participant.findMany.mockResolvedValue([candidateRow]);
    vision.identify.mockResolvedValue({
      decision: 'UNCERTAIN',
      candidateRef: null,
      score: 0.4,
      secondBestScore: 0.38,
      quality: 0.9,
    });

    const result = await service.identify('image', user);

    expect(result.decision).toBe('UNCERTAIN');
    expect(result.participantId).toBeNull();
    expect(prisma.participant.findUnique).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ATTENDANCE_IDENTIFICATION_ATTEMPT' }),
    );
  });

  it('downgrades a match to NO_MATCH when the participant is no longer eligible', async () => {
    const { service, prisma, vision } = build({ enabled: true, approvalReference: 'DPIA-1' });
    prisma.participant.findMany.mockResolvedValue([candidateRow]);
    prisma.participant.findUnique.mockResolvedValue(null);
    vision.identify.mockResolvedValue({
      decision: 'MATCH',
      candidateRef: 'participant-1',
      score: 0.91,
      secondBestScore: 0.4,
      quality: 0.95,
    });

    const result = await service.identify('image', user);

    expect(result.decision).toBe('NO_MATCH');
    expect(result.participantId).toBeNull();
  });

  it('rejects a candidate reference that was not supplied to the vision service', async () => {
    const { service, prisma, vision } = build({ enabled: true, approvalReference: 'DPIA-1' });
    prisma.participant.findMany.mockResolvedValue([candidateRow]);
    vision.identify.mockResolvedValue({
      decision: 'MATCH',
      candidateRef: 'injected-ref',
      score: 0.99,
      secondBestScore: 0.2,
      quality: 0.99,
    });

    const result = await service.identify('image', user);

    expect(result.decision).toBe('NO_MATCH');
    expect(result.participantId).toBeNull();
  });
});

describe('BiometricService lifecycle', () => {
  it('suspends an active template when authorization is revoked', async () => {
    const { service, prisma, tx, audit } = build({ enabled: true, approvalReference: 'DPIA-1' });
    prisma.biometricAuthorization.findUnique.mockResolvedValue({
      id: 'auth-1',
      participantId: 'participant-1',
      status: 'GRANTED',
    });
    prisma.biometricTemplate.findUnique.mockResolvedValue({
      id: 'template-1',
      status: 'ACTIVE',
    });

    await service.revokeAuthorization('auth-1', { reason: 'Consent withdrawn' }, user);

    expect(tx.biometricAuthorization.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'REVOKED' }) }),
    );
    expect(tx.biometricTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'SUSPENDED' } }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'BIOMETRIC_AUTHORIZATION_REVOKED' }),
      tx,
    );
  });

  it('requires a deletion request before confirmation and clears template material', async () => {
    const { service, prisma, tx } = build({ enabled: true, approvalReference: 'DPIA-1' });
    prisma.biometricTemplate.findUnique.mockResolvedValue({
      id: 'template-1',
      participantId: 'participant-1',
      status: 'ACTIVE',
    });

    await service.requestDeletion('template-1', { reason: 'Retention expired' }, user);
    expect(tx.biometricTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'DELETION_REQUESTED' }),
      }),
    );

    prisma.biometricTemplate.findUnique.mockResolvedValue({
      id: 'template-1',
      participantId: 'participant-1',
      status: 'DELETION_REQUESTED',
    });
    await service.confirmDeletion(
      'template-1',
      { confirm: true, reason: 'Retention expired' },
      user,
    );

    expect(tx.biometricTemplate.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'DELETED',
          ciphertext: null,
          iv: null,
          authTag: null,
          templateHash: null,
        }),
      }),
    );
  });

  it('returns template metadata without selecting ciphertext', async () => {
    const { service, prisma } = build({ enabled: true, approvalReference: 'DPIA-1' });
    prisma.biometricTemplate.findUnique.mockResolvedValue({
      id: 'template-1',
      status: 'ACTIVE',
      algorithm: 'sface',
    });

    const result = await service.getTemplateMetadata('template-1');

    const query = prisma.biometricTemplate.findUnique.mock.calls[0][0];
    expect(query.select).not.toHaveProperty('ciphertext');
    expect(query.select).not.toHaveProperty('iv');
    expect(query.select).not.toHaveProperty('authTag');
    expect(result).not.toHaveProperty('ciphertext');
  });
});
