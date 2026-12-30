import { say } from '../../i18n/localise';
import { GroundPicture, Pin } from './GroundPicture';
import { roundLength } from './ground';

/** Ground a spot picture shows from side to side: near enough to know the place, wide enough to see the water. */
export const SPOT_WIDTH_M = 2400;

/** One spot from above, with a pin in the middle. */
export function SpotPicture({ at, accuracyM, metres = SPOT_WIDTH_M, scale, small, className }: { at: [lat: number, lng: number]; accuracyM?: number | null; metres?: number; scale?: boolean; small?: boolean; className?: string }) {
  // a very uncertain position still has to fit
  const wide = Math.max(metres, (accuracyM || 0) * 3);
  const bar = roundLength(wide * 0.3);
  return (
    <GroundPicture
      view={{ centre: at, metres: wide }}
      label={say(`Satellite picture of the spot ${at[0].toFixed(4)}, ${at[1].toFixed(4)}`, `জায়গাটির স্যাটেলাইট ছবি: ${at[0].toFixed(4)}, ${at[1].toFixed(4)}`)}
      className={className}
    >
      {() => (
        <>
          {accuracyM ? (
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border border-place bg-place/20"
              style={{ width: `${((accuracyM * 2) / wide) * 100}%` }}
            />
          ) : null}
          <Pin at={[0.5, 0.5]} small={small} />
          {scale && (
            <span className="absolute bottom-2.5 left-3 text-[11px] font-semibold leading-none text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]" style={{ width: `${(bar / wide) * 100}%` }}>
              <span className="mb-1 block">{bar >= 1000 ? `${bar / 1000} km` : `${bar} m`}</span>
              <span className="block h-1 border-x border-b border-white" />
            </span>
          )}
        </>
      )}
    </GroundPicture>
  );
}
