import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { say } from '../../../i18n/localise';
import { AXIS_TEXT, LABEL_TEXT } from '../../ui/chart';
import { useWidth } from '../useWidth';
import { inWords, monthName, monthYear } from '../words';
import { ticksTo } from '../memory/waterYears';
import type { BankForecast, BankRow } from './bankLine';
import { horizonName, metres, periodName } from './words';

export const WATER = '#22a7b8';
export const LAND = '#a98b5d';
const LEFT = 62;
const YEAR = 10;
const MONTH = 5;
const AHEAD = 34;
const HEAD = 46;

interface DrawnRow extends BankRow {
  y: number;
  h: number;
  source: 'year' | 'month' | 'latest';
}

export function rowWords(row: BankRow): string {
  switch (row.kind) {
    case 'bank':
      return say(`Bank ${metres(row.at!)} from the start of the line`, `রেখার শুরু থেকে ${metres(row.at!)} দূরে তীর`);
    case 'water':
      return say('Water along the whole line', 'পুরো রেখা জুড়ে পানি');
    case 'many':
      return say('More than one bank on the line', 'রেখায় একাধিক তীর');
    case 'land':
      return say('The line began on land', 'রেখার শুরু ছিল মাটিতে');
    default:
      return say('No clear picture', 'পরিষ্কার ছবি নেই');
  }
}

/**
 * The drawn line seen again and again: every row is one satellite map, water on the left, land on the right, the newest
 * at the bottom. Below it, set apart, the range in which the bank may stand later.
 */
