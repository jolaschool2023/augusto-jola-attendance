import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, API_INTERNAL_URL, REFRESH_COOKIE } from '@/lib/session';
import { applyAuthCookies, clearAuthCookies, jsonError, refreshSession } from '@/lib/server-auth';
import type { AuthTokens } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'content-type',
  'if-none-match',
];

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-disposition',
  'cache-control',
  'etag',
  'last-modified',
];

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

async function callUpstream(
  request: NextRequest,
  target: URL,
  accessToken: string | null,
  body: ArrayBuffer | null,
): Promise<Response> {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);

  return fetch(target, {
    method: request.method,
    headers,
    body: body && body.byteLength > 0 ? body : undefined,
    cache: 'no-store',
    redirect: 'manual',
  });
}

async function forwardResponse(upstream: Response): Promise<NextResponse> {
  const body = await upstream.arrayBuffer();
  const headers = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('x-content-type-options', 'nosniff');
  return new NextResponse(body.byteLength > 0 ? body : null, {
    status: upstream.status,
    headers,
  });
}

async function handle(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const { path } = await context.params;
  const target = new URL(`${API_INTERNAL_URL}/${path.map(encodeURIComponent).join('/')}`);
  request.nextUrl.searchParams.forEach((value, key) => target.searchParams.append(key, value));

  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value ?? null;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value ?? null;

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const body = hasBody ? await request.arrayBuffer() : null;

  let upstream: Response;
  try {
    upstream = await callUpstream(request, target, accessToken, body);
  } catch {
    return jsonError('The attendance service is unavailable', 502);
  }

  let refreshed: AuthTokens | null = null;

  if (upstream.status === 401 && refreshToken) {
    refreshed = await refreshSession(refreshToken);
    if (refreshed) {
      try {
        upstream = await callUpstream(request, target, refreshed.accessToken, body);
      } catch {
        return jsonError('The attendance service is unavailable', 502);
      }
    }
  }

  const response = await forwardResponse(upstream);

  if (refreshed) {
    applyAuthCookies(response, refreshed);
  } else if (upstream.status === 401 && !refreshToken) {
    clearAuthCookies(response);
  }

  return response;
}

export async function GET(request: NextRequest, context: RouteContext) {
  return handle(request, context);
}

export async function POST(request: NextRequest, context: RouteContext) {
  return handle(request, context);
}

export async function PUT(request: NextRequest, context: RouteContext) {
  return handle(request, context);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  return handle(request, context);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  return handle(request, context);
}
