import { useSyncExternalStore } from 'react';
import { api, type Role, type SessionUser } from '../api/client';

// Who is logged in, for every part of the page. The server decides what is allowed; this only decides what is shown.
const RANK: Record<Role, number> = { field_inspector: 1, upazila_reviewer: 2, agency_admin: 3 };
let state: { user: SessionUser | null; ready: boolean } = { user: null, ready: false };
const listeners = new Set<() => void>();

export function setUser(user: SessionUser | null) {
  state = { user, ready: true };
  listeners.forEach((f) => f());
}

const refresh = () => api.me().then((r) => setUser(r.user)).catch(() => setUser(null));

let started = false;
function subscribe(f: () => void) {
  listeners.add(f);
  if (!started) {
    started = true;
    refresh();
    window.addEventListener('login-ended', () => { if (state.user) refresh(); });
  }
  return () => { listeners.delete(f); };
}

export const useSession = () => useSyncExternalStore(subscribe, () => state);

/** The official who is logged in and may work, or null. */
export function useUser(): SessionUser | null {
  const { user } = useSession();
  return user && !user.must_change_password ? user : null;
}

export function useCan(role: Role): boolean {
  const user = useUser();
  return !!user && RANK[user.role] >= RANK[role];
}
