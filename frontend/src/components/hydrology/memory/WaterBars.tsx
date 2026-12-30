import { useId } from 'react';
import { say } from '../../../i18n/localise';
import { AXIS_TEXT, GRID, LABEL_TEXT } from '../../ui/chart';
import { ProbeTip } from '../ProbeTip';
import { useProbe } from '../useProbe';
import { useWidth } from '../useWidth';
import { inWords } from '../words';
import { ticksTo, type WaterPeriod } from './waterYears';

/** Water that is always there, and the water that comes on top of it in the wet season. */
export const ALWAYS = '#8fd9dd';
export const SEASONAL = '#1f8794';
const TOP = 34;
const STRIP = 14;
const THICKEST = 24;

export interface Mark {
  period: string;
  text: string;
}

/**
 * Water by year or month, in hectares. Under the bars a strip shows how much of the area the satellites saw: a period
 * without a clear view is an empty, hatched column and never a zero.
 */
export function WaterBars({ periods, height, tickOf, nameOf, marks, label, parts, gapText }: { periods: WaterPeriod[]; height: number; tickOf: (period: string, i: number) => string | null; nameOf: (period: string) => string; marks: Mark[]; label: string; parts: boolean; gapText?: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const hatch = useId();
  const left = width < 520 ? 49 : 56;
  const plotW = Math.max(1, width - left);
  const slot = plotW / periods.length;
  const bar = Math.min(THICKEST, Math.max(2, slot - (slot > 12 ? 4 : 2)));
  const ticks = ticksTo(Math.max(0, ...periods.map((p) => p.water ?? 0)), height > 240 ? 4 : 3);
  const base = TOP + height;
  const y = (v: number) => base - (v / ticks[ticks.length - 1]) * height;
  const x = (i: number) => left + slot * (i + 0.5);
  const probe = useProbe({ count: periods.length, left, right: width, start: periods.length - 1, page: 10 });
  const read = probe.at === null ? null : periods[probe.at];
  const hectares = (v: number) => inWords(`${Math.round(v).toLocaleString('en-US')} ha`);

  const seenText = (p: WaterPeriod) => say(`${Math.round(p.coverage)}% of the area was seen`, `এলাকার ${Math.round(p.coverage)}% দেখা গেছে`);
  const spoken = (p: WaterPeriod) =>
    `${nameOf(p.period)}: ${p.water === null ? say('no clear picture', 'পরিষ্কার ছবি নেই') : hectares(p.water)}. ${p.always !== null && parts ? `${say('Always water', 'সারা বছর পানি')}: ${hectares(p.always)}. ${say('Part of the year', 'বছরের কিছু সময়')}: ${hectares(p.seasonal ?? 0)}. ` : ''}${seenText(p)}`;

  /** Rounded at the top, square where it stands. */
  const column = (i: number, from: number, to: number, round: boolean, lift = 0) => {
    const [l, r, t, b] = [x(i) - bar / 2, x(i) + bar / 2, y(to), Math.max(y(to), y(from) - lift)];
    const c = round ? Math.min(4, bar / 2, b - t) : 0;
    return `M${l} ${b}V${t + c}Q${l} ${t} ${l + c} ${t}H${r - c}Q${r} ${t} ${r} ${t + c}V${b}Z`;
  };

  // empty columns next to each other are one gap, with the words written once
  const gaps: Array<[from: number, to: number]> = [];
  periods.forEach((p, i) => {
    if (p.seen !== 'not') return;
    const last = gaps[gaps.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else gaps.push([i, i]);
  });

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={periods.length - 1}
      aria-valuenow={probe.at ?? periods.length - 1}
      aria-valuetext={spoken(periods[probe.at ?? periods.length - 1])}
      className="relative touch-pan-y select-none rounded-md outline-offset-8"
      style={{ height: base + STRIP + 34 }}
      {...probe.handlers}
    >
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={base + STRIP + 34} className="block overflow-visible">
          <defs>
            <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <path d="M0 0V7" stroke="rgba(183,200,198,0.3)" strokeWidth="1.2" />
            </pattern>
            <pattern id={`${hatch}thin`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <path d="M0 0V4" stroke="#06181c" strokeWidth="1.8" />
            </pattern>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <path d={`M${left} ${y(t)}H${width}`} stroke={t ? GRID : 'rgba(255,255,255,0.3)'} />
              <text x={left - 9} y={y(t) + 4} textAnchor="end" fontSize="12" fill={AXIS_TEXT}>
                {inWords(t.toLocaleString('en-US'))}
              </text>
            </g>
          ))}
          <text x={0} y={12} fontSize="12" fill={AXIS_TEXT}>
            {say('hectares of water', 'পানি, হেক্টর')}
          </text>
          {read && <rect x={x(probe.at!) - slot / 2} y={TOP - 6} width={slot} height={height + 6 + STRIP} fill="rgba(255,255,255,0.09)" />}
          {gaps.map(([from, to]) => (
            <g key={from}>
              <rect x={x(from) - slot / 2 + 1} y={TOP} width={slot * (to - from + 1) - 2} height={height} fill={`url(#${hatch})`} />
              {gapText && slot * (to - from + 1) > 34 && (
                <text transform={`translate(${(x(from) + x(to)) / 2 + 4} ${base - 12}) rotate(-90)`} fontSize="12" fill={LABEL_TEXT} stroke="#06181c" strokeWidth="4" paintOrder="stroke">
                  {gapText}
                </text>
              )}
            </g>
          ))}
          {periods.map((p, i) => {
            if (p.water === null) return null;
            const split = parts && p.always !== null;
            return (
              <g key={p.period}>
                {split && <path d={column(i, 0, p.always!, false)} fill={ALWAYS} />}
                <path d={column(i, split ? p.always! : 0, p.water, true, split ? 2 : 0)} fill={SEASONAL} />
                {p.seen === 'partly' && <path d={column(i, 0, p.water, true)} fill={`url(#${hatch}thin)`} opacity="0.75" />}
              </g>
            );
          })}
          {/* how much was seen */}
          {periods.map((p, i) => (
            <g key={`seen ${p.period}`}>
              <rect x={x(i) - bar / 2} y={base + 7} width={bar} height={STRIP - 8} fill="rgba(255,255,255,0.1)" />
              <rect x={x(i) - bar / 2} y={base + 7} width={(bar * p.coverage) / 100} height={STRIP - 8} fill="#8fa5a3" />
            </g>
          ))}
          {periods.map((p, i) => {
            const text = tickOf(p.period, i);
            return (
              text && (
                <text key={p.period} x={x(i)} y={base + STRIP + 20} textAnchor={i === periods.length - 1 && slot < 30 ? 'end' : 'middle'} dx={i === periods.length - 1 && slot < 30 ? bar / 2 : 0} fontSize="12" fill={AXIS_TEXT}>
                  {inWords(text)}
                </text>
              )
            );
          })}
          {!read &&
            marks.map((m) => {
              const i = periods.findIndex((p) => p.period === m.period);
              if (i < 0 || periods[i].water === null) return null;
              const edge = x(i) < left + 70 ? 'start' : x(i) > width - 70 ? 'end' : 'middle';
              return (
                <text key={m.period} x={edge === 'middle' ? x(i) : edge === 'start' ? x(i) - bar / 2 : x(i) + bar / 2} y={y(periods[i].water!) - 9} textAnchor={edge} fontSize="13" fontWeight="700" fill="#f4f8f7" stroke="#06181c" strokeWidth="4" paintOrder="stroke">
                  {m.text}
                </text>
              );
            })}
        </svg>
      )}
      {read && (
        <ProbeTip x={x(probe.at!)} width={width} top={TOP - 14} value={read.water === null ? say('No clear picture', 'পরিষ্কার ছবি নেই') : hectares(read.water)}>
          <span className="block font-semibold text-foam">{nameOf(read.period)}</span>
          {parts && read.always !== null && (
            <>
              <span className="block">{say('All year', 'সারা বছর')}: {hectares(read.always)}</span>
              <span className="block">{say('Part of the year', 'বছরের কিছু সময়')}: {hectares(read.seasonal ?? 0)}</span>
            </>
          )}
          {read.share !== null && <span className="block">{say(`${Math.round(read.share)}% of the ground that was seen`, `দেখা জায়গার ${Math.round(read.share)}%`)}</span>}
          <span className="block text-haze">{seenText(read)}</span>
        </ProbeTip>
      )}
    </div>
  );
}
