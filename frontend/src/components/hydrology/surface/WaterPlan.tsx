import { useState, type KeyboardEvent, type MouseEvent } from 'react';
import { say } from '../../../i18n/localise';
import type { LngLat } from '../../../state/useMapDrawing.ts';
import { placeOnPicture, ringsOf, viewOfBox } from '../../community/ground';
import { GroundPicture } from '../../community/GroundPicture';
import { lineLook } from './look';
import { kindCount } from './words';
import type { Line } from './waterways';

const WIDE = 1000;
/** A press this close to a line (in pixels) means the line. */
const SNAP = 26;
const STEP = 12;

type Bbox = [west: number, south: number, east: number, north: number];

/** The watched area from above with its mapped water. With `onPick` a spot on a canal can be chosen right here. */
export function WaterPlan({ bbox, collection, wetlands, label, onPick, coord, piece, cut }: { bbox: Bbox; collection: any; wetlands?: any; label: string; onPick?: (spot: LngLat) => void; coord?: LngLat | null; piece?: Line | null; cut?: Line[] | null }) {
  const lat = (bbox[1] + bbox[3]) / 2;
  const tall = Math.min(1, Math.max(0.66, (bbox[3] - bbox[1]) / ((bbox[2] - bbox[0]) * Math.cos((lat * Math.PI) / 180))));
  const view = viewOfBox(bbox, tall, 1.05);
  const at = (point: LngLat): [number, number] => {
    const [x, y] = placeOnPicture(view, tall, point);
    return [x * WIDE, y * WIDE * tall];
  };
  const path = (line: Line) => line.map((p, i) => `${i ? 'L' : 'M'}${at(p).map((v) => v.toFixed(1)).join(' ')}`).join('');
  const lines: Array<{ kind: string; line: Line }> = (collection?.features ?? []).flatMap((f: any) => {
    const parts: Line[] = f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : [];
    return parts.map((line) => ({ kind: String(f.properties?.waterway || ''), line }));
  });
  const kinds = [...new Set(lines.map((l) => l.kind))];
  const [left, top] = at([bbox[0], bbox[3]]);
  const [right, bottom] = at([bbox[2], bbox[1]]);

  // ---- choosing a spot
  const [cross, setCross] = useState<[number, number] | null>(null);
  /** The nearest spot on a mapped line, or the pressed spot itself when no line is near. */
  const nearest = (x: number, y: number, reach: number): LngLat => {
    let best: { d: number; spot: LngLat } | null = null;
    for (const { line } of lines) {
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = at(line[i - 1]);
        const [bx, by] = at(line[i]);
        const long = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0;
        const d = Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y);
        if (d <= reach && (!best || d < best.d)) best = { d, spot: [line[i - 1][0] + t * (line[i][0] - line[i - 1][0]), line[i - 1][1] + t * (line[i][1] - line[i - 1][1])] };
      }
    }
    if (best) return best.spot;
    // straight between the corners of the frame: exact enough for a spot that is on no canal
    return [bbox[0] + ((x - left) / (right - left)) * (bbox[2] - bbox[0]), bbox[3] - ((y - top) / (bottom - top)) * (bbox[3] - bbox[1])];
  };
  const press = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const scale = WIDE / box.width;
    onPick?.(nearest((event.clientX - box.left) * scale, (event.clientY - box.top) * scale, SNAP * scale));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const now = cross ?? [WIDE / 2, (WIDE * tall) / 2];
    if (move) {
      const step = event.shiftKey ? STEP * 4 : STEP;
      setCross([Math.max(left, Math.min(right, now[0] + move[0] * step)), Math.max(top, Math.min(bottom, now[1] + move[1] * step))]);
    } else if (event.key === 'Enter' || event.key === ' ') onPick?.(nearest(now[0], now[1], SNAP));
    else return;
    event.preventDefault();
  };
  const spot = coord && at(coord);

  return (
    <figure>
      <div
        className={`relative overflow-hidden rounded-[18px] ${onPick ? 'focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-text' : ''}`}
        style={{ aspectRatio: `${1 / tall}` }}
      >
        <GroundPicture view={view} label={label} className="h-full w-full">
          {() => (
            <>
              <div aria-hidden="true" className="absolute inset-0 bg-abyss/45" />
              <svg
                viewBox={`0 0 ${WIDE} ${WIDE * tall}`}
                className={`absolute inset-0 h-full w-full outline-none ${onPick ? 'cursor-crosshair' : ''}`}
                {...(onPick
                  ? {
                      role: 'application',
                      tabIndex: 0,
                      'aria-label': say('Choose a spot on a canal: arrow keys move the cross, Enter blocks the canal there', 'খালের একটি জায়গা বাছুন: তীর চিহ্নে ক্রস সরান, Enter চাপলে সেখানে খাল আটকানো ধরা হবে'),
                      onClick: press, // not on pointer down: that is also how a finger begins to scroll
                      onKeyDown,
                      onFocus: (e: any) => e.currentTarget.matches(':focus-visible') && setCross((c) => c ?? [WIDE / 2, (WIDE * tall) / 2]),
                      onBlur: () => setCross(null),
                    }
                  : { 'aria-hidden': true })}
              >
                <rect x={left} y={top} width={right - left} height={bottom - top} fill="none" stroke="rgba(255,255,255,0.35)" strokeDasharray="2 5" vectorEffect="non-scaling-stroke" />
                {(wetlands?.features ?? []).map((f: any, i: number) =>
                  ringsOf(f.geometry).map((ring, j) => <path key={`${i} ${j}`} d={`${path(ring)}Z`} fill="rgba(124,201,138,0.2)" stroke="#7cc98a" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />),
                )}
                {lines.map(({ kind, line }, i) => {
                  const { stroke, width, dash } = lineLook(kind);
                  return (
                    <g key={i} fill="none" strokeLinejoin="round" strokeLinecap="round">
                      <path d={path(line)} stroke="rgba(4,16,15,0.6)" strokeWidth={width + 2.6} vectorEffect="non-scaling-stroke" />
                      <path d={path(line)} stroke={stroke} strokeWidth={width} strokeDasharray={dash} vectorEffect="non-scaling-stroke" />
                    </g>
                  );
                })}
                {cut?.map((line, i) => <path key={`cut ${i}`} d={path(line)} fill="none" stroke="#f5a623" strokeWidth={4.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
                {piece && <path d={path(piece)} fill="none" stroke="#f4f8f7" strokeWidth={6} strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
              </svg>
              {spot && (
                <svg aria-hidden="true" viewBox="0 0 32 32" className="pointer-events-none absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2" style={{ left: `${(spot[0] / WIDE) * 100}%`, top: `${(spot[1] / (WIDE * tall)) * 100}%` }}>
                  <circle cx="16" cy="16" r="12" fill="#f5a623" stroke="#04100f" strokeWidth="2.5" />
                  <path d="M11.5 11.5l9 9m0-9l-9 9" stroke="#2a1a00" strokeWidth="3" strokeLinecap="round" />
                </svg>
              )}
              {cross && (
                <svg aria-hidden="true" viewBox="0 0 40 40" className="pointer-events-none absolute h-10 w-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `${(cross[0] / WIDE) * 100}%`, top: `${(cross[1] / (WIDE * tall)) * 100}%` }}>
                  <path d="M20 2v13m0 10v13M2 20h13m10 0h13" stroke="#f4f8f7" strokeWidth="2" />
                </svg>
              )}
            </>
          )}
        </GroundPicture>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-mist">
        {kinds.map((kind) => {
          const { stroke, width, dash } = lineLook(kind);
          const n = collection.features.filter((f: any) => String(f.properties?.waterway || '') === kind).length;
          return (
            <span key={kind} className="inline-flex items-center gap-2">
              <svg aria-hidden="true" viewBox="0 0 22 6" className="h-1.5 w-[22px]">
                <path d="M1 3h20" stroke={stroke} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" />
              </svg>
              {kindCount(kind, n)}
            </span>
          );
        })}
        {!!wetlands?.features?.length && (
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-4 rounded-[2px] border border-leaf bg-leaf/25" />
            {say('Wetland', 'জলাভূমি')}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
