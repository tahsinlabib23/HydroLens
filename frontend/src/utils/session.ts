import { useSyncExternalStore } from 'react';
import { api, type Role, type SessionUser } from '../api/client';

// Who is logged in, for every part of the page. The server decides what is allowed; this only decides what is shown.
const RANK: Record<Role, number> = { field_inspector: 1, upazila_reviewer: 2, agency_admin: 3 };
let state: { user: SessionUser | null; ready: boolean } = { user: null, ready: false };
const listeners = new Set<() => void>();

// Every question about the login has a number: an answer that comes after a newer question, or after a login or logout
// made here, is out of date.
let asked = 0;
let again = 0;
const ASK_AGAIN_MS = 15_000;

const show = (next: typeof state) => {
  const same = state.ready && next.ready && JSON.stringify(state.user) === JSON.stringify(next.user);
  if (same) return;
  state = next;
  listeners.forEach((f) => f());
};

// the other tabs of this browser share the login
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('hydrolens-session') : null;

/** After a login, a logout or a change of the own account. */
export function setUser(user: SessionUser | null) {
  asked += 1;
  window.clearTimeout(again);
  show({ user, ready: true });
  tabs?.postMessage('changed');
}

/** A question that failed does not log anybody out: it is asked again a little later. */
function refresh(): Promise<void> {
  const mine = ++asked;
  window.clearTimeout(again);
  return api.me().then(
    (answer) => {
      if (mine === asked) show({ user: answer.user, ready: true });
    },
    () => {
      if (mine !== asked) return;
      show({ ...state, ready: true });
      again = window.setTimeout(() => void refresh(), ASK_AGAIN_MS);
    },
  );
}

let started = false;
function subscribe(f: () => void) {
  listeners.add(f);
  if (!started) {
    started = true;
    void refresh();
    window.addEventListener('login-ended', () => { if (state.user) void refresh(); });
    window.addEventListener('online', () => void refresh());
    // somebody else may have logged in on another tab, or the login may have run out
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
    if (tabs) tabs.onmessage = () => void refresh();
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
