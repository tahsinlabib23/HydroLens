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

/** Waits until a job on the server has finished. Short connection problems do not end the wait. */
export async function waitForJob(jobId: string, { every = 2000, giveUpAfter = 30 * 60_000, onProgress, signal }: WaitOptions = {}): Promise<JobStatus> {
  let misses = 0;
  for (let waited = 0; waited <= giveUpAfter; waited += every) {
    if (signal?.aborted) throw new StoppedWaiting('stopped');
    try {
      const job = await api.getJobStatus(jobId);
      misses = 0;
      if (signal?.aborted) throw new StoppedWaiting('stopped');
      onProgress?.(job);
      if (job.state === 'complete') return job;
      if (job.state === 'failed') throw new JobFailed(job.error || job.message);
    } catch (error) {
      if (error instanceof JobFailed || error instanceof StoppedWaiting) throw error;
      misses += 1;
      // a job the server does not know will not appear later
      if (misses > 4 || (error instanceof ApiError && error.status === 404)) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, every));
  }
  throw new JobFailed(errorText('job_slow'));
}
