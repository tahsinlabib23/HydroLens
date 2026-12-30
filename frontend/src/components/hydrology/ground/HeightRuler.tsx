import { say } from '../../../i18n/localise';
import { cssColour, groundColour, type Scale } from './heights.ts';

export interface Elevation {
  minimum_m: number;
  p10_m: number;
  median_m: number;
  p90_m: number;
  maximum_m: number;
  p90_minus_p10_relief_m: number;
}

const HEIGHT = 500;
/** room for one number with two lines of text */
const LABEL = 72;

/** The server's own summary of the heights on one upright scale. Its colours are the key to the map beside it. */
export function HeightRuler({ elevation, scale, colours }: { elevation: Elevation; scale: Scale; colours: [number, number] }) {
  const y = (metres: number) => (1 - (metres - scale.low) / (scale.high - scale.low)) * HEIGHT;
  const steps = 40;
  const stops = Array.from({ length: steps + 1 }, (_, i) => {
    const metres = scale.high - (i / steps) * (scale.high - scale.low);
    return `${cssColour(groundColour(metres, ...colours))} ${(i / steps) * 100}%`;
  }).join(', ');

  const lowestTenth = elevation.p10_m - elevation.minimum_m >= 0.3;
  const marks = [
    { at: elevation.maximum_m, text: say('highest point, often a tree or a roof', 'সবচেয়ে উঁচু, প্রায়ই গাছ বা ছাদ') },
    { at: elevation.p90_m, text: say('nine tenths of the area are lower', 'দশ ভাগের নয় ভাগ এর নিচে') },
    { at: elevation.median_m, text: say('the middle: half is lower, half is higher', 'মাঝামাঝি: অর্ধেক নিচে, অর্ধেক উপরে'), main: true },
    lowestTenth && { at: elevation.p10_m, text: say('one tenth of the area is lower', 'দশ ভাগের এক ভাগ এর নিচে') },
    { at: elevation.minimum_m, text: lowestTenth ? say('lowest point', 'সবচেয়ে নিচু') : say('lowest, at least a tenth of the area', 'সবচেয়ে নিচু, অন্তত দশ ভাগের এক ভাগ') },
  ].filter(Boolean) as Array<{ at: number; text: string; main?: boolean }>;

  // labels keep their distance from each other: first pushed down, then back up from the lower end
  const place = marks.map((m) => y(m.at) - 12);
  for (let i = 1; i < place.length; i++) place[i] = Math.max(place[i], place[i - 1] + LABEL);
  const over = place[place.length - 1] + LABEL - 10 - HEIGHT;
  if (over > 0) {
    place[place.length - 1] -= over;
    for (let i = place.length - 2; i >= 0; i--) place[i] = Math.min(place[i], place[i + 1] - LABEL);
  }

  return (
    <div>
      <div className="relative" style={{ height: HEIGHT }}>
        <div aria-hidden="true" className="absolute inset-y-0 left-0 w-5 rounded-[5px]" style={{ background: `linear-gradient(to bottom, ${stops})` }} />
        <svg aria-hidden="true" className="absolute left-5 top-0" width="40" height={HEIGHT}>
          {marks.map((m, i) => (
            <path key={m.at} d={`M0 ${y(m.at)}H10L30 ${place[i] + 12}H38`} fill="none" stroke="#ffffff" strokeOpacity={m.main ? 0.9 : 0.4} strokeWidth={m.main ? 1.8 : 1.2} />
          ))}
        </svg>
        {scale.low <= 0 && (
          <div aria-hidden="true" className="absolute left-0 w-5 border-t-2 border-dashed border-white/80" style={{ top: Math.min(HEIGHT - 2, y(0)) }} />
        )}
        <dl>
          {marks.map((m, i) => (
            <div key={m.at} className="absolute left-[66px] right-0" style={{ top: place[i] }}>
              <dt className={`tabular leading-none text-foam ${m.main ? 'text-2xl font-extrabold tracking-[-0.02em]' : 'text-base font-bold'}`}>{`${m.at.toFixed(1)} m`}</dt>
              <dd className="mt-1 text-xs leading-[1.4] text-mist">{m.text}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-haze">
        {scale.fromSea ? say('The dashed line is sea level.', 'কাটা কাটা দাগটি সমুদ্রপৃষ্ঠ।') : say(`The scale begins at ${scale.low} m, not at sea level.`, `মাপকাঠি শুরু ${scale.low} মিটার থেকে, সমুদ্রপৃষ্ঠ থেকে নয়।`)}{' '}
        {say('The colours are those of the map.', 'রংগুলো মানচিত্রের রঙের সঙ্গে মেলে।')}
      </p>
    </div>
  );
}
