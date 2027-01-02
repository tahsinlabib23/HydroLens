import { useCallback, useEffect, useRef, useState } from 'react';
import { readRoute, writeRoute, type Route } from './route.ts';

/**
 * The screen on show, kept in the address so Back, Forward, reload and shared links work.
 * `onBrowse` is told when the browser changed the address, in the same step as the new route.
 */
export function useRoute(onBrowse: (route: Route) => void) {
  const [route, setRoute] = useState<Route>(() => readRoute(window.location.hash));

  const tell = useRef(onBrowse);
  tell.current = onBrowse;
  useEffect(() => {
    const read = () => {
      const next = readRoute(window.location.hash);
      setRoute(next);
      tell.current(next);
    };
    window.addEventListener('popstate', read);
    window.addEventListener('hashchange', read);
    return () => {
      window.removeEventListener('popstate', read);
      window.removeEventListener('hashchange', read);
    };
  }, []);

  const go = useCallback((next: Route, replace = false) => {
    const address = writeRoute(next);
    if (address !== (window.location.hash || '#/')) {
      window.history[replace ? 'replaceState' : 'pushState'](null, '', address);
    }
    setRoute((now) => (now.stage === next.stage && now.place === next.place && now.area === next.area ? now : next));
  }, []);

  return { route, go };
}
