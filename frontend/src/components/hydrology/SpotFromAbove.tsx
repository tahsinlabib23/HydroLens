import { useId } from 'react';
import type { LngLat } from '../../state/useMapDrawing.ts';
import { placeOnPicture, ringsOf, viewOfBox, type View } from '../community/ground';
import { GroundPicture } from '../community/GroundPicture';

const WIDE = 1000;

/**
 * A satellite picture of one marked spot. With an outline the shape is drawn true to scale and hatched, so that red is
 * never the only sign; without one a ring shows the middle.
 */
export function SpotFromAbove({ at, outline, metres = 900, tall, label, colour, className = '' }: { at: LngLat; outline?: GeoJSON.Geometry | null; metres?: number; tall: number; label: string; colour: string; className?: string }) {
  const id = useId();
  const rings = ringsOf(outline);
  const points = rings.flat();
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const fitted: View | null = points.length ? viewOfBox([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], tall, 1.5) : null;
  const view: View = fitted ? { ...fitted, metres: Math.max(500, fitted.metres) } : { centre: [at[1], at[0]], metres };
  const d = rings
    .map(
      (ring) =>
        ring
          .map((p, i) => {
            const [x, y] = placeOnPicture(view, tall, p);
            return `${i ? 'L' : 'M'}${(x * WIDE).toFixed(1)} ${(y * WIDE * tall).toFixed(1)}`;
          })
          .join('') + 'Z',
    )
    .join('');
  return (
    <div className={`overflow-hidden rounded-[14px] ${className}`} style={{ aspectRatio: `${1 / tall}` }}>
      <GroundPicture view={view} label={label} className="h-full w-full">
        {() => (
          <svg aria-hidden="true" viewBox={`0 0 ${WIDE} ${WIDE * tall}`} className="absolute inset-0 h-full w-full">
            <defs>
              <pattern id={id} width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <path d="M0 0V26" stroke={colour} strokeWidth="9" strokeOpacity="0.75" />
              </pattern>
            </defs>
            {d ? (
              <>
                <path d={d} fill={`url(#${id})`} stroke="rgba(4,16,15,0.7)" strokeWidth="5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                <path d={d} fill="none" stroke={colour} strokeWidth="2.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </>
            ) : (
              <>
                <circle cx={WIDE / 2} cy={(WIDE * tall) / 2} r={150} fill="none" stroke="rgba(4,16,15,0.7)" strokeWidth="5.5" vectorEffect="non-scaling-stroke" />
                <circle cx={WIDE / 2} cy={(WIDE * tall) / 2} r={150} fill="none" stroke={colour} strokeWidth="2.6" vectorEffect="non-scaling-stroke" />
              </>
            )}
          </svg>
        )}
      </GroundPicture>
    </div>
  );
}
