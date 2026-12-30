import { useEffect, useRef, useState } from 'react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { toMercator } from '../../compare/projection.ts';
import { drawSatellite } from '../../map/satelliteFile';
import { PlacesDrawing } from './drawings';

/** The Jamuna between Kazipur and Sariakandi, and the bend of a smaller river that nobody watches yet. */
const CENTRE: [lat: number, lon: number] = [24.755, 89.66];
const METRES = 57_000;
const OTHER_SPOT: [lat: number, lon: number] = [24.815, 89.773];
const ASPECT = 320 / 168;
const DOTS = 960;
const SHOWN_NAMES = 3;

const [midX, midY] = toMercator(CENTRE[1], CENTRE[0]);
const WIDTH = METRES / Math.cos((CENTRE[0] * Math.PI) / 180);
/** Where a spot lies in the picture, in fractions from the upper left corner. */
const placed = ([lat, lon]: [number, number]) => {
  const [x, y] = toMercator(lon, lat);
  return { x: 0.5 + (x - midX) / WIDTH, y: 0.5 + ((midY - y) / WIDTH) * ASPECT };
};
const percent = (p: { x: number; y: number }) => ({ left: `${p.x * 100}%`, top: `${p.y * 100}%` });

/** Real watched places on the real river, as on the map. Without the satellite file a drawing stands here. */
export function PlacesPicture() {
  const { regions } = useWorkspace();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading');
  const shown = regions
    .map((region) => ({ id: region.id, name: region.label.split(' · ')[0], ...placed(region.center) }))
    .filter((p) => p.x > 0.06 && p.x < 0.94 && p.y > 0.05 && p.y < 0.95)
    .slice(0, SHOWN_NAMES);

  useEffect(() => {
    if (!canvas.current) return;
    const stop = new AbortController();
    drawSatellite(canvas.current, CENTRE, METRES, stop.signal).then(
      (ok) => !stop.signal.aborted && setState(ok ? 'ready' : 'none'),
      () => !stop.signal.aborted && setState('none'),
    );
    return () => stop.abort();
  }, []);

  if (state === 'none') return <PlacesDrawing />;
  return (
    <div role="img" aria-label={say('Two watched places on the Jamuna, seen from above', 'উপর থেকে যমুনার দুটি নজরদারির এলাকা')} className="relative overflow-hidden rounded-[12px] bg-shoal" style={{ aspectRatio: ASPECT }}>
      <canvas ref={canvas} width={DOTS} height={Math.round(DOTS / ASPECT)} className={`absolute inset-0 h-full w-full transition-opacity duration-700 ease-river ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`} />
      {state === 'ready' && (
        <div aria-hidden="true" className="fade-in">
          {shown.map((p) => (
            <span key={p.id} className="absolute" style={percent(p)}>
              <span className="absolute h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-foam bg-place" />
              <span className="absolute left-4 top-0 -translate-y-1/2 whitespace-nowrap rounded-full bg-[rgba(6,20,23,0.82)] px-2.5 py-0.5 text-xs font-bold text-foam">{p.name}</span>
            </span>
          ))}
          <svg viewBox="-20 -20 40 40" className="absolute h-10 w-10 -translate-x-1/2 -translate-y-1/2 text-white [filter:drop-shadow(0_0_2px_#04100f)]" style={percent(placed(OTHER_SPOT))} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <circle r="10" />
            <path d="M0-17v8M0 9v8M-17 0h8M9 0h8" />
          </svg>
        </div>
      )}
    </div>
  );
}
