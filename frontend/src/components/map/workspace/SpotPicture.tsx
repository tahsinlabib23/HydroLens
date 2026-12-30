import { useEffect, useRef, useState } from 'react';
import { drawSatellite } from '../satelliteFile';
import { LOSS_AND_GAIN } from './spotLook';
import { outlineOf, type Spot } from './spotRows.ts';

/** The spot from above with its outline, drawn when it scrolls into view. The pattern inside is the one on the map. */
export function SpotPicture({ spot, size }: { spot: Spot; size: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const { colour } = LOSS_AND_GAIN[spot.kind];
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const stop = new AbortController();
    setDrawn(false);
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        watcher.disconnect();
        drawSatellite(node, [spot.lat, spot.lng], spot.metres, stop.signal).then(
          (ok) => !stop.signal.aborted && setDrawn(ok),
          () => {}, // without the picture the outline still shows the shape
        );
      },
      { rootMargin: '120px' },
    );
    watcher.observe(node);
    return () => {
      watcher.disconnect();
      stop.abort();
    };
  }, [spot.lat, spot.lng, spot.metres]);
  const pixels = Math.round(size * Math.min(2, window.devicePixelRatio || 1));
  return (
    <span aria-hidden="true" className="relative block shrink-0 overflow-hidden rounded-[10px] bg-shoal" style={{ width: size, height: size }}>
      <canvas ref={canvas} width={pixels} height={pixels} className={`h-full w-full transition-opacity duration-500 ${drawn ? 'opacity-100' : 'opacity-0'}`} />
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
        <path d={outlineOf(spot, spot.metres)} fill={colour} fillOpacity="0.22" stroke="rgba(4,16,15,0.75)" strokeWidth="5" strokeLinejoin="round" fillRule="evenodd" />
        <path d={outlineOf(spot, spot.metres)} fill="none" stroke={colour} strokeWidth="2.4" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
