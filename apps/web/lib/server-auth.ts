import { NextResponse } from 'next/server';
import {
  ACCESS_COOKIE,
  API_INTERNAL_URL,
  REFRESH_COOKIE,
  REFRESH_MAX_AGE,
  SESSION_COOKIE,
  secureCookies,
} from './session';
import type { AuthTokens } from './types';

const ACCESS_FALLBACK_MAX_AGE = 15 * 60;

function cookieOptions(maxAge: number, httpOnly: boolean) {
  return {
    httpOnly,
    secure: secureCookies(),
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export function applyAuthCookies(response: NextResponse, tokens: AuthTokens): void {
  const accessMaxAge = Math.max(60, tokens.expiresIn || ACCESS_FALLBACK_MAX_AGE);
  response.cookies.set(ACCESS_COOKIE, tokens.accessToken, cookieOptions(accessMaxAge, true));
  response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(REFRESH_MAX_AGE, true));
  response.cookies.set(
    SESSION_COOKIE,
    encodeURIComponent(JSON.stringify(tokens.user)),
    cookieOptions(REFRESH_MAX_AGE, false),
  );
}

export function clearAuthCookies(response: NextResponse): void {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, SESSION_COOKIE]) {
    response.cookies.set(name, '', {
      ...cookieOptions(0, name !== SESSION_COOKIE),
      expires: new Date(0),
    });
  }
}

export async function refreshSession(refreshToken: string): Promise<AuthTokens | null> {
  try {
    const response = await fetch(`${API_INTERNAL_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as AuthTokens;
    if (!payload?.accessToken || !payload?.refreshToken || !payload?.user) return null;
    return payload;
  } catch {
    return null;
  }
}

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ message }, { status });
}
