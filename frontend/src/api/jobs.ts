import { errorText } from '../utils/errors';
import { api, ApiError, type JobStatus } from './client';

export interface WaitOptions {
  /** How often to ask, in milliseconds. */
  every?: number;
  /** Give up after this many milliseconds. */
  giveUpAfter?: number;
  onProgress?: (job: JobStatus) => void;
  /** Stops the waiting (the place was changed, the panel was closed). The job itself goes on, on the server. */
  signal?: AbortSignal;
}

export class JobFailed extends Error {}
export class StoppedWaiting extends Error {}

/** The longest pause between two questions while the server cannot be reached. */
const LONGEST_PAUSE_MS = 30_000;

/** An answer that will be the same next time: the job is unknown, or may not be seen. */
const isFinal = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;

/** Waits until a job on the server has finished. A break in the connection does not end the wait, it only slows the asking. */
export async function waitForJob(jobId: string, { every = 2000, giveUpAfter = 30 * 60_000, onProgress, signal }: WaitOptions = {}): Promise<JobStatus> {
  const end = Date.now() + giveUpAfter;
  let misses = 0;
  for (;;) {
    if (signal?.aborted) throw new StoppedWaiting('stopped');
    let pause = every;
    try {
      const job = await api.getJobStatus(jobId);
      misses = 0;
      if (signal?.aborted) throw new StoppedWaiting('stopped');
      onProgress?.(job);
      if (job.state === 'complete') return job;
      if (job.state === 'failed') throw new JobFailed(job.error || job.message);
    } catch (error) {
      if (error instanceof JobFailed || error instanceof StoppedWaiting || isFinal(error)) throw error;
      misses += 1;
      const asked = error instanceof ApiError && error.waitS ? error.waitS * 1000 : 0;
      pause = Math.max(asked, Math.min(every * 2 ** misses, LONGEST_PAUSE_MS));
    }
    // after the question, so that a phone that slept for an hour still asks once more
    if (Date.now() >= end) throw new JobFailed(errorText('job_slow'));
    await pauseFor(pause, signal);
  }
}

/** Ends early when the waiting is stopped, or when the connection is back. */
const pauseFor = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      globalThis.window?.removeEventListener('online', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
    globalThis.window?.addEventListener('online', done);
  });
