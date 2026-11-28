import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

export interface EncryptedEmbedding {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
  templateHash: string;
}

@Injectable()
export class BiometricCryptoService {
  private readonly key: Buffer;
  private readonly keyVersion: number;

  constructor(private readonly config: ConfigService) {
    const encoded = config.getOrThrow<string>('BIOMETRIC_ENCRYPTION_KEY');
    this.key = Buffer.from(encoded, 'base64');
    if (this.key.length !== 32) {
      throw new Error('BIOMETRIC_ENCRYPTION_KEY must decode to exactly 32 bytes');
    }
    this.keyVersion = Number(config.get('BIOMETRIC_KEY_VERSION') ?? 1);
  }

  encryptEmbedding(embedding: number[]): EncryptedEmbedding {
    this.assertEmbedding(embedding);
    const plaintext = Buffer.from(JSON.stringify(embedding), 'utf8');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      ciphertext: ciphertext.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      keyVersion: this.keyVersion,
      templateHash: createHash('sha256').update(plaintext).digest('hex'),
    };
  }

  decryptEmbedding(input: {
    ciphertext: string | null;
    iv: string | null;
    authTag: string | null;
    keyVersion: number;
  }): number[] {
    if (!input.ciphertext || !input.iv || !input.authTag) {
      throw new Error('Biometric template is incomplete');
    }
    if (input.keyVersion !== this.keyVersion) {
      throw new Error('Biometric template was encrypted with an unavailable key version');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      Buffer.from(input.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(input.authTag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(input.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const embedding = JSON.parse(plaintext) as unknown;
    if (!Array.isArray(embedding)) throw new Error('Biometric template is malformed');
    this.assertEmbedding(embedding as number[]);
    return embedding as number[];
  }

  private assertEmbedding(embedding: number[]): void {
    if (
      !Array.isArray(embedding) ||
      embedding.length < 32 ||
      embedding.length > 4096 ||
      embedding.some((value) => typeof value !== 'number' || !Number.isFinite(value))
    ) {
      throw new Error('Invalid biometric embedding');
    }
  }
}
