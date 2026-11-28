import { NextResponse, type NextRequest } from 'next/server';
import { API_INTERNAL_URL } from '@/lib/session';
import { applyAuthCookies, jsonError } from '@/lib/server-auth';
import type { AuthTokens } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: { email?: unknown; password?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; password?: unknown };
  } catch {
    return jsonError('Invalid request body', 400);
  }

  if (typeof body.email !== 'string' || typeof body.password !== 'string') {
    return jsonError('Email and password are required', 400);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${API_INTERNAL_URL}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ email: body.email, password: body.password }),
      cache: 'no-store',
    });
  } catch {
    return jsonError('Authentication service is unavailable', 502);
  }

  const text = await upstream.text();
  const contentType = upstream.headers.get('content-type') ?? 'application/json';

  if (!upstream.ok) {
    return new NextResponse(text, { status: upstream.status, headers: { 'content-type': contentType } });
  }

  let tokens: AuthTokens;
  try {
    tokens = JSON.parse(text) as AuthTokens;
  } catch {
    return jsonError('Authentication service returned an invalid response', 502);
  }
  if (!tokens.accessToken || !tokens.refreshToken || !tokens.user) {
    return jsonError('Authentication service returned an invalid response', 502);
  }

  const response = NextResponse.json({ user: tokens.user });
  applyAuthCookies(response, tokens);
  return response;
}
