import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Shell } from '@/components/shell';
import { SessionProvider } from '@/components/session-context';
import { SESSION_COOKIE, parseSession } from '@/lib/session';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const user = parseSession(store.get(SESSION_COOKIE)?.value);
  if (!user) redirect('/login');
  return (
    <SessionProvider user={user}>
      <Shell user={user}>{children}</Shell>
    </SessionProvider>
  );
}
