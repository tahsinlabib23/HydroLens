import type { AnalysisSummary } from '../../types/canalwatch';
import { isRadar, type SceneRef } from './scenePicture';

export interface ScenePair {
  before: SceneRef;
  after: SceneRef;
}

/** The pictures a check compared: the pair it is named after, and the radar pair when it used both kinds of satellite. */
export function scenesOfCheck(check: AnalysisSummary | null): { photos: ScenePair | null; radar: ScenePair | null } {
  const { before, after } = check ?? {};
  if (!before?.id || !after?.id) return { photos: null, radar: null };
  if (isRadar(before)) return { photos: null, radar: { before, after } };
  const extra = check as any;
  const first = extra.radar_scenes?.reference ?? extra.sar_before;
  const second = extra.radar_scenes?.comparison ?? extra.sar_after;
  return { photos: { before, after }, radar: first?.id && second?.id ? { before: first, after: second } : null };
}
