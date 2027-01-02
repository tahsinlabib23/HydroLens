import { useMemo } from 'react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { inTen } from '../../../utils/everyday';
import { peopleRange } from '../peopleRange.ts';

/** High-risk banks with the most people near them, as the server ranked them. Pressing one shows it. */
export function VisitFirst({ onShown }: { onShown?: () => void }) {
  const { bankRisk, showOnMap, simple, lang } = useWorkspace();
  const first = useMemo(() => (bankRisk?.features ?? []).filter((f: any) => f.properties?.visit_rank).sort((a: any, b: any) => a.properties.visit_rank - b.properties.visit_rank), [bankRisk]);
  if (!first.length) return null;
  return (
    <div className="mb-2 mt-2">
      <h4 className="text-[13px] font-bold text-foam">{say('Where to go first', 'আগে কোথায় যাবেন')}</h4>
      <p className="mt-0.5 text-xs leading-relaxed text-mist">{say('High-risk banks with the most people near them. Press one to see it.', 'উচ্চ ঝুঁকির যেসব পাড়ের কাছে বেশি মানুষ থাকে। দেখতে চাপ দিন।')}</p>
      <ol className="mt-1.5">
        {first.map((f: any) => {
          const p = f.properties;
          const line: number[][] = f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates.flat();
          const [a, b] = [line[0], line[line.length - 1]];
          return (
            <li key={p.visit_rank} className="border-t border-hair">
              <button
                type="button"
                onClick={() => {
                  onShown?.();
                  showOnMap((a[1] + b[1]) / 2, (a[0] + b[0]) / 2, 15);
                }}
                className="group grid min-h-[48px] w-full grid-cols-[22px_minmax(0,1fr)] items-baseline gap-1 py-2 text-left"
              >
                <span className="tabular text-sm font-bold text-sand">{p.visit_rank}</span>
                <span className="min-w-0 text-xs leading-snug text-mist">
                  <span className="block text-[13px] font-semibold text-foam group-hover:text-accent-text">
                    {say(p.reach, p.reach_bn || p.reach)}
                    {p.kind === 'char' && say(' (edge of a char)', ' (চরের কিনারা)')}
                  </span>
                  {simple
                    ? say(`${inTen(p.p_retreat_gt50m_pct)} such banks break`, `এমন ${inTen(p.p_retreat_gt50m_pct, 'bn')} পাড় ভাঙে`)
                    : say(`${Math.round(p.p_retreat_gt50m_pct)}% chance`, `সম্ভাবনা ${Math.round(p.p_retreat_gt50m_pct)}%`)}
                  , {peopleRange(p.people_low, p.people_high, lang)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="border-t border-hair pt-2 text-2xs leading-relaxed text-haze">
        {say(
          'Buildings: Google Open Buildings, Microsoft and OpenStreetMap contributors, combined by VIDA (ODbL). People: WorldPop 2026 (CC BY 4.0). Estimates; check on site.',
          'ভবন: Google Open Buildings, Microsoft ও OpenStreetMap অবদানকারীরা, একত্র করেছে VIDA (ODbL)। মানুষ: WorldPop ২০২৬ (CC BY 4.0)। আনুমানিক হিসাব; মাঠে যাচাই করুন।',
        )}
      </p>
    </div>
  );
}