export function BankPicture({ years, months, latest, forecast, length }: { years: BankRow[]; months: BankRow[]; latest: BankRow[]; forecast: BankForecast | null; length: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const id = useId();
  const right = 10;
  const plot = Math.max(1, width - LEFT - right);
  const x = (m: number) => LEFT + (Math.max(0, Math.min(length, m)) / length) * plot;

  // ---- where every row stands
  let y = HEAD;
  const rows: DrawnRow[] = [];
  const add = (list: BankRow[], h: number, source: DrawnRow['source']) => {
    for (const row of list) {
      rows.push({ ...row, y, h, source });
      y += h;
    }
  };
  add(years, YEAR, 'year');
  let monthsAt: number | null = null;
  if (months.length) {
    y += 26;
    monthsAt = y;
    add(months, MONTH, 'month');
  }
  let latestAt: number | null = null;
  if (latest.length) {
    y += 28;
    latestAt = y;
    add(latest, YEAR * 1.6, 'latest');
  }
  const latestYears = [...new Set(latest.map((r) => r.period.slice(0, 4)))].join('–');
  const seenEnd = y;
  const horizons = forecast?.horizons.filter((h) => h.wide && !h.passed) ?? [];
  const aheadAt = seenEnd + 40;
  const height = horizons.length ? aheadAt + horizons.length * AHEAD + 8 : seenEnd + 8;

  const ticks = ticksTo(length, width < 520 ? 2 : 4).filter((t) => t <= length);
  const read = at === null ? null : rows[at];
  const pick = (event: PointerEvent<HTMLElement>) => {
    const py = event.clientY - event.currentTarget.getBoundingClientRect().top;
    const i = rows.findIndex((r) => py >= r.y && py < r.y + r.h);
    setAt(i < 0 ? null : i);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const now = at ?? rows.length;
    const next = { ArrowUp: now - 1, ArrowDown: now + 1, ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: rows.length - 1 }[event.key];
    if (event.key === 'Escape') setAt(null);
    if (next === undefined) return;
    event.preventDefault();
    setAt(Math.max(0, Math.min(rows.length - 1, next)));
  };
  const spoken = (r: BankRow) => `${periodName(r.period)}: ${rowWords(r)}`;

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={say('The bank along your line, picture by picture. Arrow keys move through time.', 'আপনার রেখা বরাবর তীর, ছবির পর ছবি। তীর চিহ্নে সময়ের আগে-পরে যান।')}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, rows.length - 1)}
      aria-valuenow={at ?? Math.max(0, rows.length - 1)}
      aria-valuetext={rows.length ? spoken(rows[at ?? rows.length - 1]) : ''}
      onPointerMove={pick}
      onPointerDown={pick}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
      onBlur={() => setAt(null)}
      onKeyDown={onKeyDown}
      className="relative select-none rounded-md outline-offset-8"
      style={{ height }}
    >
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={height} className="block overflow-visible">
          <defs>
            <pattern id={`${id}many`} width="12" height="12" patternUnits="userSpaceOnUse">
              <rect width="12" height="12" fill={LAND} fillOpacity="0.4" />
              <rect width="6" height="12" fill={WATER} fillOpacity="0.55" />
            </pattern>
          </defs>
          <text x={LEFT} y={14} fontSize="13" fontWeight="700" fill="#53d5dc">
            {say('Water side', 'পানির দিক')}
          </text>
          <text x={width - right} y={14} textAnchor="end" fontSize="13" fontWeight="700" fill="#d8c199">
            {say('Land side', 'মাটির দিক')}
          </text>
          {ticks.map((t) => (
            <g key={t}>
              <path d={`M${x(t)} ${HEAD - 6}V${height - 8}`} stroke="rgba(255,255,255,0.09)" />
              <text x={x(t)} y={HEAD - 13} textAnchor={t === 0 ? 'start' : x(t) > width - 40 ? 'end' : 'middle'} fontSize="12" fill={AXIS_TEXT}>
                {inWords(`${t.toLocaleString('en-US')} m`)}
              </text>
            </g>
          ))}

          {rows.map((r) => {
            const h = Math.max(2, r.h - (r.source === 'month' ? 1 : 2));
            const all = { x: LEFT, y: r.y, width: plot, height: h };
            return (
              <g key={`${r.source} ${r.period}`}>
                {r.kind === 'bank' && (
                  <>
                    <rect {...all} width={Math.max(0, x(r.at!) - LEFT - 1)} fill={WATER} />
                    <rect {...all} x={x(r.at!) + 1} width={Math.max(0, width - right - x(r.at!) - 1)} fill={LAND} />
                    <rect x={x(r.at!) - 1.5} y={r.y - 1} width={3} height={h + 2} fill="#f4f8f7" />
                  </>
                )}
                {r.kind === 'water' && <rect {...all} fill={WATER} fillOpacity="0.5" />}
                {r.kind === 'many' && <rect {...all} fill={`url(#${id}many)`} />}
                {r.kind === 'land' && <rect {...all} fill={LAND} fillOpacity="0.4" />}
                {r.kind === 'unseen' && <path d={`M${LEFT} ${r.y + h / 2}H${width - right}`} stroke="rgba(183,200,198,0.35)" strokeDasharray="1 6" />}
                {r.source === 'year' && Number(r.period) % 5 === 0 && (
                  <text x={LEFT - 10} y={r.y + h / 2 + 4} textAnchor="end" fontSize="12" fill={AXIS_TEXT}>
                    {inWords(r.period)}
                  </text>
                )}
                {r.source === 'month' && r.period.endsWith('-06') && (
                  <text x={LEFT - 10} y={r.y + 6} textAnchor="end" fontSize="12" fill={AXIS_TEXT}>
                    {inWords(r.period.slice(0, 4))}
                  </text>
                )}
                {r.source === 'latest' && (
                  <text x={LEFT - 10} y={r.y + h / 2 + 4} textAnchor="end" fontSize="12" fontWeight="700" fill={LABEL_TEXT}>
                    {/^\d{4}-\d{2}/.test(r.period) ? monthName(r.period) : inWords(r.period)}
                  </text>
                )}
              </g>
            );
          })}
          {monthsAt !== null && (
            <text x={LEFT} y={monthsAt - 8} fontSize="12" fill={LABEL_TEXT}>
              {say('Month by month', 'মাসে মাসে')}
            </text>
          )}

          {latestAt !== null && (
            <text x={LEFT} y={latestAt - 8} fontSize="12" fill={LABEL_TEXT}>
              {say(`Newest pictures, ${latestYears}`, `সবচেয়ে নতুন ছবি, ${inWords(latestYears)}`)}
            </text>
          )}

          {/* what may come */}
          {horizons.length > 0 && forecast && (
            <>
              <path d={`M${x(forecast.lastAt)} ${seenEnd}V${aheadAt + horizons.length * AHEAD - 8}`} stroke="#f4f8f7" strokeWidth="1.5" strokeDasharray="5 4" />
              {/* the dark rim keeps the words readable where the line runs through them */}
              <text x={LEFT} y={aheadAt - 12} fontSize="12" fill={LABEL_TEXT} stroke="#040f11" strokeWidth="5" paintOrder="stroke">
                {forecast.old ? say(`Counted from ${periodName(forecast.lastPeriod)}, too old for today`, `${inWords(periodName(forecast.lastPeriod))} থেকে গোনা সীমা, আজকের জন্য পুরোনো`) : say('Where the bank may stand later', 'পরে তীর কোথায় থাকতে পারে')}
              </text>
              {horizons.map((h, i) => {
                const top = aheadAt + i * AHEAD;
                return (
                  <g key={h.label} opacity={forecast.old ? 0.45 : 1}>
                    <text x={LEFT - 10} y={top + 15} textAnchor="end" fontSize="12" fontWeight="700" fill="#f4f8f7">
                      {inWords(h.due ? monthYear(h.due) : horizonName(h))}
                    </text>
                    <rect x={x(h.wide![0])} y={top + 1} width={x(h.wide![1]) - x(h.wide![0])} height={20} rx={4} fill="#ffc563" fillOpacity="0.2" stroke="#ffc563" strokeOpacity="0.6" strokeDasharray="3 3" />
                    {h.narrow && <rect x={x(h.narrow[0])} y={top + 6} width={x(h.narrow[1]) - x(h.narrow[0])} height={10} rx={3} fill="#ffc563" fillOpacity="0.6" />}
                    {forecast.givesDistance && <rect x={x(h.at) - 1.5} y={top - 2} width={3} height={26} rx={1.5} fill="#f4f8f7" />}
                  </g>
                );
              })}
            </>
          )}
          {read && <rect x={LEFT - 3} y={read.y - 1.5} width={plot + 6} height={read.h + 1} fill="none" stroke="#f4f8f7" strokeWidth="1.5" rx="2" />}
        </svg>
      )}
      {read && (
        <div aria-hidden="true" className="pointer-events-none absolute z-10 rounded-xl border border-line bg-[rgba(8,24,27,0.97)] px-3.5 py-2 text-xs leading-relaxed text-mist shadow-dock" style={{ left: LEFT + 12, ...(read.y > height * 0.6 ? { bottom: height - read.y + 8 } : { top: read.y + read.h + 8 }) }}>
          <strong className="tabular block text-sm text-foam">{periodName(read.period)}</strong>
          {rowWords(read)}
        </div>
      )}
    </div>
  );
}
