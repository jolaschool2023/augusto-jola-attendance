import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../auth/auth-user';
import { AuditService } from '../audit/audit.service';
import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { PrismaService } from '../prisma/prisma.service';
import { assertTimeZone } from '../time/school-time';
import {
  SETTING_DEFINITIONS,
  SETTING_KEYS,
  type SettingKey,
  type SettingType,
} from './setting-definitions';

export interface SettingView {
  key: string;
  value: string | number | boolean;
  type: SettingType;
  description: string;
  updatedAt?: Date | null;
}

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private cache: Map<string, string | number | boolean> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  async getAll(): Promise<SettingView[]> {
    const rows = await this.prisma.systemSetting.findMany();
    const stored = new Map(rows.map((row) => [row.key, row]));
    return SETTING_KEYS.map((key) => {
      const definition = SETTING_DEFINITIONS[key];
      const row = stored.get(key);
      return {
        key,
        value: (row?.value as string | number | boolean | undefined) ?? definition.defaultValue,
        type: definition.type,
        description: definition.description,
        updatedAt: row?.updatedAt ?? null,
      };
    });
  }

  private async load(): Promise<Map<string, string | number | boolean>> {
    if (this.cache) return this.cache;
    const rows = await this.prisma.systemSetting.findMany();
    const map = new Map<string, string | number | boolean>();
    for (const key of SETTING_KEYS) {
      const row = rows.find((item) => item.key === key);
      const definition = SETTING_DEFINITIONS[key];
      map.set(key, (row?.value as string | number | boolean | undefined) ?? definition.defaultValue);
    }
    this.cache = map;
    return map;
  }

  async getValue<T extends string | number | boolean>(key: SettingKey): Promise<T> {
    const map = await this.load();
    return map.get(key) as T;
  }

  async getString(key: SettingKey): Promise<string> {
    return String(await this.getValue(key));
  }

  async getNumber(key: SettingKey): Promise<number> {
    return Number(await this.getValue(key));
  }

  async getBoolean(key: SettingKey): Promise<boolean> {
    return Boolean(await this.getValue(key));
  }

  async getSchoolTimezone(): Promise<string> {
    const setting = await this.getString('school.timezone');
    try {
      assertTimeZone(setting);
      return setting;
    } catch {
      const fallback = this.config.get<string>('SCHOOL_TIMEZONE') ?? 'UTC';
      this.logger.warn(`Invalid school.timezone setting "${setting}"; using ${fallback}`);
      return fallback;
    }
  }

  async getRecognitionConfig(): Promise<{ threshold: number; margin: number }> {
    return {
      threshold: await this.getNumber('attendance.recognitionThreshold'),
      margin: await this.getNumber('attendance.recognitionMargin'),
    };
  }

  async getBiometricGate(): Promise<{ enabled: boolean; approvalReference: string }> {
    return {
      enabled: await this.getBoolean('biometric.enabled'),
      approvalReference: await this.getString('biometric.approvalReference'),
    };
  }

  async set(
    key: string,
    value: unknown,
    actor: AuthUser,
    reason?: string,
  ): Promise<SettingView> {
    if (!SETTING_KEYS.includes(key as SettingKey)) {
      throw new BadRequestException(`Unknown setting: ${key}`);
    }
    const settingKey = key as SettingKey;
    const definition = SETTING_DEFINITIONS[settingKey];
    const validated = this.validateValue(settingKey, value);

    if (settingKey === 'school.timezone') {
      try {
        assertTimeZone(String(validated));
      } catch {
        throw new BadRequestException('school.timezone must be a valid IANA timezone');
      }
    }
    if (settingKey === 'biometric.enabled' && validated === true) {
      const approvalReference = await this.getString('biometric.approvalReference');
      if (!approvalReference.trim()) {
        throw new BadRequestException(
          'Record the institutional/legal approval reference before enabling biometric processing',
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.systemSetting.upsert({
        where: { key: settingKey },
        create: {
          key: settingKey,
          value: validated,
          description: definition.description,
          updatedByUserId: actor.userId,
        },
        update: { value: validated, updatedByUserId: actor.userId },
      });
      await this.audit.record(
        {
          actorUserId: actor.userId,
          action: AUDIT_ACTIONS.SETTING_UPDATED,
          entityType: 'SystemSetting',
          entityId: settingKey,
          reason: reason ?? null,
          metadata: { key: settingKey, value: validated },
        },
        tx,
      );
      return row;
    });

    this.cache = null;
    return {
      key: updated.key,
      value: updated.value as string | number | boolean,
      type: definition.type,
      description: definition.description,
      updatedAt: updated.updatedAt,
    };
  }

  private validateValue(key: SettingKey, value: unknown): string | number | boolean {
    const definition = SETTING_DEFINITIONS[key];
    if (definition.type === 'boolean') {
      if (typeof value !== 'boolean') throw new BadRequestException(`${key} must be a boolean`);
      return value;
    }
    if (definition.type === 'number') {
      const numeric = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(numeric)) throw new BadRequestException(`${key} must be a number`);
      if (definition.min !== undefined && numeric < definition.min) {
        throw new BadRequestException(`${key} must be at least ${definition.min}`);
      }
      if (definition.max !== undefined && numeric > definition.max) {
        throw new BadRequestException(`${key} must be at most ${definition.max}`);
      }
      return numeric;
    }
    if (typeof value !== 'string') throw new BadRequestException(`${key} must be a string`);
    if (definition.maxLength && value.length > definition.maxLength) {
      throw new BadRequestException(`${key} is too long`);
    }
    return value;
  }
}
