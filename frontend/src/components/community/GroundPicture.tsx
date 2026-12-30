import { useEffect, useRef, useState, type ReactNode } from 'react';
import { drawSatellite } from '../map/satelliteFile';
import type { View } from './ground';

/** Drawn a little before it scrolls into view. */
const AHEAD = '300px';

/**
 * A satellite picture of a spot, from the file that ships with the app. The picture fills its box; what is drawn on top
 * gets the box's height divided by its width, to place points with placeOnPicture().
 */
export function GroundPicture({ view, label, className = '', children }: { view: View; label: string; className?: string; children?: (heightByWidth: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [near, setNear] = useState(false);
  const [state, setState] = useState<'waiting' | 'shown' | 'none'>('waiting');
  const [lat, lon] = view.centre;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    measure.observe(el);
    const watch = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: AHEAD });
    watch.observe(el);
    return () => {
      measure.disconnect();
      watch.disconnect();
    };
  }, []);

  const w = size?.w || 0;
  const h = size?.h || 0;
  useEffect(() => {
    const el = canvas.current;
    if (!el || !near || !w || !h) return;
    const stop = new AbortController();
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    // drawn aside, then shown at once: no tiles popping in
    const next = document.createElement('canvas');
    next.width = Math.round(w * scale);
    next.height = Math.round(h * scale);
    drawSatellite(next, [lat, lon], view.metres, stop.signal).then(
      (ok) => {
        if (stop.signal.aborted) return;
        if (ok) {
          el.width = next.width;
          el.height = next.height;
          el.getContext('2d')?.drawImage(next, 0, 0);
        }
        setState(ok ? 'shown' : 'none');
      },
      () => !stop.signal.aborted && setState('none'),
    );
    return () => stop.abort();
  }, [near, w, h, lat, lon, view.metres]);

  return (
    <div ref={box} className={`relative overflow-hidden bg-tide ${className}`}>
      <canvas ref={canvas} role="img" aria-label={label} className={`absolute inset-0 h-full w-full transition-opacity duration-700 ease-river ${state === 'shown' ? 'opacity-100' : 'opacity-0'}`} />
      {size && children?.(h / w)}
    </div>
  );
}

/** Where a report was made. The ring is the phone's own uncertainty, true to the scale of the picture. */
export function Pin({ at, ring, bright, small }: { at: [across: number, down: number]; ring?: number; bright?: boolean; small?: boolean }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute" style={{ left: `${at[0] * 100}%`, top: `${at[1] * 100}%` }}>
      {ring ? <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-place bg-place/20" style={{ width: ring * 2, height: ring * 2 }} /> : null}
      <svg
        viewBox="0 0 24 32"
        className={`absolute -translate-x-1/2 -translate-y-full transition-transform duration-300 ease-river ${small ? 'h-6 w-[18px]' : 'h-8 w-6'} ${bright ? 'scale-125' : ''}`}
        style={{ transformOrigin: '50% 100%' }}
      >
        <path d="M12 31C12 31 2 19.5 2 11.5a10 10 0 0 1 20 0C22 19.5 12 31 12 31Z" fill={bright ? '#f4f8f7' : 'var(--pin, #f5a623)'} stroke="#04100f" strokeWidth="1.5" />
        <circle cx="12" cy="11.5" r="3.6" fill="#04100f" />
      </svg>
    </span>
  );
}
