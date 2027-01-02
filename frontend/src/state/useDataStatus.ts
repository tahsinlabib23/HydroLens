import { useCallback, useEffect, useState } from 'react';
import { api, isOffline } from '../api/client';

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
        // a refusal or an error is an answer too: only silence means that there is no connection
        api.getHealth().then(() => setApiOnline(true), (error) => setApiOnline(!isOffline(error)));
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
