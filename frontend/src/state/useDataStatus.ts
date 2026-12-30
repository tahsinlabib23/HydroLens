import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';

export type Freshness = Awaited<ReturnType<typeof api.getRefreshStatus>>;

/** Whether the server answers, and how old its own maps are. Asked again every minute while the page is in view. */
export function useDataStatus() {
  const [apiOnline, setApiOnline] = useState<boolean | null>(null); // null: not known yet
  const [freshness, setFreshness] = useState<Freshness | null>(null);

  const check = useCallback(() => {
    api.getRefreshStatus().then(
      (status) => {
        setFreshness(status);
        setApiOnline(true);
      },
      () => {
        setFreshness(null);
        api.getHealth().then(() => setApiOnline(true), () => setApiOnline(false));
      },
    );
  }, []);

  useEffect(() => {
    check();
    const timer = window.setInterval(() => {
      if (!document.hidden) check();
    }, 60_000);
    window.addEventListener('online', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [check]);

  return { apiOnline, freshness, checkConnection: check };
}
