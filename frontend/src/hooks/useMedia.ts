import { useSyncExternalStore } from 'react';

/** True while a CSS media query matches. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    () => window.matchMedia(query).matches,
  );
}

/** The width at which the design changes to its phone layout. */
export const usePhone = () => useMedia('(max-width: 720px)');
/** A phone held sideways: room for one row of controls above and one below, as --bar and --dock in index.css. */
export const useLow = () => useMedia('(max-height: 500px) and (min-width: 600px)');
export const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)');
