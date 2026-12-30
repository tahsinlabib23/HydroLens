import type { AnalysisSummary } from '../../types/canalwatch';

const percent = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null);
const isRadar = (scene?: { collection?: string }) => /^sentinel-1/.test(scene?.collection || '');

/** How much of the place the check could compare, in both languages at once for the printed page. */
export function comparedWords(check: AnalysisSummary): { en: string; bn: string } | null {
  const clear = percent(check.data_quality?.area_coverage_percent);
  const radar = percent(check.data_quality?.radar_valid_overlap_percent);
  if (isRadar(check.before))
    return radar === null ? null : { en: `Radar compared ${radar}% of the area.`, bn: `রাডার এলাকার ${radar}% তুলনা করেছে।` };
  if (clear === null) return null;
  if (clear >= 90) return { en: `${clear}% of the area could be compared.`, bn: `এলাকার ${clear}% তুলনা করা গেছে।` };
  if (check.fusion?.used_sar === true)
    return { en: `The photos were clear of cloud over ${clear}% of the area. Radar alone compared the rest.`, bn: `ছবিতে এলাকার ${clear}% মেঘমুক্ত ছিল। বাকিটা শুধু রাডার তুলনা করেছে।` };
  return { en: `Only ${clear}% of the area could be compared. The rest was under cloud or has no picture.`, bn: `এলাকার মাত্র ${clear}% তুলনা করা গেছে। বাকিটা মেঘে ঢাকা ছিল বা ছবি নেই।` };
}
