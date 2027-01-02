import { useState, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * Reading single values off a drawing: the pointer picks the nearest of `count` steps between `left` and `right`
 * (pixels inside the element), the arrow keys move step by step. Null while nobody is reading.
 */
export function useProbe({ count, left, right, start, page = 8 }: { count: number; left: number; right: number; start: number; page?: number }) {
  const [at, setAt] = useState<number | null>(null);
  const inside = (i: number) => Math.max(0, Math.min(count - 1, i));
  const pick = (event: PointerEvent<HTMLElement>) => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setAt(inside(Math.floor(((x - left) / Math.max(1, right - left)) * count)));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const now = at ?? start;
    const next = { ArrowRight: now + 1, ArrowLeft: now - 1, PageUp: now + page, PageDown: now - page, Home: 0, End: count - 1 }[event.key];
    if (event.key === 'Escape') setAt(null);
    if (next === undefined) return;
    event.preventDefault();
    setAt(inside(next));
  };
  // a finger leaves after every tap, and what it chose has to stay
  return {
    at: at === null ? null : inside(at),
    handlers: { onPointerMove: pick, onPointerDown: pick, onPointerLeave: (event: PointerEvent) => event.pointerType === 'mouse' && setAt(null), onFocus: () => setAt((now) => now ?? inside(start)), onBlur: () => setAt(null), onKeyDown },
  };
}
