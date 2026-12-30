import { useEffect, type RefObject } from 'react';

/** The parts above are still loading when the page opens and push everything down for a while. */
const SETTLING_MS = 6000;

/**
 * Brings a tool into view when the user comes back to it from the map, and keeps it there while the page above is still
 * filling. Stops at once when the user scrolls or presses something.
 */
export function useBringBack(tool: RefObject<HTMLElement>, wanted: boolean) {
  useEffect(() => {
    const element = tool.current;
    const page = element?.closest('.page-scroll');
    if (!wanted || !element || !page) return;
    const show = () => element.scrollIntoView({ block: 'start' });
    const watcher = new ResizeObserver(show);
    [...page.querySelectorAll('section')].forEach((part) => watcher.observe(part));
    const stop = () => {
      watcher.disconnect();
      window.clearTimeout(timer);
      hands.forEach((name) => page.removeEventListener(name, stop));
    };
    const hands = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const timer = window.setTimeout(stop, SETTLING_MS);
    hands.forEach((name) => page.addEventListener(name, stop, { passive: true }));
    show();
    return stop;
    // only when the page opens: later changes are made here, not on the map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
