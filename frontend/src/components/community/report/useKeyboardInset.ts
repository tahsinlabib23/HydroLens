import { useEffect, useState } from 'react';

/** Smaller changes are the address bar of the browser moving, not a keyboard. */
const LEAST = 120;

/** Height of the phone's on-screen keyboard: it lies over the page, and would cover the Send button. */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = () => {
      const covered = view.scale > 1.05 ? 0 : window.innerHeight - view.height - view.offsetTop;
      setInset(covered > LEAST ? Math.round(covered) : 0);
    };
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
    };
  }, []);
  return inset;
}
