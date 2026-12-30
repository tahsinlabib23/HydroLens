import { localise, say } from '../../../i18n/localise';

const WIDTH = 400;
const HEIGHT = 250;
const FOOT = 226; // the bed of the river: zero
const TOP = 46; // the mark at which there is enough
const STAFF = 62;

/** The confirmed reports as water on a staff gauge, the painted board that stands in Bangladesh's rivers. */
export function StaffGauge({ have, need }: { have: number; need: number }) {
  const perReport = (FOOT - TOP) / need;
  const level = FOOT - Math.min(have, need * 1.12) * perReport;
  const step = need <= 10 ? 1 : 5;
  const marks = Array.from({ length: Math.floor(need / step) + 1 }, (_, i) => i * step);
  const wave = `M0 ${level}q12.5 -5 25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0`;
  return (
    <figure className="self-end">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={say(`${have} of ${need} confirmed reports`, `${need}টির মধ্যে ${have}টি নিশ্চিত রিপোর্ট`)} className="block w-full" fill="none">
        {/* the bank the staff stands at */}
        <path d={`M${WIDTH} 16C340 22 316 60 292 104S238 190 176 ${FOOT}V${HEIGHT}H${WIDTH}Z`} className="fill-shoal" />
        <path d={`M${WIDTH} 16C340 22 316 60 292 104S238 190 176 ${FOOT}`} className="stroke-sand-deep" strokeWidth="1.5" />
        <path d={`M0 ${FOOT}H176V${HEIGHT}H0Z`} className="fill-shoal" />
        <clipPath id="gauge-water">
          <path d={`M0 0H${WIDTH}V16C340 22 316 60 292 104S238 190 176 ${FOOT}H0Z`} />
        </clipPath>
        <g clipPath="url(#gauge-water)">
          <path d={`${wave}V${FOOT}H0Z`} className="fill-accent" fillOpacity="0.34" />
          <path d={wave} className="stroke-accent" strokeWidth="2" />
        </g>
        <path d={`M0 ${FOOT}H176`} className="stroke-sand-deep" strokeWidth="1.5" />

        <rect x={STAFF} y={TOP - 14} width="26" height={FOOT - TOP + 14} rx="2" className="fill-foam" />
        {Array.from({ length: need }, (_, i) => (
          <path key={i} d={`M${i % 2 ? STAFF + 13 : STAFF} ${FOOT - (i + 0.5) * perReport}h13`} className="stroke-abyss" strokeWidth={perReport * 0.86} />
        ))}
        <path d={`M${STAFF} ${level}h26V${FOOT}h-26Z`} className="fill-accent" fillOpacity={level < FOOT ? 0.42 : 0} />
        {marks.map((n) => (
          <text key={n} x={STAFF - 10} y={FOOT - n * perReport + 4} textAnchor="end" className="tabular fill-mist text-[12px] font-semibold">
            {localise(String(n))}
          </text>
        ))}

        <path d={`M${STAFF + 26} ${TOP}H${WIDTH - 78}`} className="stroke-place" strokeWidth="1.5" strokeDasharray="5 4" />
        <text x={STAFF + 40} y={TOP - 9} className="fill-place-text text-[13px] font-semibold">
          {localise(say(`${need}: enough to try`, `${need}টি: চেষ্টা করা যাবে`))}
        </text>
        <text x={STAFF + 40} y={Math.min(level, FOOT) - 12} className="fill-foam text-[17px] font-extrabold">
          {localise(say(`${have} confirmed`, `${have}টি নিশ্চিত`))}
        </text>
      </svg>
    </figure>
  );
}
