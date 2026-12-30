import { api } from '../../api/client';
import { usePhone } from '../../hooks/useMedia';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { ChartTable } from '../common/ChartTable';
import { SourceLine } from '../ui/Data';
import { Nothing, WhenReady } from '../ui/Notes';
import { Level } from './Level';
import { DryLand } from './memory/DryLand';
import { ALWAYS, SEASONAL, WaterBars } from './memory/WaterBars';
import { extremes, readPeriods, type WaterPeriod } from './memory/waterYears';
import { inWords, monthYear } from './words';

const JRC = 'https://global-surface-water.appspot.com/';
const hectares = (n: number) => `${Math.round(n).toLocaleString('en-US')}`;

/** What the satellites remember: water by year since 1984, by month since 2022, and how long land has stayed dry. */
export function MemoryLevel() {
  const { activeRegionId } = useWorkspace();
  const history = useRemote<any>(activeRegionId && `water history ${activeRegionId}`, () => api.getWaterHistory(activeRegionId!));
  return (
    <Level id="memory" title={say('Forty years of water', 'চল্লিশ বছরের পানি')} lead={say('Satellites have passed over this place since the 1980s. This is how much water they saw each year.', '১৯৮০-র দশক থেকে স্যাটেলাইট এই এলাকার উপর দিয়ে যাচ্ছে। প্রতি বছর তারা কত পানি দেখেছে, তা এখানে।')}>
      <WhenReady of={history} waiting={say('Loading forty years of water…', 'চল্লিশ বছরের পানির হিসাব আনা হচ্ছে…')}>
        {(data) => {
          const years = readPeriods(data.annual_history);
          const months = readPeriods(data.monthly_history);
          const anyYears = years.some((y) => y.water !== null);
          const anyMonths = months.some((m) => m.water !== null);
          if (!anyYears && !anyMonths) {
            return (
              <Nothing title={say('This server has no water history for this place', 'এই সার্ভারে এই এলাকার পানির ইতিহাস নেই')}>
                {say('The yearly water maps (JRC Global Surface Water) are loaded for each place separately. They exist for all of Bangladesh; whoever runs this server can add this place.', 'প্রতি বছরের পানির মানচিত্র (JRC Global Surface Water) এলাকা ধরে আলাদা করে আনতে হয়। পুরো বাংলাদেশের জন্যই এগুলো আছে; সার্ভারের দায়িত্বে যিনি আছেন, তিনি এই এলাকা যোগ করতে পারেন।')}
              </Nothing>
            );
          }
          return (
            <>
              {anyYears && <Years years={years} trend={data.annual_water_area_trend} />}
              <div className="mt-16 grid gap-x-14 gap-y-14 border-t border-line pt-12 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
                {anyMonths ? <Months months={months} /> : <div />}
                {activeRegionId && <DryLand key={activeRegionId} placeId={activeRegionId} />}
              </div>
            </>
          );
        }}
      </WhenReady>
    </Level>
  );
}

