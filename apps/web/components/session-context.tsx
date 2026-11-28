'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { SafeUser } from '@/lib/types';

const SessionContext = createContext<SafeUser | null>(null);

export function SessionProvider({ user, children }: { user: SafeUser; children: ReactNode }) {
  return <SessionContext.Provider value={user}>{children}</SessionContext.Provider>;
}

export function useSession(): SafeUser {
  const user = useContext(SessionContext);
  if (!user) throw new Error('useSession must be used inside the authenticated application shell');
  return user;
}

export function usePermission(permission: string): boolean {
  return useSession().permissions.includes(permission);
}
