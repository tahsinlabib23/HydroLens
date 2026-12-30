import { api } from '../../api/client';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';

/**
 * The marked areas of the open check. The workspace loads them but does not say when that fails, so while they are
 * missing this asks along (one request answers both) and knows whether to wait or to say that they cannot be had.
 */
export function useMarkedAreas() {
  const { analysisGeoJson, selectedAnalysisId } = useWorkspace();
  const missing = selectedAnalysisId && !analysisGeoJson ? selectedAnalysisId : null;
  const own = useRemote(missing && `marked-areas:${missing}`, () => api.getAnalysisGeoJson(missing!));
  const shapes = analysisGeoJson ?? own.data;
  return { shapes, failed: !shapes && (own.state === 'error' || own.state === 'missing'), retry: own.reload };
}
