import { say } from '../../../i18n/localise';
import { SERIES } from '../../ui/chart';
import { useWidth } from '../useWidth';
import { dayMonth, inWords } from '../words';
import type { RainDay } from './rainDays.ts';

const HEIGHT = 84;

/** The same rain added up day after day, in its own small picture so that the two scales are never mixed. */
export function RainTotal({ days, total }: { days: RainDay[]; total: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const known = days.filter((d) => d.sofar !== null);
  if (known.length < 2 || total <= 0) return null;
  const x = (i: number) => (i / (days.length - 1)) * (width - 2) + 1;
  const y = (mm: number) => HEIGHT - 1 - (mm / total) * (HEIGHT - 8);
  const line = known.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.sofar!).toFixed(1)}`).join('');
  return (
    <div>
      <div
        ref={box}
        role="img"
        aria-label={inWords(say(`The rain added up: from 0 on ${dayMonth(days[0].date)} to ${total.toFixed(0)} mm on ${dayMonth(days[days.length - 1].date)}`, `যোগ করা বৃষ্টি: ${dayMonth(days[0].date)} ০ থেকে ${dayMonth(days[days.length - 1].date)} ${total.toFixed(0)} mm`))}
        style={{ height: HEIGHT }}
      >
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={HEIGHT} className="block">
            <path d={`${line}L${x(known.length - 1).toFixed(1)} ${HEIGHT}L1 ${HEIGHT}Z`} fill={SERIES[0]} fillOpacity={0.16} />
            <path d={line} fill="none" stroke={SERIES[0]} strokeWidth={2} strokeLinejoin="round" />
            <circle cx={x(known.length - 1) - 3} cy={y(known[known.length - 1].sofar!) + 1} r={4} fill={SERIES[0]} stroke="#0d2226" strokeWidth={2} />
            <line x1={0} x2={width} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} stroke="rgba(255,255,255,0.18)" />
          </svg>
        )}
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-mist">{say('How the total grew, day by day', 'মোট বৃষ্টি দিনে দিনে যেভাবে বেড়েছে')}</p>
    </div>
  );
}
