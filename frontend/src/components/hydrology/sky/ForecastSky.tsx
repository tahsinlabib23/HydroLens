import { say } from '../../../i18n/localise';
import { NumberTable } from '../NumberTable';
import { SERIES } from '../../ui/chart';
import { ProbeTip } from '../ProbeTip';
import { useProbe } from '../useProbe';
import { useWidth } from '../useWidth';
import { clock, dayMonth, inWords, rainAmount, weekday } from '../words';
import { HOURS_PER_STEP, type Forecast, type ForecastStep } from './forecast';

const CLOUD_TOP = 8;
const CLOUD_FULL = 50;
/** the rain begins just under the thickest cloud */
const FALL_FROM = CLOUD_TOP + CLOUD_FULL + 12;
const FALL_WET = 132;
const FALL_DRY = 30;
/** Under this many millimetres in three hours the scale stays the same, so that drizzle does not look like a downpour. */
const SMALLEST_SCALE = 6;

/** The underside of the clouds: the thicker the band, the more of the sky is covered. */
function cloudPath(steps: ForecastStep[], width: number): string {
  const x = (i: number) => ((i + 0.5) / steps.length) * width;
  const y = (s: ForecastStep) => CLOUD_TOP + ((s.cloud ?? 0) / 100) * CLOUD_FULL;
  let d = `M0 0V${y(steps[0]).toFixed(1)}L${x(0).toFixed(1)} ${y(steps[0]).toFixed(1)}`;
  for (let i = 1; i < steps.length; i++) {
    const middle = (x(i - 1) + x(i)) / 2;
    d += `C${middle.toFixed(1)} ${y(steps[i - 1]).toFixed(1)} ${middle.toFixed(1)} ${y(steps[i]).toFixed(1)} ${x(i).toFixed(1)} ${y(steps[i]).toFixed(1)}`;
  }
  return `${d}L${width} ${y(steps[steps.length - 1]).toFixed(1)}V0Z`;
}

