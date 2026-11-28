'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, Card, Field, Input } from '@/components/ui';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
        credentials: 'same-origin',
      });
      const payload = (await response.json()) as { message?: string; user?: { roles: string[] } };
      if (!response.ok) {
        throw new Error(
          typeof payload.message === 'string' ? payload.message : 'Unable to sign in',
        );
      }
      const next = params.get('next');
      const destination =
        next && next.startsWith('/') && !next.startsWith('//')
          ? next
          : payload.user?.roles.includes('PARENT') &&
              !payload.user.roles.some((role) => role !== 'PARENT')
            ? '/portal'
            : '/dashboard';
      router.replace(destination);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-white to-brand-50 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">
            JS
          </div>
          <h1 className="text-2xl font-semibold text-slate-900">JOLA SCHOOL</h1>
          <p className="mt-1 text-sm text-slate-600">Attendance management platform</p>
        </div>
        <Card>
          <form onSubmit={submit} className="space-y-4">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Field label="Email address" htmlFor="email">
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@jola.school"
              />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Signing in…' : 'Sign in'}
            </Button>
            <p className="text-center text-xs text-slate-500">
              Access is role-based. Contact the school administrator if you cannot sign in.
            </p>
          </form>
        </Card>
        <p className="mt-4 text-center text-xs text-slate-500">
          Biometric processing is enabled by project decision. Recognition always requires a
          consented authorization and staff confirmation. Manual attendance is available.
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}
