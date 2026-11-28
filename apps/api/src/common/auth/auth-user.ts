export interface AuthUser {
  userId: string;
  email: string;
  roles: string[];
  permissions: string[];
  participantId: string | null;
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  roles: string[];
  permissions: string[];
  participantId: string | null;
  type: 'access';
}

export interface VerificationTokenPayload {
  sub: string;
  participantId: string;
  stationId: string;
  eventType: 'ENTRY' | 'EXIT';
  score: number;
  decision: string;
  type: 'attendance-verification';
}
