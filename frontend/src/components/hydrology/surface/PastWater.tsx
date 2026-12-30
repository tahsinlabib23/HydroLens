import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { Reading, SourceLine } from '../../ui/Data';
import { Nothing, WhenReady } from '../../ui/Notes';

const CHANGE = (): Record<string, string> => ({
  Permanent: say('Always water', 'সবসময় পানি'),
  'New permanent': say('Became permanent water', 'নতুন স্থায়ী পানি'),
  'Lost permanent': say('Permanent water that is gone', 'হারানো স্থায়ী পানি'),
  Seasonal: say('Water in the wet season', 'মৌসুমি পানি'),
  'New seasonal': say('New seasonal water', 'নতুন মৌসুমি পানি'),
  'Lost seasonal': say('Seasonal water that is gone', 'হারানো মৌসুমি পানি'),
  'Seasonal to permanent': say('From seasonal to permanent', 'মৌসুমি থেকে স্থায়ী'),
  'Permanent to seasonal': say('From permanent to seasonal', 'স্থায়ী থেকে মৌসুমি'),
  'Ephemeral permanent': say('Permanent for a few years only', 'কয়েক বছরের জন্য স্থায়ী'),
  'Ephemeral seasonal': say('Seasonal for a few years only', 'কয়েক বছরের জন্য মৌসুমি'),
});

/** How often each spot held water between 1984 and 2024 (JRC Global Surface Water). */
export function PastWater({ placeId }: { placeId: string }) {
  const water = useRemote<any>(`surface water ${placeId}`, () => api.getSurfaceWater(placeId));
  return (
    <WhenReady of={water}>
      {(data) => {
        const often = data.occurrence;
        const months = data.seasonality_2024;
        const changes: any[] = (data.transitions_1984_2024?.classes ?? []).filter((c: any) => c.percent_of_categorized_pixels > 0).sort((a: any, b: any) => b.percent_of_categorized_pixels - a.percent_of_categorized_pixels);
        if (!often && !months && !changes.length) {
          return (
            <Nothing title={say('This server does not have these files yet', 'এই সার্ভারে এই ফাইলগুলো এখনো নেই')}>
              {say(
                'The maps of the European Commission’s research centre (JRC) show how often each spot held water from 1984 to 2024. Whoever runs this server can add them. The water of each year is further down, under “Forty years of water”.',
                'ইউরোপীয় কমিশনের গবেষণা কেন্দ্রের (JRC) এই মানচিত্র দেখায়, ১৯৮৪ থেকে ২০২৪ পর্যন্ত কোন জায়গায় কত ঘন ঘন পানি ছিল। সার্ভারের দায়িত্বে যিনি আছেন, তিনি এগুলো যোগ করতে পারেন। প্রতি বছরের পানির হিসাব নিচে “চল্লিশ বছরের পানি” অংশে আছে।',
              )}
            </Nothing>
          );
        }
        return (
          <div className="grid gap-10 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="space-y-6">
              {often && (
                <Reading
                  label={say('A typical spot held water', 'সাধারণ একটি জায়গায় পানি ছিল')}
                  value={`${often.median}%`}
                  size="large"
                  note={say(`of the time from 1984 to 2024. ${Math.round((100 * (often.over_50_percent_occurrence_pixels ?? 0)) / often.valid_pixel_count)}% of the ground was under water at least half of the time.`, `সময়, ১৯৮৪ থেকে ২০২৪ পর্যন্ত। ${Math.round((100 * (often.over_50_percent_occurrence_pixels ?? 0)) / often.valid_pixel_count)}% জায়গা অন্তত অর্ধেক সময় পানির নিচে ছিল।`)}
                />
              )}
              {months && <Reading label={say('Months with water in 2024', '২০২৪ সালে পানি ছিল')} value={months.mean} unit={say('months on average', 'মাস, গড়ে')} />}
            </div>
            {changes.length > 0 && (
              <div>
                <h4 className="text-sm font-bold text-foam">{say('What changed between the first and the last clear picture', 'প্রথম ও শেষ পরিষ্কার ছবির মধ্যে কী বদলেছে')}</h4>
                <ul className="mt-3">
                  {changes.map((c) => (
                    <li key={c.code} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3.5rem] items-center gap-3 border-t border-hair py-2 text-sm text-mist">
                      <span>{CHANGE()[c.label] ?? c.label}</span>
                      <span aria-hidden="true" className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(1, c.percent_of_categorized_pixels)}%` }} />
                      <span className="tabular text-right font-semibold text-foam">{Number(c.percent_of_categorized_pixels).toFixed(1)}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <SourceLine
              className="md:col-span-2"
              source="JRC Global Surface Water v1.5"
              href="https://global-surface-water.appspot.com/"
              dates="1984–2024"
              limits={say(
                'History in squares of 30 metres. It does not say where water is today, and it cannot replace a survey of a plot. The source joined two generations of satellite pictures in 2022, so small shifts around that year can come from the pictures.',
                '৩০ মিটার ঘরের ইতিহাস। আজ কোথায় পানি আছে তা এতে নেই, আর এটি জমির জরিপের বিকল্প নয়। ২০২২ সালে উৎসটি দুই প্রজন্মের স্যাটেলাইট ছবি জোড়া দিয়েছে, তাই ওই সময়ের ছোট পার্থক্য ছবি থেকেও আসতে পারে।',
              )}
            />
          </div>
        );
      }}
    </WhenReady>
  );
}
