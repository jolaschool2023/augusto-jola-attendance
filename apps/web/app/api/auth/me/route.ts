import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, API_INTERNAL_URL, REFRESH_COOKIE } from '@/lib/session';
import { applyAuthCookies, clearAuthCookies, jsonError, refreshSession } from '@/lib/server-auth';
import type { AuthTokens, SafeUser } from '@/lib/types';

export const dynamic = 'force-dynamic';

async function fetchMe(accessToken: string): Promise<Response> {
  return fetch(`${API_INTERNAL_URL}/auth/me`, {
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
    cache: 'no-store',
  });
}

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  let tokens: AuthTokens | null = null;

  if (accessToken) {
    try {
      const upstream = await fetchMe(accessToken);
      if (upstream.ok) {
        return NextResponse.json((await upstream.json()) as SafeUser);
      }
      if (upstream.status !== 401) {
        return jsonError('Unable to load the current session', upstream.status);
      }
    } catch {
      return jsonError('Authentication service is unavailable', 502);
    }
  }

  if (refreshToken) {
    tokens = await refreshSession(refreshToken);
    if (tokens) {
      const response = NextResponse.json(tokens.user);
      applyAuthCookies(response, tokens);
      return response;
    }
  }

  const response = jsonError('Not authenticated', 401);
  clearAuthCookies(response);
  return response;
}
