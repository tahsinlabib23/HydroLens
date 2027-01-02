import { useSyncExternalStore } from 'react';
import { ApiError } from '../../api/client';
import { waitForJob } from '../../api/jobs';

/** One long job on the server that this browser started. It outlives the screen, and a reload of the page. */
export interface ServerJob {
  regionId: string;
  jobId: string | null;
  analysisId: string | null;
  state: 'sending' | 'running' | 'done' | 'failed';
  percent: number;
  message: string;
  error: { text: string; status: number; code: string } | null;
  /** dates and names of the pictures the server chose, when it told */
  chosen: { mode?: string; before?: string; after?: string } | null;
  /** the finished check was put on the screen once */
  opened: boolean;
  /** the person also wants the AI's answer about this check, and has not had it yet */
  wantsAi?: boolean;
}
export interface Sent {
  job_id: string;
  analysis_id?: string;
  chosen?: ServerJob['chosen'];
}

const GIVE_UP_MS = 30 * 60_000;

export function createJobStore(name: string) {
  const KEY = `hydrolens_${name}`;
  let job: ServerJob | null = null;
  const watchers = new Set<() => void>();
  const set = (next: ServerJob | null) => {
    job = next;
    try {
      if (next?.jobId) sessionStorage.setItem(KEY, JSON.stringify(next));
      else sessionStorage.removeItem(KEY);
    } catch {
      /* private mode: the job is then forgotten on reload, but still runs on the server */
    }
    watchers.forEach((tell) => tell());
  };
  const change = (part: Partial<ServerJob>) => job && set({ ...job, ...part });

  async function follow(jobId: string) {
    try {
      const done = await waitForJob(jobId, {
        every: 2000,
        giveUpAfter: GIVE_UP_MS,
        onProgress: (now) => job?.jobId === jobId && now.state !== 'complete' && now.state !== 'failed' && change({ state: 'running', percent: now.progress ?? 0, message: now.message || '' }),
      });
      if (job?.jobId === jobId) change({ state: 'done', percent: 100, analysisId: done.result_json?.analysis_id || done.result_json?.id || job.analysisId });
    } catch (error) {
      if (job?.jobId === jobId) change({ state: 'failed', error: failure(error) });
    }
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null') as ServerJob | null;
    if (saved?.jobId) {
      job = saved;
      if (saved.state === 'running' || saved.state === 'sending') void follow(saved.jobId);
    }
  } catch {
    /* nothing readable was kept */
  }

  return {
    use: () => useSyncExternalStore((tell) => (watchers.add(tell), () => watchers.delete(tell)), () => job),
    /** Sends once: while a job is on its way or running, pressing again does nothing. */
    async start(regionId: string, send: () => Promise<Sent>, wantsAi = false) {
      if (job && (job.state === 'sending' || job.state === 'running')) return;
      const mine: ServerJob = { regionId, jobId: null, analysisId: null, state: 'sending', percent: 0, message: '', error: null, chosen: null, opened: false, wantsAi };
      set(mine);
      try {
        const sent = await send();
        set({ ...mine, state: 'running', jobId: sent.job_id, analysisId: sent.analysis_id ?? null, chosen: sent.chosen ?? null });
        void follow(sent.job_id);
      } catch (error) {
        set({ ...mine, state: 'failed', error: failure(error) });
      }
    },
    /** A job found on the server that is already running for this place. */
    join(regionId: string, jobId: string, percent: number, message: string) {
      if (job && (job.state === 'sending' || job.state === 'running')) return;
      set({ regionId, jobId, analysisId: null, state: 'running', percent, message, error: null, chosen: null, opened: false });
      void follow(jobId);
    },
    markOpened: () => change({ opened: true }),
    markAsked: () => change({ wantsAi: false }),
    forget: () => job?.state !== 'sending' && job?.state !== 'running' && set(null),
  };
}

const failure = (error: unknown): NonNullable<ServerJob['error']> => ({
  text: error instanceof Error ? error.message : String(error),
  status: error instanceof ApiError ? error.status : 0,
  code: error instanceof ApiError ? error.code : '',
});

/** The satellite check that was started here. */
export const checkJob = createJobStore('check_job');
/** The two years of a whole place. */
export const historyJob = createJobStore('history_job');