/** The next days as a strip of sky: cloud above, rain falling from it, the sum of each day written below. */
export function ForecastSky({ forecast }: { forecast: Forecast }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const { days, steps, today } = forecast;
  const probe = useProbe({ count: steps.length, left: 0, right: width, start: Math.floor(forecast.now ?? 0), page: 24 / HOURS_PER_STEP });

  const most = Math.max(...steps.map((s) => s.mm ?? 0));
  const wet = most >= 1;
  const scale = Math.max(SMALLEST_SCALE, most);
  const fall = wet ? FALL_WET : FALL_DRY;
  const height = FALL_FROM + fall + 14;
  const slot = width / steps.length;
  const bar = Math.min(14, Math.max(3, slot - 3));
  const nowX = forecast.now === null ? null : (forecast.now / steps.length) * width;
  const marks = wet ? [scale / 2, scale].map((v) => Math.floor(v)) : [];
  const read = probe.at === null ? null : steps[probe.at];

  const amount = (mm: number | null) => (mm === null ? '–' : mm < 0.1 ? say('Dry', 'শুকনো') : `${rainAmount(mm)} mm`);
  const span = (s: ForecastStep) => {
    const hour = Number(s.start.slice(11, 13));
    return say(`${weekday(s.start)}, ${clock(hour)} to ${clock(hour + HOURS_PER_STEP)}`, `${weekday(s.start)}, ${clock(hour)} থেকে ${clock(hour + HOURS_PER_STEP)}`);
  };
  const detail = (s: ForecastStep) =>
    [s.chance === null ? null : say(`chance of rain ${Math.round(s.chance)}%`, `বৃষ্টির সম্ভাবনা ${Math.round(s.chance)}%`), s.cloud === null ? null : say(`cloud ${Math.round(s.cloud)}%`, `মেঘ ${Math.round(s.cloud)}%`)]
      .filter(Boolean)
      .join(', ');

  return (
    <figure>
      <figcaption className="sr-only">{say('Cloud and rain expected for the next days, in steps of three hours', 'সামনের দিনগুলোর মেঘ ও বৃষ্টি, তিন ঘণ্টা করে')}</figcaption>
      <ol className="grid" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((day, i) => (
          <li key={day.date} className={`border-l border-hair pb-2 pl-2 sm:pl-3 ${i === 0 ? 'border-l-transparent !pl-0' : ''}`}>
            <span className="block truncate text-[13px] font-bold text-foam sm:text-sm">
              {day.date === today ? (
                say('Today', 'আজ')
              ) : (
                <>
                  <span className="sm:hidden">{weekday(day.date, 'short')}</span>
                  <span className="max-sm:hidden">{weekday(day.date)}</span>
                </>
              )}
            </span>
            <span className="block text-xs text-mist max-sm:hidden">{dayMonth(day.date)}</span>
          </li>
        ))}
      </ol>

      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label={say('Read the forecast hour by hour. Use the arrow keys.', 'ঘণ্টা ধরে পূর্বাভাস পড়ুন। তীর চিহ্নের বোতাম ব্যবহার করুন।')}
        aria-valuemin={0}
        aria-valuemax={steps.length - 1}
        aria-valuenow={probe.at ?? Math.floor(forecast.now ?? 0)}
        aria-valuetext={inWords(`${span(read ?? steps[Math.floor(forecast.now ?? 0)])}: ${amount((read ?? steps[Math.floor(forecast.now ?? 0)]).mm)}, ${detail(read ?? steps[Math.floor(forecast.now ?? 0)])}`)}
        className="relative cursor-crosshair touch-pan-y rounded-sm"
        style={{ height }}
        {...probe.handlers}
      >
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="block">
            {days.map((day, i) => i > 0 && <line key={day.date} x1={(i / days.length) * width + 0.5} x2={(i / days.length) * width + 0.5} y1={0} y2={height} stroke="rgba(255,255,255,0.08)" />)}
            <path d={cloudPath(steps, width)} fill="#b7c8c6" fillOpacity={0.26} />
            {marks.map((v) => (
              <g key={v}>
                <line x1={0} x2={width} y1={FALL_FROM + (v / scale) * fall} y2={FALL_FROM + (v / scale) * fall} stroke="rgba(255,255,255,0.09)" />
                <text x={width - 2} y={FALL_FROM + (v / scale) * fall - 5} textAnchor="end" fontSize={12} fill="#8fa5a3">
                  {inWords(`${v} mm`)}
                </text>
              </g>
            ))}
            <line x1={0} x2={width} y1={FALL_FROM - 0.5} y2={FALL_FROM - 0.5} stroke="rgba(255,255,255,0.18)" />
            {steps.map((s, i) => {
              const long = ((s.mm ?? 0) / scale) * fall;
              if (long < 0.6) return null;
              const x = i * slot + (slot - bar) / 2;
              const r = Math.min(3.5, bar / 2, long);
              return <path key={s.start} d={`M${x} ${FALL_FROM}h${bar}v${long - r}q0 ${r} ${-r} ${r}h${-(bar - 2 * r)}q${-r} 0 ${-r} ${-r}Z`} fill={SERIES[0]} fillOpacity={s.past ? 0.35 : 1} />;
            })}
            {nowX !== null && (
              <>
                <rect x={0} y={0} width={nowX} height={height} fill="#0d2226" fillOpacity={0.55} />
                <line x1={nowX} x2={nowX} y1={0} y2={height} stroke="#53d5dc" strokeWidth={1.5} />
              </>
            )}
            {probe.at !== null && <line x1={(probe.at + 0.5) * slot} x2={(probe.at + 0.5) * slot} y1={0} y2={height} stroke="rgba(255,255,255,0.45)" />}
          </svg>
        )}
        {read && (
          <ProbeTip x={(probe.at! + 0.5) * slot} width={width} top={8} value={amount(read.mm)}>
            <span className="block">{span(read)}</span>
            <span className="block">{detail(read)}</span>
          </ProbeTip>
        )}
      </div>

      <ol className="grid border-t border-line" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((day, i) => (
          <li key={day.date} className={`tabular border-l border-hair pl-2 pt-2.5 sm:pl-3 ${i === 0 ? 'border-l-transparent !pl-0' : ''}`}>
            <span className={`block text-[13px] font-bold leading-tight sm:text-lg ${(day.mm ?? 0) >= 0.1 ? 'text-foam' : 'text-mist max-sm:text-xs max-sm:font-semibold max-sm:tracking-tight'}`}>
              {day.mm === null || day.mm < 0.1 ? (
                amount(day.mm)
              ) : (
                <>
                  {rainAmount(day.mm)}
                  <span className="max-sm:hidden"> mm</span>
                </>
              )}
            </span>
            {day.chance !== null && (
              <span className="mt-0.5 block text-xs leading-snug text-mist">
                {Math.round(day.chance)}%<span className="max-lg:hidden">{say(' chance', ' সম্ভাবনা')}</span>
              </span>
            )}
          </li>
        ))}
      </ol>

      <p className="mt-4 max-w-prose text-xs leading-relaxed text-mist">
        {say(
          'The pale band is cloud: the thicker it is, the more of the sky is covered. Bars hanging from the line are rain in three hours. Below each day: its rain still to come in millimetres, and the highest chance of rain.',
          'উপরের হালকা ফালিটি মেঘ: যত চওড়া, আকাশ তত বেশি ঢাকা। রেখা থেকে নেমে আসা দাগ মানে তিন ঘণ্টার বৃষ্টি। প্রতিটি দিনের নিচে: আরও কত মিলিমিটার বৃষ্টি হতে পারে, আর বৃষ্টির সর্বোচ্চ সম্ভাবনা।',
        )}
      </p>
      <div className="mt-2">
        <NumberTable
          caption={say('Forecast by day', 'দিন ধরে পূর্বাভাস')}
          columns={[
            { key: 'day', label: say('Day', 'দিন') },
            { key: 'mm', label: say('Rain (mm)', 'বৃষ্টি (মিমি)') },
            { key: 'chance', label: say('Highest chance (%)', 'সর্বোচ্চ সম্ভাবনা (%)') },
            { key: 'cloud', label: say('Cloud (%)', 'মেঘ (%)') },
          ]}
          rows={days.map((d) => ({ day: `${weekday(d.date)}, ${dayMonth(d.date)}`, mm: d.mm === null ? null : Number(d.mm.toFixed(1)), chance: d.chance, cloud: d.cloud === null ? null : Math.round(d.cloud) }))}
        />
      </div>
    </figure>
  );
}
