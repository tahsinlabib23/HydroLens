import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { say } from '../i18n/localise';
import type { MLPredictionResponse } from '../types/canalwatch';

/** The AI land check (PyTorch U-Net on the server) of the shown satellite check. */
export function useAiCheck(analysisId: string | null, onResult: () => void) {
  const [mlResult, setMlResult] = useState<MLPredictionResponse | null>(null);
  const [mlRunning, setMlRunning] = useState(false);
  const [mlError, setMlError] = useState<string | null>(null);
  const shown = useRef(analysisId);
  shown.current = analysisId;
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  // another check: the old result does not belong to it
  useEffect(() => {
    setMlResult(null);
    setMlError(null);
    setMlRunning(false);
  }, [analysisId]);

  const runAiCheck = useCallback(async () => {
    if (!analysisId) return;
    setMlRunning(true);
    setMlError(null);
    try {
      const result = await api.runMlPredict(analysisId);
      if (shown.current !== analysisId) return;
      setMlResult(result);
      onResultRef.current();
    } catch (error) {
      if (shown.current === analysisId) setMlError(error instanceof Error ? error.message : say('The AI check failed.', 'এআই যাচাই করা যায়নি।'));
    } finally {
      if (shown.current === analysisId) setMlRunning(false);
    }
  }, [analysisId]);

  const mlGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (mlResult?.geojson?.features) return mlResult.geojson;
    return mlResult?.features ? { type: 'FeatureCollection', features: mlResult.features } : null;
  }, [mlResult]);

  return { mlResult, mlGeoJson, mlRunning, mlError, runAiCheck };
}
