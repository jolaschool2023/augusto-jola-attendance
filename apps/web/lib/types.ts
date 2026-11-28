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

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ClassSummary {
  id: string;
  code: string;
  name: string;
  academicYear: string;
  level: string | null;
  active: boolean;
}

export interface Participant {
  id: string;
  schoolId: string;
  type: 'STUDENT' | 'TEACHER';
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  status: string;
  dateOfBirth?: string | null;
  notes?: string | null;
  studentProfile?: {
    classId: string | null;
    enrollmentStatus: string;
    class?: ClassSummary | null;
  } | null;
  teacherProfile?: { employmentStatus: string; title?: string | null } | null;
  teacherAssignments?: { class: ClassSummary }[];
  biometricAuthorization?: {
    id: string;
    status: string;
    lawfulBasis: string;
    guardianConsentRequired: boolean;
    guardianConsentObtained: boolean;
    validFrom: string;
    validUntil: string | null;
    withdrawnAt: string | null;
  } | null;
  guardianLinks?: {
    id: string;
    relationship: string;
    isPrimary: boolean;
    parentUser: { id: string; email: string; firstName: string; lastName: string };
  }[];
}

export interface SchoolClass {
  id: string;
  code: string;
  name: string;
  academicYear: string;
  level: string | null;
  active: boolean;
  students?: {
    participant: { id: string; schoolId: string; firstName: string; lastName: string; status: string };
  }[];
  teacherAssignments?: {
    participant: { id: string; schoolId: string; firstName: string; lastName: string };
  }[];
}

export interface AttendanceParticipant {
  id: string;
  schoolId: string;
  firstName: string;
  lastName: string;
  type: 'STUDENT' | 'TEACHER';
  status: string;
  studentProfile?: { classId: string | null; class?: ClassSummary | null } | null;
}

export interface AttendanceRecord {
  id: string;
  participantId: string;
  eventType: 'ENTRY' | 'EXIT';
  schoolDate: string;
  occurredAt: string;
  method: 'CAMERA' | 'MANUAL';
  status: string;
  confirmationStatus: string;
  note: string | null;
  reason: string | null;
  recognitionScore: number | null;
  voidedAt: string | null;
  participant: AttendanceParticipant;
  station?: { id: string; code: string; name: string; location: string | null } | null;
  createdBy?: { id: string; email: string; firstName: string; lastName: string } | null;
  verifiedBy?: { id: string; email: string; firstName: string; lastName: string } | null;
  corrections?: AttendanceCorrection[];
  _count?: { corrections: number };
}

export interface AttendanceCorrection {
  id: string;
  reason: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  createdAt: string;
  correctedBy: { id: string; email: string; firstName: string; lastName: string };
}

export interface Station {
  id: string;
  code: string;
  name: string;
  location: string | null;
  status: string;
  lastSeenAt: string | null;
}

export interface Policy {
  id: string;
  code: string;
  name: string;
  participantType: 'STUDENT' | 'TEACHER';
  requireEntry: boolean;
  requireExit: boolean;
  allowMultipleEntries: boolean;
  allowExitWithoutEntry: boolean;
  requireReasonForManual: boolean;
  lateAfterLocal: string | null;
  earlyExitBeforeLocal: string | null;
  active: boolean;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

export interface SettingView {
  key: string;
  value: string | number | boolean;
  type: 'string' | 'number' | 'boolean';
  description: string;
  updatedAt: string | null;
}

export interface AuditLog {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  metadata: unknown;
  ip: string | null;
  createdAt: string;
  actor?: { id: string; email: string; firstName: string; lastName: string } | null;
}

export interface BiometricAuthorization {
  id: string;
  participantId: string;
  status: string;
  lawfulBasis: string;
  consentEvidenceRef: string | null;
  guardianConsentRequired: boolean;
  guardianConsentObtained: boolean;
  validFrom: string;
  validUntil: string | null;
  withdrawnAt: string | null;
  participant: {
    id: string;
    schoolId: string;
    firstName: string;
    lastName: string;
    type: string;
    status: string;
  };
  biometricTemplate: {
    id: string;
    status: string;
    algorithm: string;
    algorithmVersion: string;
    qualityScore: number | null;
    enrolledAt: string;
    lastUsedAt: string | null;
    deletionRequestedAt: string | null;
    deletedAt: string | null;
  } | null;
}

export interface AttendanceReport {
  generatedAt: string;
  schoolName: string;
  timezone: string;
  summary: {
    total: number;
    corrected: number;
    byStatus: Record<string, number>;
    byMethod: Record<string, number>;
    byEventType: Record<string, number>;
  };
  rows: {
    date: string;
    time: string;
    schoolId: string;
    participant: string;
    type: string;
    className: string;
    eventType: string;
    status: string;
    expectedTime: string | null;
    lateMinutes: number | null;
    method: string;
    station: string;
    recordedBy: string;
    verifiedBy: string;
    corrected: string;
    voided: string;
  }[];
}

export interface ArrivalsReport {
  generatedAt: string;
  schoolName: string;
  timezone: string;
  filters: {
    date?: string;
    from?: string;
    to?: string;
    participantId?: string;
    classId?: string;
    onlyLate?: boolean;
  };
  summary: {
    totalEntries: number;
    onTime: number;
    late: number;
    withoutPolicy: number;
    averageLateMinutes: number;
    maxLateMinutes: number;
  };
  rows: {
    participantId: string;
    classId: string | null;
    date: string;
    entryTime: string;
    schoolId: string;
    participant: string;
    className: string;
    expectedTime: string | null;
    lateMinutes: number | null;
    status: string;
    method: string;
    station: string;
    recordedBy: string;
  }[];
}

export interface IdentifyResponse {
  decision: 'MATCH' | 'NO_MATCH' | 'UNCERTAIN' | 'NO_FACE' | 'MULTIPLE_FACES' | 'LOW_QUALITY';
  requiresConfirmation: boolean;
  message: string;
  expiresIn?: number;
  verificationToken?: string;
  score?: number | null;
  candidate?: {
    participantId: string;
    schoolId: string;
    firstName: string;
    lastName: string;
    type: string;
    className: string | null;
  };
}

export interface RoleOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
}
