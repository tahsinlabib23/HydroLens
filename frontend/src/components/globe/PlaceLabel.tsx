import { forwardRef } from 'react';
import { checksText, whereText } from './placeText';
import type { GlobePlace } from './globePlaces';

/** The name of the light under the pointer. The page moves it; it starts invisible until it has a place. */
export const PlaceLabel = forwardRef<HTMLDivElement, { place: GlobePlace }>(function PlaceLabel({ place }, ref) {
  const where = whereText(place);
  const checks = checksText(place.checks, place.more);
  return (
    <div ref={ref} className="glass pointer-events-none absolute left-0 top-0 z-10 w-max max-w-[290px] rounded-xl px-3.5 py-2.5 text-left opacity-0">
      <p className="text-[15px] font-bold leading-snug text-foam">{place.name}</p>
      {where && <p className="text-[13px] leading-snug text-mist">{where}</p>}
      {checks && <p className={`mt-1 text-[13px] font-semibold leading-snug ${place.checks ? 'text-place-text' : 'text-haze'}`}>{checks}</p>}
    </div>
  );
});