function Years({ years, trend }: { years: WaterPeriod[]; trend: any }) {
  const { lang } = useWorkspace();
  const phone = usePhone();
  const ends = extremes(years);
  const slope = Number(trend?.linear_water_area_slope_ha_per_year);
  const gaps = years.filter((y) => y.seen === 'not').map((y) => y.period);
  const every = phone ? 10 : 5;
  return (
    <div>
      {ends && (
        <p className="max-w-4xl [text-wrap:balance] text-[clamp(19px,2vw,24px)] font-bold leading-snug tracking-[-0.01em] text-foam">
          {say(
            `The most water was seen in ${ends.most.period}: ${hectares(ends.most.water!)} hectares. In ${ends.least.period} it was ${hectares(ends.least.water!)}.`,
            `সবচেয়ে বেশি পানি দেখা গেছে ${ends.most.period} সালে: ${hectares(ends.most.water!)} হেক্টর। ${ends.least.period} সালে ছিল ${hectares(ends.least.water!)} হেক্টর।`,
          )}
        </p>
      )}
      <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-mist">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-3 rounded-[3px]" style={{ background: ALWAYS }} />
          {say('Water all year', 'সারা বছর পানি')}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-3 rounded-[3px]" style={{ background: SEASONAL }} />
          {say('Water for part of the year', 'বছরের কিছু সময় পানি')}
        </li>
        {years.some((y) => y.seen === 'partly') && (
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-[3px]" style={{ background: `repeating-linear-gradient(45deg, ${SEASONAL} 0 2px, #06181c 2px 4px)` }} />
            {say('Fewer clear pictures: there may have been more', 'পরিষ্কার ছবি কম: আরও পানি থাকতে পারে')}
          </li>
        )}
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="flex h-1.5 w-5 bg-white/15">
            <span className="w-2/3 bg-haze" />
          </span>
          {say('Share of the area that was seen', 'এলাকার কতটা দেখা গেছে')}
        </li>
      </ul>
      <div className="mt-5">
        <WaterBars
          periods={years}
          height={phone ? 230 : 330}
          parts
          label={say('Water by year. Arrow keys move from year to year.', 'বছর ধরে পানি। তীর চিহ্নে এক বছর থেকে আরেক বছরে যান।')}
          tickOf={(p, i) => (i === years.length - 1 || (Number(p) % every === 0 && years.length - 1 - i > (phone ? 5 : 2)) ? p : null)}
          nameOf={(p) => p}
          gapText={say('no clear pictures', 'পরিষ্কার ছবি নেই')}
          marks={ends ? [ends.most].map((p) => ({ period: p.period, text: inWords(p.period) })) : []}
        />
      </div>
      <div className="mt-6 grid gap-x-14 gap-y-5 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
        <div className="space-y-3 text-[15px] leading-relaxed text-mist">
          {Number.isFinite(slope) && Math.abs(slope) >= 1 && (
            <p>
              {slope > 0
                ? say(`From ${trend.period[0]} to ${trend.period[1]} the water area grew by roughly ${Math.round(slope)} hectares a year, with large jumps up and down between years.`, `${trend.period[0]} থেকে ${trend.period[1]} পর্যন্ত পানির এলাকা বছরে মোটামুটি ${Math.round(slope)} হেক্টর করে বেড়েছে, তবে বছরে বছরে অনেক ওঠানামা আছে।`)
                : say(`From ${trend.period[0]} to ${trend.period[1]} the water area shrank by roughly ${Math.round(-slope)} hectares a year, with large jumps up and down between years.`, `${trend.period[0]} থেকে ${trend.period[1]} পর্যন্ত পানির এলাকা বছরে মোটামুটি ${Math.round(-slope)} হেক্টর করে কমেছে, তবে বছরে বছরে অনেক ওঠানামা আছে।`)}{' '}
              {say('This is a rough line through the years. It is not the speed at which a bank moves, and not a forecast.', 'এটি বছরগুলোর উপর টানা মোটামুটি একটি রেখা। এটি তীর সরার গতি নয়, পূর্বাভাসও নয়।')}
            </p>
          )}
          {gaps.length > 0 && <p>{say(`There were no clear pictures in ${gaps.join(', ')}. That does not mean there was no water.`, `${gaps.join(', ')} সালে পরিষ্কার ছবি ছিল না। এর মানে পানি ছিল না, তা নয়।`)}</p>}
        </div>
        <div className="space-y-3">
          <SourceLine
            source="JRC Global Surface Water"
            href={JRC}
            dates="1984–2021"
            unit={say('30 m squares', '৩০ মিটার ঘর')}
            limits={say(
              'Counted inside the watched rectangle, whose border is approximate. Years are compared by what the satellites could see, and in later years they saw a little more. The maps show open water only, not how deep it was, who caused a change or where a bank stood.',
              'পর্যবেক্ষণের চারকোনা এলাকার ভেতরে গোনা, যার সীমা আনুমানিক। স্যাটেলাইট যা দেখতে পেরেছে শুধু তা দিয়েই বছরগুলোর তুলনা, আর পরের দিকে তারা একটু বেশি দেখেছে। মানচিত্রে শুধু খোলা পানি আছে; পানি কত গভীর, কেন বদলেছে বা তীর কোথায় ছিল, তা নেই।',
            )}
          />
          <ChartTable
            lang={lang}
            caption={say('Water by year', 'বছর ধরে পানি')}
            columns={[
              { key: 'period', label: say('Year', 'বছর') },
              { key: 'water', label: say('Water (ha)', 'পানি (হেক্টর)') },
              { key: 'always', label: say('All year (ha)', 'সারা বছর (হেক্টর)') },
              { key: 'seasonal', label: say('Part of the year (ha)', 'কিছু সময় (হেক্টর)') },
              { key: 'share', label: say('Water (% of area seen)', 'পানি (দেখা এলাকার %)') },
              { key: 'coverage', label: say('Area seen (%)', 'দেখা এলাকা (%)') },
            ]}
            rows={years as unknown as Array<Record<string, unknown>>}
          />
        </div>
      </div>
    </div>
  );
}

