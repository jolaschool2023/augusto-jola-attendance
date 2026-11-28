import type { SafeUser } from './types';

export const ACCESS_COOKIE = 'jola_access';
export const REFRESH_COOKIE = 'jola_refresh';
export const SESSION_COOKIE = 'jola_session';

export const API_INTERNAL_URL = (
  process.env.API_INTERNAL_URL ?? 'http://localhost:3001/api/v1'
).replace(/\/+$/, '');

export const REFRESH_MAX_AGE = 7 * 24 * 60 * 60;

export function secureCookies(): boolean {
  return process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
}

export function parseSession(value: string | undefined): SafeUser | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(value)) as SafeUser;
    if (!parsed || typeof parsed !== 'object' || !parsed.id) return null;
    return parsed;
  } catch {
    return null;
  }
}
