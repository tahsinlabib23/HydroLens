import { useEffect, useRef, useState } from 'react';
import { say } from '../../i18n/localise';
import { drawSatellite, SATELLITE_CREDIT } from '../map/satelliteFile';
import { useWorkspace } from '../../state/Workspace';

/** How much ground the picture shows, from edge to edge. */
const WIDTH_M = 30_000;

/** The open place from above, behind the head of a page. It is the same picture as on the map. */
export function PlaceBackdrop({ className = '' }: { className?: string }) {
  const { activeRegion } = useWorkspace();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(false);
  const [lat, lon] = activeRegion?.center || [];

  useEffect(() => {
    const el = canvas.current;
    if (!el || lat === undefined || lon === undefined) return;
    const stop = new AbortController();
    setShown(false);
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    // drawn aside first, then shown at once: no tiles popping in
    const next = document.createElement('canvas');
    next.width = Math.round(el.clientWidth * scale);
    next.height = Math.round(el.clientHeight * scale);
    const metres = Math.max(9_000, (WIDTH_M * Math.min(el.clientWidth, 1440)) / 1440);
    drawSatellite(next, [lat, lon], metres, stop.signal)
      .then((ok) => {
        if (!ok || stop.signal.aborted) return;
        el.width = next.width;
        el.height = next.height;
        el.getContext('2d')?.drawImage(next, 0, 0);
        setShown(true);
      })
      .catch(() => {}); // no picture: the page simply starts on the dark ground
    return () => stop.abort();
  }, [lat, lon]);

  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 -z-10 overflow-hidden ${className}`}>
      <canvas
        ref={canvas}
        className={`h-full w-full transition-opacity duration-1000 ease-river ${shown ? 'opacity-100' : 'opacity-0'}`}
        style={{ maskImage: 'linear-gradient(to bottom, #000 35%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, #000 35%, transparent 100%)' }}
      />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(4,16,15,0.82),rgba(4,16,15,0.25)_70%,rgba(4,16,15,0.5))]" />
      {shown && (
        <span className="absolute right-6 top-[calc(var(--bar)+4px)] hidden text-[11px] text-white/55 [text-shadow:0_1px_6px_rgba(0,0,0,0.9)] lg:block">
          {say(`${SATELLITE_CREDIT}, February`, 'কোপার্নিকাস সেন্টিনেল ছবি, ফেব্রুয়ারি ২০২৬')}
        </span>
      )}
    </div>
  );
}
