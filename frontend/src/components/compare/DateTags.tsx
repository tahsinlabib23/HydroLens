import { say } from '../../i18n/localise';
import { dayOf, satelliteOf } from './words';
import type { Pictures } from './usePictures';

/** Date and satellite of each side, as pills in the upper corners. */
export function DateTags({ pictures, className }: { pictures: Pictures; className: string }) {
  const { sides, shown, pair } = pictures;
  if (!sides) return null;
  const both = shown === 'both';
  const tags = [
    { side: 'before' as const, name: both ? say('Water picture', 'পানির ছবি') : say('Earlier', 'আগে'), scene: sides.before },
    { side: 'after' as const, name: both ? say('Radar picture', 'রাডারের ছবি') : say('Later', 'পরে'), scene: sides.after },
  ];
  return (
    <div className={`pointer-events-none absolute z-20 flex items-start justify-between gap-2 ${className}`}>
      {tags.map(({ side, name, scene }) => (
        <p
          key={side}
          className="glass flex flex-wrap items-baseline gap-x-2 rounded-full px-[15px] py-[7px] text-[13px] font-semibold leading-5 text-mist max-[720px]:block max-[720px]:rounded-[14px] max-[720px]:px-3 max-[720px]:py-1.5"
        >
          <span className="font-bold text-foam max-[720px]:block">
            {name}
            <span className="max-[720px]:hidden">:</span> <span className="tabular whitespace-nowrap">{dayOf(scene)}</span>
          </span>
          <span className="whitespace-nowrap text-2xs">
            {pair && !pair[side] ? say('No picture available', 'ছবি পাওয়া যায়নি') : satelliteOf(scene)}
          </span>
        </p>
      ))}
    </div>
  );
}
