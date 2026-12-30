import { say } from '../../../i18n/localise';
import { longDate } from '../../../utils/format';
import { NumberTable } from '../NumberTable';
import { SourceLine } from '../../ui/Data';
import { Nothing } from '../../ui/Notes';

interface SoilLayer {
  units: string;
  spatial_mean: number;
  spatial_median: number;
  spatial_p10: number;
  spatial_p90: number;
  valid_cell_count: number;
  zero_value_cells_excluded: number;
  retrieved_at_utc: string;
}

/** Sand, silt and clay as one length of soil, coarse grains to fine ones. */
export function Soil({ data }: { data: any }) {
  const sand: SoilLayer | undefined = data.layers?.sand;
  const clay: SoilLayer | undefined = data.layers?.clay;
  const carbon: SoilLayer | undefined = data.layers?.soc;
  const layers = [
    sand && { key: 'sand', name: say('Sand', 'বালি'), of: sand },
    clay && { key: 'clay', name: say('Clay', 'কাদা'), of: clay },
    carbon && { key: 'soc', name: say('Organic carbon', 'জৈব কার্বন'), of: carbon },
  ].filter(Boolean) as Array<{ key: string; name: string; of: SoilLayer }>;
  if (!layers.length) {
    return <Nothing title={say('No soil map for this place on this server', 'এই এলাকার মাটির মানচিত্র এই সার্ভারে নেই')}>{say('The operator of the server can load it from SoilGrids.', 'সার্ভারের পরিচালক SoilGrids থেকে এটি আনতে পারেন।')}</Nothing>;
  }

  // The three parts always make 100 percent, so the part that the server leaves out can be calculated from the averages.
  const parts =
    sand && clay
      ? [
          { key: 'sand', name: say('Sand', 'বালি'), share: sand.spatial_mean, fill: '#d8c199', about: say('Coarse grains. Water runs through quickly and carries them off easily.', 'মোটা দানা। পানি দ্রুত নেমে যায়, স্রোতে সহজে ভেসে যায়।') },
          { key: 'silt', name: say('Silt', 'পলি'), share: 100 - sand.spatial_mean - clay.spatial_mean, fill: '#a27c45', about: say('Fine river mud. Fertile, but soft when wet.', 'নদীর মিহি পলি। উর্বর, কিন্তু ভিজলে নরম।') },
          { key: 'clay', name: say('Clay', 'কাদা'), share: clay.spatial_mean, fill: '#74492a', about: say('The finest grains. They stick together and hold a bank longer.', 'সবচেয়ে মিহি দানা। একে অন্যের সঙ্গে লেগে থাকে, তীর বেশি দিন ধরে রাখে।') },
        ]
      : null;
  const any = layers[0].of;
  const squares = any.valid_cell_count + any.zero_value_cells_excluded;

  return (
    <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_250px]">
      <div className="min-w-0">
        <h3 className="text-[22px] font-bold leading-snug tracking-[-0.01em] text-foam">{say('What the top soil is made of', 'উপরের মাটি কী দিয়ে তৈরি')}</h3>
        {parts && (
          <>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-mist">
              {say(
                `Of 100 parts of soil, ${Math.round(parts[0].share + parts[1].share)} are loose grains, sand and silt, and ${Math.round(parts[2].share)} are clay, which holds them together. Less clay means looser soil that washes away faster.`,
                `মাটির ১০০ ভাগের ${Math.round(parts[0].share + parts[1].share)} ভাগ আলগা দানা, বালি ও পলি, আর ${Math.round(parts[2].share)} ভাগ কাদা, যা দানাগুলো ধরে রাখে। কাদা কম হলে মাটি আলগা, দ্রুত ভেঙে যায়।`,
              )}
            </p>
            <div className="mt-6 flex h-[74px] gap-0.5 overflow-hidden rounded-[10px]" aria-hidden="true">
              {parts.map((part) => (
                <svg key={part.key} className="h-full min-w-0" style={{ width: `${part.share}%` }}>
                  <defs>
                    <pattern id="grain-sand" width="15" height="13" patternUnits="userSpaceOnUse">
                      <circle cx="3" cy="3" r="1.7" />
                      <circle cx="10.5" cy="6" r="1.3" />
                      <circle cx="5" cy="10" r="1.5" />
                    </pattern>
                    <pattern id="grain-silt" width="13" height="9" patternUnits="userSpaceOnUse">
                      <path d="M1 2.5h4M8 6.5h3.5" stroke="#1c1408" strokeWidth="1.1" />
                    </pattern>
                    <pattern id="grain-clay" width="60" height="9" patternUnits="userSpaceOnUse">
                      <path d="M0 4.5C15 2.5 45 6.5 60 4.5" fill="none" stroke="#1c1408" strokeWidth="1" />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill={part.fill} />
                  <rect width="100%" height="100%" fill={`url(#grain-${part.key})`} opacity={0.34} />
                </svg>
              ))}
            </div>
            <dl className="mt-3 flex gap-0.5">
              {parts.map((part) => (
                <div key={part.key} className="min-w-0 pr-2" style={{ width: `${part.share}%`, minWidth: 58 }}>
                  <dt className="text-sm font-semibold text-foam">{part.name}</dt>
                  <dd className="tabular text-xl font-bold leading-tight text-foam">{Math.round(part.share)}%</dd>
                </div>
              ))}
            </dl>
            <ul className="mt-5 grid gap-x-8 gap-y-2.5 border-t border-hair pt-4 text-sm leading-relaxed text-mist sm:grid-cols-3">
              {parts.map((part) => (
                <li key={part.key}>
                  <strong className="font-semibold text-foam">{part.name}. </strong>
                  {part.about}
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="mt-5">
          <NumberTable
            caption={say('Soil of the place', 'এলাকার মাটি')}
            columns={[
              { key: 'name', label: say('In the top 5 cm', 'উপরের ৫ সেমিতে') },
              { key: 'middle', label: say('Middle value', 'মাঝের মান') },
              { key: 'low', label: say('A tenth is below', 'দশ ভাগের এক ভাগ এর নিচে') },
              { key: 'high', label: say('A tenth is above', 'দশ ভাগের এক ভাগ এর উপরে') },
            ]}
            rows={layers.map(({ name, of }) => ({ name, middle: `${of.spatial_median.toFixed(1)} ${of.units}`, low: `${of.spatial_p10.toFixed(1)} ${of.units}`, high: `${of.spatial_p90.toFixed(1)} ${of.units}` }))}
          />
        </div>
        <SourceLine
          className="mt-4"
          source={say('SoilGrids 2.0, ISRIC', 'SoilGrids 2.0, ISRIC')}
          href="https://soilgrids.org/"
          dates={say(`loaded ${longDate(any.retrieved_at_utc)}`, `আনা হয়েছে ${longDate(any.retrieved_at_utc)}`)}
          unit={say(`top 5 cm, squares of ${data.resolution_m} m`, `উপরের ৫ সেমি, ${data.resolution_m} মিটারের ঘর`)}
          limits={say(
            `A computer model estimated these values from samples taken in many countries. Nobody took a sample here for it, so do not use it for one field or one bank. ${any.zero_value_cells_excluded} of ${squares} squares have no value, mostly over water, and are left out.${parts ? ' The share of silt is what is left after sand and clay.' : ''} Licence CC BY 4.0.`,
            `বহু দেশের মাটির নমুনা থেকে কম্পিউটার মডেল এই মান অনুমান করেছে। এর জন্য এখানে মাটি পরীক্ষা হয়নি, তাই একটি জমি বা একটি তীরের জন্য ব্যবহার করবেন না। ${squares}টি ঘরের ${any.zero_value_cells_excluded}টিতে মান নেই, বেশির ভাগ পানির ওপর, সেগুলো বাদ।${parts ? ' বালি ও কাদা বাদ দিলে যা থাকে, তা-ই পলি।' : ''} লাইসেন্স CC BY 4.0।`,
          )}
        />
      </div>
      {carbon && (
        <div className="self-start border-t border-line pt-5 lg:mt-[92px]">
          <p className="text-sm font-semibold text-foam">{say('Organic carbon', 'জৈব কার্বন')}</p>
          <p className="tabular mt-1.5 text-3xl font-extrabold leading-none tracking-[-0.02em] text-foam">{`${carbon.spatial_median.toFixed(1)} g/kg`}</p>
          <p className="mt-2.5 text-xs leading-relaxed text-mist">
            {say(
              `What is left of plants and roots; it feeds crops and holds water. Most of the area lies between ${carbon.spatial_p10.toFixed(1)} and ${carbon.spatial_p90.toFixed(1)} g/kg.`,
              `গাছ ও শিকড় পচে যা থাকে; ফসলের খাবার জোগায়, পানি ধরে রাখে। এলাকার বেশির ভাগে ${carbon.spatial_p10.toFixed(1)} থেকে ${carbon.spatial_p90.toFixed(1)} গ্রাম/কেজি।`,
            )}
          </p>
        </div>
      )}
    </div>
  );
}
