import { useRef } from 'react';
import { useWorkspace } from '../../../state/Workspace';
import { radarFilled } from '../../compare/words';
import type { AnalysisSummary } from '../../../types/canalwatch';

/**
 * The open satellite check with its dates and areas. While the next check of the same place is on its way, the one
 * before stays readable (`waiting`); numbers of another place are never handed out.
 */
export function useShownCheck() {
  const { currentAnalysis, activeRegionId, detailState } = useWorkspace();
  const last = useRef<AnalysisSummary | null>(null);
  if (currentAnalysis?.metrics) last.current = currentAnalysis;
  const old = currentAnalysis && last.current?.region_id === activeRegionId ? last.current : null;
  const waiting = Boolean(currentAnalysis && !currentAnalysis.metrics && detailState !== 'error' && detailState !== 'missing');
  // a check that cannot be read must not be answered with the numbers of the one before
  const check = currentAnalysis?.metrics ? currentAnalysis : waiting ? old : null;
  const compared = check?.data_quality?.area_coverage_percent;
  return {
    check,
    waiting,
    failed: Boolean(currentAnalysis && !currentAnalysis.metrics && !waiting),
    lossHa: hectares(check?.metrics?.water_to_land_change?.area_hectares),
    gainHa: hectares(check?.metrics?.new_water_extent?.area_hectares),
    /** share of the area that was clear of cloud in both pictures, in percent */
    comparedPercent: typeof compared === 'number' ? Math.round(compared) : null,
    /** radar compared the ground that the photos do not show */
    byRadar: radarFilled(check),
  };
}

const hectares = (value: unknown): number | null => (value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : null);

/** 206.7 and 36.6, but 4.35: small areas keep one more digit. */
export const areaDigits = (ha: number | null): string => (ha === null ? '—' : ha.toLocaleString('en-US', { maximumFractionDigits: ha >= 10 ? 1 : 2 }));
