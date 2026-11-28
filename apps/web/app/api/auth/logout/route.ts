import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, API_INTERNAL_URL, REFRESH_COOKIE } from '@/lib/session';
import { clearAuthCookies } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (accessToken && refreshToken) {
    try {
      await fetch(`${API_INTERNAL_URL}/auth/logout`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
      });
    } catch {
      // Local session is still cleared even if the API is unreachable.
    }
  }

  const response = NextResponse.json({ success: true });
  clearAuthCookies(response);
  return response;
}
