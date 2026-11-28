import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';

export type VisionDecision =
  | 'MATCH'
  | 'NO_MATCH'
  | 'UNCERTAIN'
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'LOW_QUALITY';

export interface VisionEnrollment {
  embedding: number[];
  quality: number;
  algorithm: string;
  algorithmVersion: string;
}

export interface VisionIdentification {
  decision: VisionDecision;
  candidateRef: string | null;
  score: number | null;
  secondBestScore: number | null;
  quality: number | null;
}

interface RawEnrollment {
  embedding?: unknown;
  quality?: unknown;
  algorithm?: unknown;
  algorithm_version?: unknown;
}

interface RawIdentification {
  decision?: unknown;
  candidate_ref?: unknown;
  score?: unknown;
  second_best_score?: unknown;
  quality?: unknown;
  message?: unknown;
}

const DECISIONS: VisionDecision[] = [
  'MATCH',
  'NO_MATCH',
  'UNCERTAIN',
  'NO_FACE',
  'MULTIPLE_FACES',
  'LOW_QUALITY',
];

@Injectable()
export class VisionClient {
  private readonly logger = new Logger(VisionClient.name);
  private readonly baseUrl: string;
  private readonly secret: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = config.getOrThrow<string>('VISION_BASE_URL').replace(/\/$/, '');
    this.secret = config.getOrThrow<string>('VISION_SHARED_SECRET');
    this.timeoutMs = Number(config.get('VISION_TIMEOUT_MS') ?? 15_000);
  }

  async enroll(imageBase64: string): Promise<VisionEnrollment> {
    const raw = await this.post<RawEnrollment>('/v1/enroll', { image_base64: imageBase64 });
    if (
      !Array.isArray(raw.embedding) ||
      raw.embedding.length < 32 ||
      raw.embedding.some((value) => typeof value !== 'number' || !Number.isFinite(value))
    ) {
      throw new ServiceUnavailableException('Vision service returned an invalid template');
    }
    if (typeof raw.quality !== 'number' || !Number.isFinite(raw.quality)) {
      throw new ServiceUnavailableException('Vision service returned an invalid quality score');
    }
    return {
      embedding: raw.embedding as number[],
      quality: raw.quality,
      algorithm: typeof raw.algorithm === 'string' ? raw.algorithm : 'unknown',
      algorithmVersion:
        typeof raw.algorithm_version === 'string' ? raw.algorithm_version : 'unknown',
    };
  }

  async identify(
    imageBase64: string,
    candidates: { ref: string; embedding: number[] }[],
    threshold: number,
    margin: number,
  ): Promise<VisionIdentification> {
    const raw = await this.post<RawIdentification>('/v1/identify', {
      image_base64: imageBase64,
      candidates,
      threshold,
      margin,
    });
    if (typeof raw.decision !== 'string' || !DECISIONS.includes(raw.decision as VisionDecision)) {
      throw new ServiceUnavailableException('Vision service returned an invalid decision');
    }
    const decision = raw.decision as VisionDecision;
    const score = typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : null;
    const secondBestScore =
      typeof raw.second_best_score === 'number' && Number.isFinite(raw.second_best_score)
        ? raw.second_best_score
        : null;
    const quality =
      typeof raw.quality === 'number' && Number.isFinite(raw.quality) ? raw.quality : null;
    const candidateRef = typeof raw.candidate_ref === 'string' ? raw.candidate_ref : null;
    if (decision === 'MATCH' && (!candidateRef || score === null)) {
      throw new ServiceUnavailableException('Vision service returned an incomplete match');
    }
    return { decision, candidateRef, score, secondBestScore, quality };
  }

  private async post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const rawBody = JSON.stringify(body);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createHmac('sha256', this.secret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-jola-timestamp': timestamp,
          'x-jola-signature': signature,
        },
        body: rawBody,
        signal: controller.signal,
      });

      if (!response.ok) {
        let payload: Record<string, unknown> = {};
        try {
          payload = (await response.json()) as Record<string, unknown>;
        } catch {
          payload = {};
        }
        if (response.status === 422 || response.status === 400) {
          throw new BadRequestException({
            code: typeof payload.code === 'string' ? payload.code : 'VISION_REJECTED',
            message:
              typeof payload.detail === 'string'
                ? payload.detail
                : 'The capture could not be processed. Try again or use manual attendance.',
          });
        }
        this.logger.error(`Vision service ${path} failed with ${response.status}`);
        throw new ServiceUnavailableException(
          'The recognition service is unavailable. Use manual attendance.',
        );
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ServiceUnavailableException) {
        throw error;
      }
      this.logger.error(`Vision service ${path} request failed`, error instanceof Error ? error.message : '');
      throw new ServiceUnavailableException(
        'The recognition service is unavailable. Use manual attendance.',
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
