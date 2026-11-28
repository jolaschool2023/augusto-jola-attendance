export type SettingType = 'string' | 'number' | 'boolean';

export interface SettingDefinition {
  type: SettingType;
  defaultValue: string | number | boolean;
  description: string;
  min?: number;
  max?: number;
  maxLength?: number;
}

export const SETTING_DEFINITIONS = {
  'school.name': {
    type: 'string',
    defaultValue: 'JOLA SCHOOL',
    description: 'Display name of the school',
    maxLength: 160,
  },
  'school.timezone': {
    type: 'string',
    defaultValue: 'UTC',
    description: 'IANA timezone used to derive attendance school dates',
    maxLength: 64,
  },
  'attendance.recognitionThreshold': {
    type: 'number',
    defaultValue: 0.45,
    description: 'Minimum cosine similarity for a candidate identity',
    min: 0.1,
    max: 0.99,
  },
  'attendance.recognitionMargin': {
    type: 'number',
    defaultValue: 0.05,
    description: 'Minimum gap between the best and second-best candidate',
    min: 0,
    max: 0.5,
  },
  'attendance.autoConfirmCamera': {
    type: 'boolean',
    defaultValue: false,
    description:
      'Reserved. Automatic confirmation is intentionally not implemented; human confirmation is required.',
  },
  'biometric.enabled': {
    type: 'boolean',
    defaultValue: true,
    description:
      'Global biometric switch. Enabled by project owner decision; the school must still record approval, lawful basis, DPIA and consent before real use.',
  },
  'biometric.approvalReference': {
    type: 'string',
    defaultValue: 'PROJECT-OWNER-ENABLED',
    description:
      'Placeholder approval reference; replace it with the school approval / DPIA / legal review reference before deployment',
    maxLength: 300,
  },
  'biometric.retentionDays': {
    type: 'number',
    defaultValue: 365,
    description: 'Template retention period (pending school approval); deletion remains manual and audited',
    min: 1,
    max: 3650,
  },
  'attendance.manualCorrectionRequiresReason': {
    type: 'boolean',
    defaultValue: true,
    description: 'Require a documented reason for manual attendance corrections',
  },
} as const satisfies Record<string, SettingDefinition>;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;

export const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS) as SettingKey[];