function Months({ months }: { months: WaterPeriod[] }) {
  const { lang } = useWorkspace();
  const phone = usePhone();
  const ends = extremes(months);
  return (
    <div className="min-w-0">
      <h3 className="text-[22px] font-extrabold leading-snug tracking-[-0.01em] text-foam">{say('How the water comes and goes', 'পানি কীভাবে আসে আর যায়')}</h3>
      {ends && (
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-mist">
          {say(
            `From ${hectares(ends.least.water!)} hectares in ${monthYear(ends.least.period, 'long')} to ${hectares(ends.most.water!)} in ${monthYear(ends.most.period, 'long')}, counting only months that were well seen.`,
            `${monthYear(ends.least.period)}-এ ${hectares(ends.least.water!)} হেক্টর, আর ${monthYear(ends.most.period)}-এ ${hectares(ends.most.water!)} হেক্টর। শুধু ভালোভাবে দেখা মাসগুলো ধরা হয়েছে।`,
          )}
        </p>
      )}
      <div className="mt-5">
        <WaterBars
          periods={months}
          height={phone ? 150 : 190}
          parts={false}
          label={say('Water by month. Arrow keys move from month to month.', 'মাস ধরে পানি। তীর চিহ্নে এক মাস থেকে আরেক মাসে যান।')}
          tickOf={(p) => (p.endsWith('-07') ? p.slice(0, 4) : null)}
          nameOf={(p) => monthYear(p, 'long')}
          marks={ends ? [ends.most].map((m) => ({ period: m.period, text: monthYear(m.period) })) : []}
        />
      </div>
      <div className="mt-3 space-y-3">
        <SourceLine
          source="JRC Global Surface Water v1.5"
          href={JRC}
          dates={say('Jan 2022 – Dec 2024', 'জানুয়ারি ২০২২ – ডিসেম্বর ২০২৪')}
          limits={say(
            'In the monsoon clouds hide much of the ground, so the wettest weeks are often missing: hatched months had fewer clear pictures. These months come from another set of maps than the years above and must not be joined with them.',
            'বর্ষায় মেঘে অনেক জায়গা ঢাকা থাকে, তাই সবচেয়ে ভেজা সপ্তাহগুলো প্রায়ই বাদ পড়ে: দাগ দেওয়া মাসগুলোয় পরিষ্কার ছবি কম ছিল। মাসের হিসাব উপরের বছরের হিসাবের চেয়ে আলাদা মানচিত্র থেকে, দুটো জোড়া দেওয়া যাবে না।',
          )}
        />
        <ChartTable
          lang={lang}
          caption={say('Water by month', 'মাস ধরে পানি')}
          columns={[
            { key: 'period', label: say('Month', 'মাস') },
            { key: 'water', label: say('Water (ha)', 'পানি (হেক্টর)') },
            { key: 'share', label: say('Water (% of area seen)', 'পানি (দেখা এলাকার %)') },
            { key: 'coverage', label: say('Area seen (%)', 'দেখা এলাকা (%)') },
          ]}
          rows={months as unknown as Array<Record<string, unknown>>}
        />
      </div>
    </div>
  );
}
