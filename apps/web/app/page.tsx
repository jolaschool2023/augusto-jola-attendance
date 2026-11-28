import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, parseSession } from '@/lib/session';

export default async function HomePage() {
  const store = await cookies();
  const user = parseSession(store.get(SESSION_COOKIE)?.value);
  redirect(user ? '/dashboard' : '/login');
}
