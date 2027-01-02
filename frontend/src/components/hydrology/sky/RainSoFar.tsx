import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { usePhone } from '../../../hooks/useMedia';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { longDate } from '../../../utils/format';
import { useCan } from '../../../utils/session';
import { NumberTable } from '../NumberTable';
import { axis, barCursor, grid, SERIES } from '../../ui/chart';
import { ChartTip } from '../../ui/ChartTip';
import { JobProgress, SourceLine } from '../../ui/Data';
import { ListenButton } from '../../common/ListenButton';
import { Field } from '../../ui/Field';
import { Nothing, Problem, WhenReady } from '../../ui/Notes';
import { dayMonth, inWords, rainAmount } from '../words';
import { fillDays, LONGEST_PERIOD, periodDays, wettest, type RainDay } from './rainDays.ts';
import { RainTotal } from './RainTotal';
import { useRainPeriod, type ChirpsSummary } from './useRainPeriod';

const days = (n: number) => say(`${n} ${n === 1 ? 'day' : 'days'}`, `${n} দিন`);

/** Rain measured day by day (CHIRPS), with a free choice of dates. */
export function RainSoFar({ placeId }: { placeId: string }) {
  const { rain, draft, setDraft, valid, show, job, importDays, importError } = useRainPeriod(placeId);
  const scanned = useWorkspace().activeRegion?.aoi_source === 'visitor_scan';
  // the server fetches rain for the watched places only
  const canImport = useCan('upazila_reviewer') && !scanned;
  const busy = rain.state === 'loading' || job !== null;

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="max-w-md">
          <h3 className="text-[22px] font-bold leading-snug tracking-[-0.01em] text-foam">{say('Rain that has already fallen', 'যে বৃষ্টি পড়ে গেছে')}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-mist">
            {say('Measured from space and corrected with rain gauges on the ground. The newest days come some weeks late.', 'মহাকাশ থেকে মাপা, মাটিতে বসানো বৃষ্টিমাপক দিয়ে ঠিক করা। নতুন দিনের তথ্য কয়েক সপ্তাহ পরে আসে।')}
          </p>
        </div>
        <form
          className="grid w-full grid-cols-2 items-end gap-3 sm:flex sm:w-auto"
          onSubmit={(event) => {
            event.preventDefault();
            show();
          }}
        >
          <Field label={say('From', 'থেকে')}>
            {(ids) => <input {...ids} type="date" required value={draft.start} onChange={(event) => setDraft({ ...draft, start: event.target.value })} className="control min-h-[44px] sm:w-[158px]" />}
          </Field>
          <Field label={say('To', 'পর্যন্ত')}>
            {(ids) => <input {...ids} type="date" required value={draft.end} onChange={(event) => setDraft({ ...draft, end: event.target.value })} className="control min-h-[44px] sm:w-[158px]" />}
          </Field>
          <button type="submit" disabled={!valid || busy} className="btn min-h-[44px] btn-light max-sm:col-span-2">
            {say('Show these days', 'এই দিনগুলো দেখান')}
          </button>
        </form>
      </div>

      {draft.start && draft.end && !valid && (
        <p role="status" className="mt-3 text-sm font-semibold text-place-text">
          {periodDays(draft.start, draft.end) > LONGEST_PERIOD ? say('Choose one year at most.', 'সর্বোচ্চ এক বছর বেছে নিন।') : say('The first date must come before the second.', 'প্রথম তারিখটি দ্বিতীয়টির আগে হতে হবে।')}
        </p>
      )}

      <div className="mt-7">
        <WhenReady of={rain} waiting={say('Loading the daily rain…', 'প্রতিদিনের বৃষ্টির তথ্য আনা হচ্ছে…')}>
          {(data) => (
            <div className={`transition-opacity duration-300 ${rain.state === 'loading' ? 'opacity-55' : ''}`} aria-busy={rain.state === 'loading'}>
              {data.available_days > 0 ? (
                <>
                  <Measured data={data} />
                  <ListenButton
                    className="mt-5"
                    about={say('rain', 'বৃষ্টি')}
                    text={say(
                      `Rain from ${longDate(data.start_date_utc)} to ${longDate(data.end_date_utc)}. ${data.center_total_mm != null ? `Total: ${data.center_total_mm.toFixed(0)} millimetres. ` : 'Some days are missing. '}${data.center_mean_mm_day != null ? `On average ${data.center_mean_mm_day.toFixed(1)} millimetres a day.` : ''}`,
                      `${longDate(data.start_date_utc)} থেকে ${longDate(data.end_date_utc)} পর্যন্ত বৃষ্টি। ${data.center_total_mm != null ? `মোট ${data.center_total_mm.toFixed(0)} মিলিমিটার। ` : 'কিছু দিনের তথ্য নেই। '}${data.center_mean_mm_day != null ? `গড়ে দিনে ${data.center_mean_mm_day.toFixed(1)} মিলিমিটার।` : ''}`,
                    )}
                  />
                </>
              ) : (
                <Nothing title={say('This server has no rain for these days yet', 'এই দিনগুলোর বৃষ্টির তথ্য এই সার্ভারে এখনো নেই')}>
                  {scanned ? say('Day-by-day rain is only fetched for the watched places, not for places found with a scan.', 'দিনভিত্তিক বৃষ্টির তথ্য শুধু নজরদারির জায়গাগুলোর জন্য আনা হয়, স্ক্যান করা জায়গার জন্য নয়।') : say('Choose other dates. Officials who may check results can also have the days fetched.', 'অন্য তারিখ বেছে নিন। যে কর্মকর্তারা ফলাফল যাচাই করেন, তাঁরা দিনগুলো আনাতেও পারেন।')}
                </Nothing>
              )}
            </div>
          )}
        </WhenReady>
      </div>

      {canImport && (
        <div className="mt-6 max-w-xl border-t border-hair pt-5">
          {job ? (
            <JobProgress percent={job.percent} message={job.message} />
          ) : (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <button type="button" onClick={importDays} disabled={!valid || busy} className="btn btn-sm btn-quiet">
                <Download aria-hidden="true" className="h-4 w-4" />
                {say('Fetch these dates for this server', 'এই তারিখগুলো সার্ভারে আনুন')}
              </button>
              <p className="min-w-0 flex-1 text-xs leading-relaxed text-mist">{say('For officials: loads the chosen dates from CHIRPS, up to one year at a time.', 'কর্মকর্তাদের জন্য: বেছে নেওয়া তারিখের তথ্য CHIRPS থেকে আনে, একবারে সর্বোচ্চ এক বছর।')}</p>
            </div>
          )}
          {importError && <Problem message={importError} className="mt-4" />}
        </div>
      )}
    </section>
  );
}

