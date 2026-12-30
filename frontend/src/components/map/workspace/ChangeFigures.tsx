import { useId } from 'react';
import { say } from '../../../i18n/localise';
import { localUnits } from './MarkedSpots';
import { kindName, LOSS_AND_GAIN } from './spotLook';
import { areaDigits } from './useShownCheck';

const SIDE = 74;

const area = (metric: any): number | null => (metric?.area_hectares === null || metric?.area_hectares === undefined ? null : Number(metric.area_hectares));

/** The two changes, each with a square of its true size next to the other, filled with the pattern it has on the map. */
export function ChangeFigures({ metrics, withLocalUnits, className = '' }: { metrics?: Record<string, any>; withLocalUnits: boolean; className?: string }) {
  const rows = [
    { kind: 'loss' as const, metric: metrics?.water_to_land_change },
    { kind: 'gain' as const, metric: metrics?.new_water_extent },
  ];
  const largest = Math.max(...rows.map((r) => area(r.metric) ?? 0), 0.0001);
  return (
    <dl className={`grid grid-cols-2 gap-5 ${className}`}>
      {rows.map(({ kind, metric }) => {
        const ha = area(metric);
        const m2 = Number(metric?.area_m2 ?? (ha ?? 0) * 10_000);
        return (
          <div key={kind} className="flex min-w-0 flex-col">
            <PatternSquare kind={kind} side={SIDE * Math.sqrt((ha ?? 0) / largest)} />
            <dd className="tabular order-2 mt-2.5 text-[30px] font-extrabold leading-none tracking-[-0.02em] text-foam">
              {areaDigits(ha)}
              <span className="ml-1 text-[12px] font-semibold tracking-normal text-mist">{say('hectares', 'হেক্টর')}</span>
            </dd>
            <dt className="order-3 mt-1.5 text-xs font-semibold leading-snug text-mist">{kindName(kind)}</dt>
            {withLocalUnits && ha !== null && <dd className="tabular order-4 mt-0.5 text-2xs text-haze">{localUnits(m2)}</dd>}
          </div>
        );
      })}
    </dl>
  );
}

function PatternSquare({ kind, side }: { kind: 'loss' | 'gain'; side: number }) {
  const id = `area${useId().replaceAll(':', '')}`;
  const { colour } = LOSS_AND_GAIN[kind];
  const size = Math.max(side, 5);
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${SIDE} ${SIDE}`} className="order-1 h-[74px] w-[74px]">
      <defs>
        {kind === 'loss' ? (
          <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M1 0V7" stroke={colour} strokeWidth="1.7" />
          </pattern>
        ) : (
          <pattern id={id} width="15" height="9" patternUnits="userSpaceOnUse">
            <path d="M0 5q3.75-4.6 7.5 0t7.5 0" fill="none" stroke={colour} strokeWidth="1.6" />
          </pattern>
        )}
      </defs>
      <g className="transition-transform duration-700 ease-river">
        <rect x="1" y={SIDE - size + 1} width={size - 2} height={size - 2} rx="3" fill={colour} fillOpacity="0.18" />
        <rect x="1" y={SIDE - size + 1} width={size - 2} height={size - 2} rx="3" fill={`url(#${id})`} stroke={colour} strokeWidth="1.8" />
      </g>
    </svg>
  );
}

/** How much of the place both photos show. The rest was compared by radar alone (blue) or not at all (striped, as on the map). */
export function ComparedBar({ percent, radar = false, className = '' }: { percent: number; radar?: boolean; className?: string }) {
  const little = percent < 90;
  return (
    <div className={className}>
      <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full">
        <span className="bg-foam/80" style={{ width: `${percent}%` }} />
        <span className={radar ? 'flex-1 bg-accent/50' : 'flex-1 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.3)_0_2.5px,rgba(255,255,255,0.08)_2.5px_6px)]'} />
      </div>
      <p className={`mt-1.5 text-xs leading-relaxed ${little ? 'text-place-text' : 'text-mist'}`}>
        {little && radar
          ? say(
              `The photos were clear of cloud over ${percent}% of the area. Radar alone compared the rest; it mistakes wet fields and wind on water for change more easily.`,
              `ছবিতে এলাকার ${percent}% মেঘমুক্ত ছিল। বাকিটা শুধু রাডার তুলনা করেছে; ভেজা খেত বা বাতাসে ঢেউকেও রাডার সহজে বদল ভেবে বসে।`,
            )
          : little
          ? say(
              `Only ${percent}% of the area was clear of cloud in both pictures. More may have changed in the rest.`,
              `দুই ছবিতেই এলাকার মাত্র ${percent}% মেঘমুক্ত ছিল। বাকি অংশেও বদল হয়ে থাকতে পারে।`,
            )
          : say(`${percent}% of the area was clear of cloud in both pictures.`, `দুই ছবিতেই এলাকার ${percent}% মেঘমুক্ত ছিল।`)}
      </p>
    </div>
  );
}
