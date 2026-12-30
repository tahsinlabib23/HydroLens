import { useRef, useState } from 'react';
import { api, ApiError } from '../../api/client';
import { setUser } from '../../utils/session';

/** One request at a time: a second press while the first is under way does nothing. */
export function useSending() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const under = useRef(false);
  const send = async (work: () => Promise<void>) => {
    if (under.current) return;
    under.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      // an admin changed the role while this page was open: show the desk of the new role
      if (problem instanceof ApiError && problem.code === 'role_too_low') void api.me().then(({ user }) => setUser(user), () => {});
    } finally {
      under.current = false;
      setBusy(false);
    }
  };
  return { busy, error, setError, send };
}
