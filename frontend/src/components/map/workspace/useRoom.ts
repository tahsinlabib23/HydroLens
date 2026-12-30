import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Height of a box that grows and shrinks with what is in it. `hold`: keep the last height for now. */
export function useHeight<T extends HTMLElement>(hold = false): [RefObject<T>, number] {
  const box = useRef<T>(null);
  const [height, setHeight] = useState(0);
  const held = useRef(hold);
  held.current = hold;
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () => {
      if (!held.current) setHeight(Math.round(node.offsetHeight));
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);
  return [box, height];
}

const KEY = 'hydrolens_place_file';

/**
 * Whether the place file is open: as the visitor left it. At first only very wide screens show it, elsewhere its tab
 * with the two numbers leaves the river in full view.
 */
export function usePlaceFile(roomy: boolean, veryWide: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    if (!roomy) return false;
    try {
      const left = localStorage.getItem(KEY);
      return left ? left === 'open' : veryWide;
    } catch {
      return veryWide;
    }
  });
  const change = (next: boolean) => {
    setOpen(next);
    if (!roomy) return; // on a small screen it is opened for a moment, not for good
    try {
      localStorage.setItem(KEY, next ? 'open' : 'closed');
    } catch {
      // private window: it is only not remembered
    }
  };
  return [open, change];
}
