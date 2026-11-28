export const PERMISSIONS = {
  PARTICIPANTS_READ: 'participants:read',
  PARTICIPANTS_MANAGE: 'participants:manage',
  CLASSES_READ: 'classes:read',
  CLASSES_MANAGE: 'classes:manage',
  STATIONS_READ: 'stations:read',
  STATIONS_MANAGE: 'stations:manage',
  STATIONS_OPERATE: 'stations:operate',
  ATTENDANCE_READ: 'attendance:read',
  ATTENDANCE_MANUAL: 'attendance:create:manual',
  ATTENDANCE_CAMERA: 'attendance:create:camera',
  ATTENDANCE_VERIFY: 'attendance:verify',
  ATTENDANCE_CORRECT: 'attendance:correct',
  BIOMETRIC_READ: 'biometric:read',
  BIOMETRIC_MANAGE: 'biometric:manage',
  BIOMETRIC_ENROLL: 'biometric:enroll',
  BIOMETRIC_DELETE: 'biometric:delete',
  POLICIES_READ: 'policies:read',
  POLICIES_MANAGE: 'policies:manage',
  REPORTS_READ: 'reports:read',
  REPORTS_EXPORT: 'reports:export',
  AUDIT_READ: 'audit:read',
  USERS_MANAGE: 'users:manage',
  SETTINGS_MANAGE: 'settings:manage',
  INTEGRATIONS_MANAGE: 'integrations:manage',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: PermissionCode[] = Object.values(PERMISSIONS);

export const ROLE_CODES = {
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
  ATTENDANCE_ADMIN: 'ATTENDANCE_ADMIN',
  ATTENDANCE_STAFF: 'ATTENDANCE_STAFF',
  TEACHER: 'TEACHER',
  PARENT: 'PARENT',
  BIOMETRIC_ADMIN: 'BIOMETRIC_ADMIN',
} as const;

export type RoleCode = (typeof ROLE_CODES)[keyof typeof ROLE_CODES];

/** Roles that may see school-wide attendance/participant information. */
export const PRIVILEGED_ROLES: string[] = [
  ROLE_CODES.SYSTEM_ADMIN,
  ROLE_CODES.ATTENDANCE_ADMIN,
  ROLE_CODES.ATTENDANCE_STAFF,
  ROLE_CODES.BIOMETRIC_ADMIN,
];

export const PERMISSION_DESCRIPTIONS: Record<PermissionCode, string> = {
  [PERMISSIONS.PARTICIPANTS_READ]: 'View participant profiles',
  [PERMISSIONS.PARTICIPANTS_MANAGE]: 'Create and edit participants',
  [PERMISSIONS.CLASSES_READ]: 'View classes',
  [PERMISSIONS.CLASSES_MANAGE]: 'Create and edit classes',
  [PERMISSIONS.STATIONS_READ]: 'View attendance stations',
  [PERMISSIONS.STATIONS_MANAGE]: 'Create and edit attendance stations',
  [PERMISSIONS.STATIONS_OPERATE]: 'Operate an attendance station',
  [PERMISSIONS.ATTENDANCE_READ]: 'View attendance records',
  [PERMISSIONS.ATTENDANCE_MANUAL]: 'Register attendance manually',
  [PERMISSIONS.ATTENDANCE_CAMERA]: 'Start camera identification',
  [PERMISSIONS.ATTENDANCE_VERIFY]: 'Confirm a camera identification',
  [PERMISSIONS.ATTENDANCE_CORRECT]: 'Correct or void attendance records',
  [PERMISSIONS.BIOMETRIC_READ]: 'View biometric authorization status',
  [PERMISSIONS.BIOMETRIC_MANAGE]: 'Record or revoke biometric authorization',
  [PERMISSIONS.BIOMETRIC_ENROLL]: 'Enroll biometric templates',
  [PERMISSIONS.BIOMETRIC_DELETE]: 'Request and confirm biometric deletion',
  [PERMISSIONS.POLICIES_READ]: 'View attendance policies',
  [PERMISSIONS.POLICIES_MANAGE]: 'Configure attendance policies',
  [PERMISSIONS.REPORTS_READ]: 'View reports',
  [PERMISSIONS.REPORTS_EXPORT]: 'Export reports',
  [PERMISSIONS.AUDIT_READ]: 'View audit history',
  [PERMISSIONS.USERS_MANAGE]: 'Manage user accounts and roles',
  [PERMISSIONS.SETTINGS_MANAGE]: 'Manage system settings',
  [PERMISSIONS.INTEGRATIONS_MANAGE]: 'Manage integrations',
};
