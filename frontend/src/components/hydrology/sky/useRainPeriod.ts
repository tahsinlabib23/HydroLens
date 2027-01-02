import { useEffect, useRef, useState } from 'react';
import { api } from '../../../api/client';
import { StoppedWaiting, waitForJob } from '../../../api/jobs';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { isPeriod, newestFinalMonth, type ChirpsDay } from './rainDays.ts';

export interface ChirpsSummary {
  status: string;
  source: string;
  source_url: string;
  dataset_url: string;
  license_url: string;
  attribution: string;
  notice: string;
  grid_spacing_km_approx: number;
  available_days: number;
  requested_days: number;
  missing_days: number;
  start_date_utc: string | null;
  end_date_utc: string | null;
  latest_date_utc: string | null;
  center_total_mm: number | null;
  center_mean_mm_day: number | null;
  days: ChirpsDay[];
}
interface Period {
  start: string;
  end: string;
}

/** The daily rain of one place: which days are shown, choosing others, and having the server fetch missing ones. */
export function useRainPeriod(placeId: string) {
  /** null: the newest days the server has, whatever they are */
  const [shown, setShown] = useState<Period | null>(null);
  const [draft, fillDraft] = useState<Period>(() => newestFinalMonth(new Date()));
  /** dates that somebody has typed are not replaced by the newest days when those arrive */
  const typed = useRef(false);
  const setDraft = (next: Period) => {
    typed.current = true;
    fillDraft(next);
  };
  const [job, setJob] = useState<{ percent: number; message: string } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const waiting = useRef<AbortController | null>(null);

  const rain = useRemote<ChirpsSummary>(`${placeId} ${shown ? `${shown.start} ${shown.end}` : 'newest'}`, () => api.getChirpsRainfall(placeId, shown?.start, shown?.end), placeId);

  // the date fields start with the days on screen
  const newest = shown === null ? rain.data : null;
  useEffect(() => {
    if (newest?.start_date_utc && newest.end_date_utc && !typed.current) fillDraft({ start: newest.start_date_utc, end: newest.end_date_utc });
  }, [newest]);
  useEffect(() => () => waiting.current?.abort(), []);

  const valid = isPeriod(draft.start, draft.end);
  const show = () => {
    if (!valid) return;
    setImportError(null);
    if (shown?.start === draft.start && shown.end === draft.end) rain.reload();
    else setShown(draft);
  };

  const importDays = async () => {
    if (!valid || job) return;
    const asked = draft;
    const stop = new AbortController();
    waiting.current = stop;
    setImportError(null);
    setJob({ percent: 0, message: say('Starting…', 'শুরু হচ্ছে…') });
    try {
      const started = await api.startChirpsRainfallImport(placeId, asked.start, asked.end);
      await waitForJob(started.job_id, { signal: stop.signal, onProgress: (now) => setJob({ percent: now.progress, message: now.message }) });
      setShown(asked);
      rain.reload();
    } catch (error) {
      if (error instanceof StoppedWaiting || stop.signal.aborted) return;
      setImportError(error instanceof Error ? error.message : String(error));
    } finally {
      if (!stop.signal.aborted) setJob(null);
    }
  };

  return { rain, draft, setDraft, valid, show, job, importDays, importError };
}
