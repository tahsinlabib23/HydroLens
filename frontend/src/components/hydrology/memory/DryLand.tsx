import { useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { Choice } from '../../ui/Choice';
import { SourceLine } from '../../ui/Data';
import { Nothing, WhenReady } from '../../ui/Notes';
import { inWords, monthYear } from '../words';

type Step = 'annual' | 'monthly';

const percent = (n: number) => (n > 0 && n < 0.1 ? say('under 0.1%', '০.১%-এর কম') : `${n >= 10 || n === 0 ? n.toFixed(0) : n.toFixed(1)}%`);

/** How long the land has gone without water: for people who think of building or planting on a young char. */
export function DryLand({ placeId }: { placeId: string }) {
  const [step, setStep] = useState<Step>('annual');
  const persistence = useRemote<any>(`water persistence ${placeId}`, () => api.getWaterPersistence(placeId));
  return (
    <div>
      <h3 className="text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('How long has the land stayed dry?', 'মাটি কতদিন ধরে শুকনো আছে?')}</h3>
      <div className="mt-5">
        <WhenReady of={persistence}>
          {(data) => {
            const part = data[step];
            const other: Step = step === 'annual' ? 'monthly' : 'annual';
            if (part?.status !== 'available' && data[other]?.status !== 'available') {
              return <Nothing title={say('Not worked out for this place yet', 'এই এলাকার জন্য এখনো হিসাব করা হয়নি')}>{say('It needs the yearly water maps, which this server has only for some places.', 'এর জন্য প্রতি বছরের পানির মানচিত্র লাগে, যা এই সার্ভারে শুধু কিছু এলাকার আছে।')}</Nothing>;
            }
            return (
              <>
                <Choice<Step>
                  size="small"
                  label={say('Which maps to use', 'কোন মানচিত্র')}
                  value={step}
                  onChange={setStep}
                  options={[
                    { value: 'annual', label: say('By year, to 2021', 'বছরে, ২০২১ পর্যন্ত') },
                    { value: 'monthly', label: say('By month, 2022–2024', 'মাসে, ২০২২–২৪') },
                  ]}
                />
                <div className="mt-6">{part?.status === 'available' ? <Steps part={part} years={step === 'annual'} /> : <Nothing title={say('These maps are not on this server', 'এই মানচিত্রগুলো এই সার্ভারে নেই')} />}</div>
                <SourceLine
                  className="mt-5"
                  source="JRC Global Surface Water"
                  href="https://global-surface-water.appspot.com/"
                  dates={inWords(part?.period === '2022-01–2024-12' ? say('Jan 2022 – Dec 2024', 'জানুয়ারি ২০২২ – ডিসেম্বর ২০২৪') : String(part?.period ?? ''))}
                  limits={say(
                    'The count goes back from the last map and stops at the first water or at the first period without a clear view, so the land may have been dry for longer than shown. It is not the age of a char, and it does not say whether the ground is good for farming or safe to build on. Nothing after the last map is included.',
                    'শেষ মানচিত্র থেকে পেছনে গোনা হয়, আর প্রথম পানি বা প্রথম অস্পষ্ট ছবিতে গোনা থামে। তাই মাটি দেখানো সময়ের চেয়ে বেশি দিন শুকনো থাকতে পারে। এটি চরের বয়স নয়, আর জমি চাষের উপযোগী বা ঘর তোলার জন্য নিরাপদ কি না, তা বলে না। শেষ মানচিত্রের পরের কিছু এতে নেই।',
                  )}
                />
                {part?.download_url && (
                  <a href={part.download_url} download={part.raster_filename} className="btn btn-sm btn-text -ml-3 mt-2">
                    <Download aria-hidden="true" className="h-4 w-4" />
                    {say('Download the map (GeoTIFF)', 'মানচিত্র নামান (GeoTIFF)')}
                  </a>
                )}
              </>
            );
          }}
        </WhenReady>
      </div>
    </div>
  );
}

function Steps({ part, years }: { part: any; years: boolean }) {
  const dry = Number(part.latest_period_nonwater_share_percent);
  const steps = Object.entries(part.threshold_shares_percent ?? {}).map(([n, share]) => ({ n: Number(n), share: Number(share) }));
  const when = years ? String(part.latest_source_map) : monthYear(String(part.latest_source_map));
  // the longest span that still says something about more than a trace of the land
  const telling = [...steps].reverse().find((s) => s.share >= 1);
  const span = (n: number) => (years ? say(`at least ${n} years`, `অন্তত ${n} বছর`) : say(`at least ${n} months`, `অন্তত ${n} মাস`));
  return (
    <>
      <p className="text-[15px] leading-relaxed text-foam">
        {telling
          ? say(`${percent(telling.share)} of the ground seen in ${when} had been dry for ${span(telling.n)}.`, `${when} সালে দেখা জায়গার ${percent(telling.share)} ${span(telling.n)} ধরে শুকনো ছিল।`)
          : say(`${percent(dry)} of the ground was dry in ${when}, but none of it can be shown to have stayed dry for ${steps[0]?.n ?? 12} ${years ? 'years' : 'months'} in a row. Cloudy periods break the count.`, `${when}-এ ${percent(dry)} জায়গা শুকনো ছিল, কিন্তু টানা ${steps[0]?.n ?? 12} ${years ? 'বছর' : 'মাস'} শুকনো ছিল এমন জায়গা দেখানো যায় না। মেঘলা সময়ে গোনা থেমে যায়।`)}
      </p>
      <dl className="mt-5 border-t border-hair">
        {[{ n: 0, share: dry }, ...steps].map(({ n, share }) => (
          <div key={n} className="border-b border-hair py-2.5">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-sm text-mist">{n === 0 ? say(`Dry in ${when}`, `${when}-এ শুকনো`) : say(`Dry for ${span(n)}`, `${span(n)} শুকনো`)}</dt>
              <dd className="tabular text-sm font-bold text-foam">{percent(share)}</dd>
            </div>
            <div aria-hidden="true" className="mt-2 h-1.5 rounded-r-full bg-sand-deep" style={{ width: `${share}%` }} />
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-haze">{say(`100% is the ground that was clearly seen in the last map (${Math.round(part.latest_period_coverage_percent)}% of the area).`, `১০০% মানে শেষ মানচিত্রে পরিষ্কার দেখা জায়গা (এলাকার ${Math.round(part.latest_period_coverage_percent)}%)।`)}</p>
    </>
  );
}