function Measured({ data }: { data: ChirpsSummary }) {
  const phone = usePhone();
  const all = fillDays(data.days, data.start_date_utc, data.end_date_utc);
  const rows = all.map((day, x) => ({ ...day, x }));
  const gaps = rows.filter((r) => r.mm === null);
  const most = wettest(all);
  const dry = all.filter((d) => d.mm !== null && d.mm < 1).length;
  const step = Math.max(1, Math.ceil(rows.length / (phone ? 3 : 6)));
  const ticks = rows.filter((r) => r.x % step === 0).map((r) => r.x);
  // the server gives no total when days are missing; the days it has can still be added up
  const measured = all.reduce((sum, day) => sum + (day.mm ?? 0), 0);
  const complete = data.missing_days === 0 && data.center_total_mm !== null;

  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="flex flex-col max-lg:grid max-lg:grid-cols-2 max-lg:items-end max-lg:gap-x-8">
        <div>
          <p className="tabular text-[52px] font-extrabold leading-none tracking-[-0.03em] text-foam">
            {(data.center_total_mm ?? measured).toFixed(0)}
            <span className="ml-1.5 text-xl font-semibold tracking-normal text-mist">mm</span>
          </p>
          <p className="mt-2 text-sm leading-relaxed text-mist">
            {complete ? say(`fell in ${days(data.requested_days)}`, `${days(data.requested_days)}ে পড়েছে`) : say(`on ${data.available_days} of ${data.requested_days} days. The other days are missing, so the real total is higher or the same.`, `${data.requested_days} দিনের মধ্যে ${data.available_days} দিনের বৃষ্টি। বাকি দিনের তথ্য নেই, তাই আসল মোট এর সমান বা বেশি।`)}
          </p>
        </div>
        {complete && (
          <div className="max-lg:min-w-0 lg:mt-7">
            <RainTotal days={all} total={data.center_total_mm!} />
          </div>
        )}
        <dl className="mt-6 grid gap-3 border-t border-hair pt-4 text-sm leading-snug max-lg:col-span-2 max-lg:grid-cols-3 max-sm:grid-cols-1">
          {most && (
            <Fact name={say('Wettest day', 'সবচেয়ে বেশি বৃষ্টি')}>
              {dayMonth(most.date)}, {`${rainAmount(most.mm!)} mm`}
            </Fact>
          )}
          <Fact name={say('Days with under 1 mm', '১ মিমির কম বৃষ্টির দিন')}>{dry}</Fact>
          {data.center_mean_mm_day !== null && <Fact name={complete ? say('Average', 'গড়ে') : say('Average of the measured days', 'যেসব দিনের মাপ আছে তার গড়')}>{`${data.center_mean_mm_day.toFixed(1)} mm`} {say('a day', 'প্রতিদিন')}</Fact>}
        </dl>
      </div>

      <figure className="min-w-0">
        <figcaption className="text-sm font-semibold text-foam">
          {say('Rain on each day, in millimetres', 'প্রতিদিনের বৃষ্টি, মিলিমিটারে')}
        </figcaption>
        <div className="mt-3 h-[250px] sm:h-[292px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} accessibilityLayer margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap={2} title={say('Rain on each day', 'প্রতিদিনের বৃষ্টি')}>
              <defs>
                <pattern id="rain-gap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <path d="M1 0V6" stroke="#b7c8c6" strokeOpacity="0.28" strokeWidth="1.4" />
                </pattern>
              </defs>
              {gaps.map((r) => (
                <ReferenceArea key={r.date} x1={r.x - 0.5} x2={r.x + 0.5} fill="url(#rain-gap)" fillOpacity={1} ifOverflow="hidden" />
              ))}
              <CartesianGrid {...grid} />
              <XAxis {...axis} type="number" dataKey="x" domain={[-0.5, rows.length - 0.5]} ticks={ticks} interval="preserveStartEnd" minTickGap={10} tickFormatter={(x: number) => (rows[x] ? dayMonth(rows[x].date) : '')} />
              <YAxis {...axis} axisLine={false} width={34} allowDecimals={false} tickFormatter={(v: number) => inWords(String(v))} />
              <Tooltip
                cursor={barCursor}
                content={
                  <ChartTip
                    title={(point: RainDay) => longDate(point.date)}
                    format={(v, row) => inWords(`${rainAmount(Number(v))} mm${row.payload.low !== null && row.payload.high !== null ? say(` (${rainAmount(row.payload.low)} to ${rainAmount(row.payload.high)} around it)`, ` (আশপাশে ${rainAmount(row.payload.low)} থেকে ${rainAmount(row.payload.high)})`) : ''}`)}
                  />
                }
              />
              <Bar dataKey="mm" name={say('rain', 'বৃষ্টি')} fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        {gaps.length > 0 && (
          <p className="mt-2 flex items-center gap-2 text-xs text-mist">
            <svg aria-hidden="true" width="22" height="12">
              <rect width="22" height="12" fill="url(#rain-gap)" stroke="rgba(255,255,255,0.18)" />
            </svg>
            {say('Hatched: no measurement on this server. It does not mean that the day was dry.', 'দাগ কাটা অংশ: এই সার্ভারে মাপ নেই। এর মানে দিনটি শুকনো ছিল না।')}
          </p>
        )}
        <div className="mt-3">
          <NumberTable
            caption={say('Rain by day', 'দিনভিত্তিক বৃষ্টি')}
            columns={[
              { key: 'date', label: say('Date', 'তারিখ') },
              { key: 'mm', label: say('Rain (mm)', 'বৃষ্টি (মিমি)') },
              { key: 'low', label: say('Lowest nearby (mm)', 'আশপাশে সবচেয়ে কম (মিমি)') },
              { key: 'high', label: say('Highest nearby (mm)', 'আশপাশে সবচেয়ে বেশি (মিমি)') },
              { key: 'sofar', label: say('Added up (mm)', 'যোগফল (মিমি)') },
            ]}
            rows={all.map((d) => ({ ...d }))}
          />
        </div>
        <SourceLine
          className="mt-4"
          source={say('CHIRPS v3, University of California', 'CHIRPS v3, ক্যালিফোর্নিয়া বিশ্ববিদ্যালয়')}
          href={data.dataset_url || 'https://developers.google.com/earth-engine/datasets/catalog/UCSB-CHC_CHIRPS_V3_DAILY_RNL'}
          dates={say(`${longDate(data.start_date_utc)} to ${longDate(data.end_date_utc)}`, `${longDate(data.start_date_utc)} থেকে ${longDate(data.end_date_utc)}`)}
          unit={say(`one square of about ${data.grid_spacing_km_approx} km`, `প্রায় ${data.grid_spacing_km_approx} কিমির একটি ঘর`)}
          limits={
            <>
              <p>
                {say(
                  'The value stands for the whole square, not for one field or canal. The satellite sees totals of five days, which a weather model spreads over the single days, so one day can be off by a day. Days run from 6 am to 6 am Bangladesh time. This is not a river level, a forecast or a flood warning.',
                  'মানটি পুরো ঘরের, একটি জমি বা খালের নয়। স্যাটেলাইট পাঁচ দিনের মোট দেখে, আবহাওয়ার মডেল তা দিনে দিনে ভাগ করে, তাই এক দিন এদিক-ওদিক হতে পারে। দিন ধরা হয় বাংলাদেশ সময় সকাল ৬টা থেকে সকাল ৬টা। এটি নদীর পানির উচ্চতা, পূর্বাভাস বা বন্যা সতর্কবার্তা নয়।',
                )}
              </p>
              <p className="mt-2 text-haze">
                {data.attribution}{' '}
                <a href={data.license_url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foam">
                  {say('Licence CC BY 4.0', 'লাইসেন্স CC BY 4.0')}
                </a>
              </p>
            </>
          }
        />
      </figure>
    </div>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-haze">{name}</dt>
      <dd className="tabular mt-0.5 font-semibold text-foam">{children}</dd>
    </div>
  );
}
