import { api } from '../api/client';
import { errorText } from './errors';

type Job = Awaited<ReturnType<typeof api.getJobStatus>>;

/** Wait for a satellite check to finish, telling the person how far it is. Most take one to three minutes. */
export async function followJob(jobId: string, onProgress: (text: string) => void): Promise<Job> {
  let misses = 0;
  for (const started = Date.now(); Date.now() - started < 30 * 60_000; ) {
    await new Promise((r) => setTimeout(r, 2000));
    let job: Job;
    try {
      job = await api.getJobStatus(jobId);
      misses = 0;
    } catch (err) {
      if (++misses >= 5) throw err; // a short break in the connection does not stop the check
      continue;
    }
    if (job.state === 'complete') return job;
    if (job.state === 'failed') throw new Error(errorText(job.error || job.message || 'Check failed'));
    onProgress(`${job.progress ?? 0}% · ${job.message || 'Downloading satellite pictures…'}`);
  }
  throw new Error('This check is taking very long. Open this place again later to see if it has finished.');
}

const MODES: Record<string, string> = {
  optical_sar_fusion: 'photo + radar',
  optical_sentinel2: 'photos',
  sar_all_weather: 'radar',
  sar_cloud_fallback: 'radar, because of cloud',
  fusion: 'photo + radar',
  optical: 'photos',
  sar: 'radar',
};
export const modeName = (mode: string) => MODES[mode] || mode.replaceAll('_', ' ');
