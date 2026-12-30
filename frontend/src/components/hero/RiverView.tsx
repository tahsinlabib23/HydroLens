import { useEffect, useRef, useState, type RefObject } from 'react';
import { useReducedMotion } from '../../hooks/useMedia';
import type { River } from './scene/createRiver';

/** Height of the season bar and the dock below the free part of the river, in pixels. */
const BARS = 200;

/**
 * The river behind the opening words. The living scene is fetched after the words paint and fades in over the dark
 * ground when its first picture is drawn.
 */
export function RiverView({
  month,
  active,
  horizonAt,
  ready,
  onReady,
}: {
  month: number;
  /** false while the screen is left or covered: the scene then holds still and costs nothing */
  active: boolean;
  /** The horizon runs behind this element, so that the words stand in the sky and the boats below them. */
  horizonAt: RefObject<HTMLElement>;
  ready: boolean;
  onReady: (ready: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const holder = useRef<HTMLDivElement>(null);
  const [river, setRiver] = useState<River | null>(null);
  const firstMonth = useRef(month);
  firstMonth.current = month;

  useEffect(() => {
    const gone = new AbortController();
    // A new canvas each time: a canvas cannot be used again after its 3D memory has been given back
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full';
    let built: River | null = null;
    const giveUp = () => {
      setRiver(null);
      onReady(false);
      canvas.remove();
    };
    const start = async () => {
      const { createRiver } = await import('./scene/createRiver');
      if (gone.signal.aborted) return;
      const made = await createRiver(canvas, { month: firstMonth.current, still: reduced, signal: gone.signal, onFirstPicture: () => onReady(true), onLost: giveUp });
      if (!made || gone.signal.aborted) return made?.dispose();
      built = made;
      holder.current?.append(canvas);
      setRiver(made);
    };
    // the words are painted first, then the scene is fetched
    const timer = window.setTimeout(() => void start().catch(() => undefined), 80);
    return () => {
      window.clearTimeout(timer);
      gone.abort();
      built?.dispose();
      canvas.remove();
      setRiver(null);
      onReady(false);
    };
  }, [reduced, onReady]);

  useEffect(() => river?.setMonth(month), [river, month]);

  useEffect(() => {
    const box = holder.current;
    const mark = horizonAt.current;
    if (!river || !box || !mark) return;
    const fit = () => {
      const texts = [...(mark.parentElement?.children ?? [])].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== mark);
      const front = {
        width: Math.max(...texts.map((e) => e.offsetWidth)) / box.clientWidth,
        lowWidth: (texts.at(-1)?.offsetWidth ?? 0) / box.clientWidth,
        bottom: Math.max(...texts.map((e) => e.offsetTop + e.offsetHeight)) / box.clientHeight,
        freeFrom: (mark.offsetTop + mark.offsetHeight + 4) / box.clientHeight,
        freeTo: 1 - BARS / box.clientHeight,
      };
      river.setView(box.clientWidth, box.clientHeight, (mark.offsetTop + mark.offsetHeight * 0.52) / box.clientHeight, front);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    // the words above it grow and shrink with the language, the module and the font
    if (mark.parentElement) for (const words of mark.parentElement.children) watch.observe(words);
    return () => watch.disconnect();
  }, [river, horizonAt]);

  useEffect(() => {
    if (!river) return;
    const update = () => river.setRunning(active && !document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [river, active]);

  useEffect(() => {
    if (!river || reduced || !window.matchMedia('(hover: hover)').matches) return;
    const move = (e: PointerEvent) => river.lean((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, [river, reduced]);

  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
      <div className={`hero-loading absolute inset-0 transition-opacity duration-[700ms] ease-river ${ready ? 'opacity-0' : 'opacity-100'}`} />
      <div ref={holder} className={`absolute inset-0 transition-opacity duration-[700ms] ease-river ${ready ? 'opacity-100' : 'opacity-0'}`} />
      <div className="hero-grade is-scene absolute inset-0" />
    </div>
  );
}
