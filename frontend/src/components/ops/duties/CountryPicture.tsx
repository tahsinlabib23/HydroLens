import { say } from '../../../i18n/localise';
import { GroundPicture } from '../../community/GroundPicture';
import { placeOnPicture, viewOfBox } from '../../community/ground.ts';
import { SATELLITE_CREDIT } from '../../map/satelliteFile';
import type { PlaceCount } from './pipelineRuns.ts';

/** Bangladesh with a little around it, so that the soft edge of the picture is whole: west, south, east, north. */
const COUNTRY: [number, number, number, number] = [87.65, 20.4, 93.0, 26.95];
/** Height of the picture for a width of one: the country is taller than it is wide. */
const TALL = 1.34;
const VIEW = viewOfBox(COUNTRY, TALL, 1.02);

/** The country from above with every watched place: filled where checks are saved, an empty amber ring where none is. */
export function CountryPicture({ places, lit }: { places: PlaceCount[]; lit: string | null }) {
  return (
    <figure className="mx-auto w-full max-w-[400px] lg:order-1">
      <GroundPicture view={VIEW} label={say('Bangladesh from above with the watched places', 'উপর থেকে বাংলাদেশ, পর্যবেক্ষণের এলাকাগুলোসহ')} className="aspect-[1/1.34] !bg-transparent">
        {(tall) =>
          places.map((p) => {
            if (!p.at) return null;
            const [x, y] = placeOnPicture(VIEW, tall, [p.at[1], p.at[0]]);
            const on = lit === p.id;
            return (
              <span key={p.id} aria-hidden="true" className={`absolute ${on ? 'z-10' : ''}`} style={{ left: `${x * 100}%`, top: `${y * 100}%` }}>
                <span
                  className={`absolute block -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_0_0_2px_rgba(4,16,15,0.75)] transition-transform duration-300 ease-river ${on ? 'scale-150' : ''} ${
                    p.checks ? 'h-3 w-3 border-2 border-abyss bg-foam' : 'h-3 w-3 border-2 border-place bg-abyss/60'
                  }`}
                />
                {on && (
                  <span className={`absolute top-3 whitespace-nowrap rounded-[9px] bg-abyss/90 px-2.5 py-1 text-xs font-semibold text-foam ${x > 0.6 ? 'right-0' : x < 0.4 ? 'left-0' : '-translate-x-1/2'}`}>{p.label}</span>
                )}
              </span>
            );
          })
        }
      </GroundPicture>
      <figcaption className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-mist">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-foam" />
          {say('has a saved check', 'পর্যবেক্ষণ আছে')}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border-2 border-place" />
          {say('none yet', 'এখনো নেই')}
        </span>
        <span className="w-full text-2xs text-haze">{say(`${SATELLITE_CREDIT}, February`, 'কোপার্নিকাস সেন্টিনেল ছবি, ফেব্রুয়ারি ২০২৬')}</span>
      </figcaption>
    </figure>
  );
}
