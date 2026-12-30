import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { LngLat } from '../../../state/useMapDrawing';
import { SATELLITE_CREDIT } from '../../map/satelliteFile';
import { GroundPicture, Pin } from '../GroundPicture';
import { placeOnPicture, pointOf, ringsOf, viewOfBox } from '../ground';
import { kindName } from '../reportKinds';
import { entryId } from './Reports';

/** Height by width the view is planned for; a flatter box shows more ground at the sides, never less of the place. */
const TALL = 1.2;

/** All spots of the notebook on one picture of the place, with the watch zones around them. */
export function Overview({ pointed }: { pointed: string | null }) {
  const { activeRegion, observations, microzones, drawings } = useWorkspace();
  if (!activeRegion?.bbox) return null;
  const view = viewOfBox(activeRegion.bbox, TALL);
  const spots = observations.flatMap((o) => {
    const at = pointOf(o.geometry_json);
    return at ? [{ id: o.id, kind: o.category, at }] : [];
  });
  const zones = microzones?.features || [];
  const goTo = (id: string) => {
    const entry = document.getElementById(entryId({ id }));
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    entry?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
  };

  return (
    <figure>
      <GroundPicture
        view={view}
        label={say(`${activeRegion.label} from above, with ${spots.length} reported spots and ${zones.length} watch zones`, `ওপর থেকে ${activeRegion.label}: রিপোর্টের জায়গা ${spots.length}টি, নজরদারি এলাকা ${zones.length}টি`)}
        className="aspect-[16/10] rounded-[18px] lg:aspect-[1/1.2]"
      >
        {(tall) => {
          const on = (point: LngLat) => placeOnPicture(view, tall, point);
          const path = (ring: LngLat[]) => ring.map((p) => on(p).map((n) => (n * 100).toFixed(2)).join(',')).join(' ');
          return (
            <>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full">
                {zones.flatMap((zone, i) =>
                  ringsOf(zone.geometry).map((ring, j) => <polygon key={`${i}-${j}`} points={path(ring)} className="fill-sand/20 stroke-sand" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />),
                )}
                {drawings.microzone.length > 1 && <polygon points={path(drawings.microzone)} className="fill-accent/20 stroke-accent-text" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
              </svg>
              {spots.map((spot) => {
                const at = on(spot.at);
                return (
                  <span key={spot.id} className={pointed === spot.id ? 'relative z-10' : ''}>
                    <Pin at={at} small bright={pointed === spot.id} />
                    <button
                      type="button"
                      onClick={() => goTo(spot.id)}
                      title={kindName(spot.kind)}
                      aria-label={say(`Go to the report: ${kindName(spot.kind)}`, `রিপোর্টে যান: ${kindName(spot.kind)}`)}
                      className="absolute h-8 w-8 -translate-x-1/2 -translate-y-[85%] rounded-full"
                      style={{ left: `${at[0] * 100}%`, top: `${at[1] * 100}%` }}
                    />
                  </span>
                );
              })}
            </>
          );
        }}
      </GroundPicture>
      <figcaption className="mt-3 text-[13px] leading-relaxed text-mist">
        {spots.length > 0
          ? say('Where the reports on this page were made. Press a pin to read its note.', 'এই পাতার রিপোর্টগুলো কোথা থেকে এসেছে। কোনো চিহ্নে চাপ দিলে তার লেখাটি দেখা যাবে।')
          : say('The watched place from above. Reported spots will appear on it.', 'ওপর থেকে পর্যবেক্ষণের এলাকা। রিপোর্টের জায়গাগুলো এখানে দেখা যাবে।')}
        {zones.length > 0 && <> {say('Sand-coloured outlines are watch zones.', 'বালু রঙের ঘেরগুলো নজরদারি এলাকা।')}</>}
        <span className="mt-1 block text-xs text-haze lg:hidden">{say(`${SATELLITE_CREDIT}, February`, 'কোপার্নিকাস সেন্টিনেল ছবি, ফেব্রুয়ারি ২০২৬')}</span>
      </figcaption>
    </figure>
  );
}
