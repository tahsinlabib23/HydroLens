import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../hooks/useMedia';
import type { River } from './scene/createRiver';
import { layStill } from './still.ts';

const STILL = {
  wide: new URL('../../assets/river/still/wide.webp', import.meta.url).href,
  tablet: new URL('../../assets/river/still/tablet.webp', import.meta.url).href,
  phone: new URL('../../assets/river/still/phone.webp', import.meta.url).href,
};

/** Height of the season bar and the dock below the free part of the river, in pixels. */
const BARS = 200;

/**
 * The river behind the opening words. Its first moment is there at once as a picture; the living scene takes over from
 * exactly the same view when it is ready. Devices that cannot draw the scene keep the picture.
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
  horizonAt: HTMLElement | null;
  ready: boolean;
  onReady: (ready: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const holder = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLImageElement>(null);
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
    // the words and the still are painted first
    const timer = window.setTimeout(() => void start().catch(() => undefined), 0);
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

  // before the browser paints, so that the picture never jumps
  useLayoutEffect(() => {
    const box = holder.current;
    const picture = still.current;
    if (!box || !picture || !horizonAt) return;
    const lay = () => {
      if (!box.clientHeight) return;
      const { width, height, left, top } = layStill(box.clientWidth, box.clientHeight, (horizonAt.offsetTop + horizonAt.offsetHeight * 0.52) / box.clientHeight);
      box.parentElement?.style.setProperty('--line', `${((top + height / 2) / box.clientHeight) * 100}%`);
      Object.assign(picture.style, { width: `${width}px`, height: `${height}px`, left: `${left}px`, top: `${top}px` });
    };
    lay();
    const watch = new ResizeObserver(lay);
    watch.observe(box);
    if (horizonAt.parentElement) for (const words of horizonAt.parentElement.children) watch.observe(words);
    return () => watch.disconnect();
  }, [horizonAt]);

  useEffect(() => {
    const box = holder.current;
    const mark = horizonAt;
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
    <div aria-hidden="true" className="river-ground absolute inset-0 overflow-hidden">
      <picture>
        <source media="(max-aspect-ratio: 62/100)" srcSet={STILL.phone} />
        <source media="(max-aspect-ratio: 110/100)" srcSet={STILL.tablet} />
        <img ref={still} src={STILL.wide} alt="" decoding="sync" className="absolute max-w-none" />
      </picture>
      <div ref={holder} className={`absolute inset-0 transition-opacity duration-[700ms] ease-river ${ready ? 'opacity-100' : 'opacity-0'}`} />
      <div className="hero-grade absolute inset-0" />
    </div>
  );
}
