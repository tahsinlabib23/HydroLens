import { useCallback, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { AnalysisSummary } from '../types/canalwatch';
import { pictureDate } from '../utils/format';
import { useRemote, type LoadState } from './useRemote';

const failedOr = (state: LoadState): LoadState => (state === 'missing' ? 'error' : state);

/** The saved satellite checks of the open place, and everything about the one that is shown. */
export function useSavedChecks(regionId: string | null) {
  const list = useRemote<AnalysisSummary[]>(regionId, () => api.getAnalyses(regionId!, 100));
  // the check the user (or a finished scan) asked for; it counts only at its own place
  const [asked, setAsked] = useState<{ regionId: string; id: string } | null>(null);

  /** Oldest picture first, as on the timeline. */
  const analyses = useMemo(
    () => [...(list.data || [])].sort((a, b) => pictureDate(a).localeCompare(pictureDate(b))),
    [list.data],
  );
  const wanted = asked && asked.regionId === regionId ? analyses.find((a) => a.id === asked.id) : undefined;
  const shown = wanted || analyses.at(-1) || null;
  const selectedAnalysisId = shown?.id ?? null;

  const detail = useRemote<AnalysisSummary>(selectedAnalysisId, () => api.getAnalysisDetail(selectedAnalysisId!), regionId);
  const shapes = useRemote<GeoJSON.FeatureCollection>(selectedAnalysisId, () => api.getAnalysisGeoJson(selectedAnalysisId!), regionId);
  const nearby = useRemote<any>(selectedAnalysisId, () => api.getAnalysisExposure(selectedAnalysisId!, 150), regionId);

  const currentAnalysis = (detail.data?.id === selectedAnalysisId && detail.data) || shown;

  const selectAnalysis = useCallback((id: string) => setAsked(regionId ? { regionId, id } : null), [regionId]);
  const { reload } = list;
  const { reload: reloadDetail } = detail;
  const { reload: reloadShapes } = shapes;
  const { reload: reloadNearby } = nearby;
  /** "Try again": any of the answers may be the one that failed. */
  const reloadChecks = useCallback(() => {
    reload();
    reloadDetail();
    reloadShapes();
    reloadNearby();
  }, [reload, reloadDetail, reloadShapes, reloadNearby]);
  /** Show a check that was just made: at this place the list is read again; at another place it opens on arrival. */
  const openNewCheck = useCallback(
    (placeId: string, analysisId: string) => {
      setAsked({ regionId: placeId, id: analysisId });
      if (placeId === regionId) reload();
    },
    [regionId, reload],
  );

  return {
    analyses,
    /** the list always exists: 'missing' here means that the server could not read it now, not that there are no checks */
    checksState: failedOr(list.state),
    checksMessage: list.message ?? detail.message,
    reloadChecks,
    selectedAnalysisId,
    selectAnalysis,
    openNewCheck,
    currentAnalysis,
    /** 'ready' once dates and areas of the shown check are there */
    detailState: failedOr(detail.state),
    /** the marked areas of the shown check, and of no other */
    analysisGeoJson: selectedAnalysisId && shapes.of === selectedAnalysisId ? shapes.data : null,
    /** the same for the map: while the next check of this place is on its way, those of the one before stay drawn */
    drawnGeoJson: selectedAnalysisId ? shapes.data : null,
    shapesState: shapes.state,
    analysisExposure: selectedAnalysisId && nearby.of === selectedAnalysisId ? nearby.data : null,
  };
}
