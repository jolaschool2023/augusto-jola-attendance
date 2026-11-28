import { z } from 'zod';

const boolFromString = z
  .union([z.boolean(), z.string()])
  .transform((value) => value === true || value === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    SCHOOL_TIMEZONE: z.string().min(1).default('UTC'),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL: z.string().default('7d'),
    AUTH_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
    AUTH_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    BIOMETRIC_ENCRYPTION_KEY: z
      .string()
      .refine((value) => {
        try {
          return Buffer.from(value, 'base64').length === 32;
        } catch {
          return false;
        }
      }, 'BIOMETRIC_ENCRYPTION_KEY must be 32 bytes encoded as base64'),
    BIOMETRIC_KEY_VERSION: z.coerce.number().int().positive().default(1),
    VISION_BASE_URL: z.string().url().default('http://localhost:8000'),
    VISION_SHARED_SECRET: z.string().min(32, 'VISION_SHARED_SECRET must be at least 32 characters'),
    VISION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
    RECOGNITION_THRESHOLD: z.coerce.number().min(0.1).max(0.99).default(0.45),
    RECOGNITION_MARGIN: z.coerce.number().min(0).max(0.5).default(0.05),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    PUBLIC_WEB_URL: z.string().url().default('http://localhost:3000'),
    SWAGGER_ENABLED: boolFromString.default(false),
    THROTTLE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(120),
    SEED_ADMIN_EMAIL: z.string().email().optional(),
    SEED_ADMIN_PASSWORD: z.string().optional(),
    SEED_DEMO_DATA: boolFromString.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production') {
      for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'VISION_SHARED_SECRET'] as const) {
        if (value[key].includes('CHANGE_ME')) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} must be replaced` });
        }
      }
      if (value.BIOMETRIC_ENCRYPTION_KEY.includes('CHANGE_ME')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['BIOMETRIC_ENCRYPTION_KEY'],
          message: 'BIOMETRIC_ENCRYPTION_KEY must be replaced',
        });
      }
    }
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: value.SCHOOL_TIMEZONE });
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SCHOOL_TIMEZONE'],
        message: 'SCHOOL_TIMEZONE must be a valid IANA timezone',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}
