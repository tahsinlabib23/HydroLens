import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { waitForJob, StoppedWaiting } from '../api/jobs';

/** Two years of satellite readings for one marked spot. The server reads about 24 images, which takes a minute or two. */
export function useSpotHistory(analysisId: string | null) {
  const [history, setHistory] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** which spot was asked for, so a list can mark it */
  const [spot, setSpot] = useState<number | null>(null);
  const waiting = useRef<AbortController | null>(null);

  const clear = useCallback(() => {
    waiting.current?.abort();
    waiting.current = null;
    setHistory(null);
    setLoading(false);
    setProgress(null);
    setError(null);
    setSpot(null);
  }, []);

  // another check or place: its spots are different ones
  useEffect(() => clear, [analysisId, clear]);

  const load = useCallback(
    async (ofAnalysis: string, featureIndex: number) => {
      clear();
      const stop = (waiting.current = new AbortController());
      setSpot(featureIndex);
      setLoading(true);
      try {
        const queued = await api.startFeatureSpectralHistory(ofAnalysis, featureIndex);
        let result = queued.state === 'complete' ? queued.result : null;
        if (!result && queued.job_id) {
          const job = await waitForJob(queued.job_id, {
            every: 1200,
            giveUpAfter: 240_000,
            signal: stop.signal,
            onProgress: (j) => setProgress({ percent: j.progress ?? 0, message: j.message || '' }),
          });
          result = job.result_json;
        }
        if (!stop.signal.aborted) setHistory(result);
      } catch (e) {
        if (!stop.signal.aborted && !(e instanceof StoppedWaiting)) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!stop.signal.aborted) {
          setLoading(false);
          setProgress(null);
        }
      }
    },
    [clear],
  );

  return { spotHistory: history, spotHistoryLoading: loading, spotHistoryProgress: progress, spotHistoryError: error, spotHistoryOf: spot, loadSpotHistory: load, clearSpotHistory: clear };
}
