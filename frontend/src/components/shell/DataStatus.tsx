import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';

export function age(seconds: number | null | undefined): string {
  if (seconds == null) return say('not available', 'পাওয়া যায়নি');
  if (seconds < 60) return say('just now', 'এইমাত্র');
  if (seconds < 3600) return say(`${Math.floor(seconds / 60)} min ago`, `${Math.floor(seconds / 60)} মিনিট আগে`);
  if (seconds < 86400) return say(`${Math.floor(seconds / 3600)} h ago`, `${Math.floor(seconds / 3600)} ঘণ্টা আগে`);
  const days = Math.floor(seconds / 86400);
  return say(`${days} ${days === 1 ? 'day' : 'days'} ago`, `${days} দিন আগে`);
}

const TWO_DAYS = 172_800;

/** How old the server's own maps are, and whether its regular updates finished. */
export function DataStatus() {
  const { freshness, apiOnline } = useWorkspace();
  if (!freshness) {
    return (
      <p className="text-sm text-mist">
        {apiOnline === false ? say('The server does not answer.', 'সার্ভার সাড়া দিচ্ছে না।') : say('The server gives no update times.', 'সার্ভার হালনাগাদের সময় জানায়নি।')}
      </p>
    );
  }
  const files: Array<[string, number | null | undefined, boolean]> = [
    [say('Forecast scorecard', 'পূর্বাভাস মূল্যায়ন'), freshness.age_seconds.scorecard, (freshness.age_seconds.scorecard ?? 0) > TWO_DAYS],
    [say('Riverbank map', 'তীরের মানচিত্র'), freshness.age_seconds.banks, false],
    [say('Erosion map', 'ভাঙনের মানচিত্র'), freshness.age_seconds.erosion, false],
  ];
  const states: Record<string, string> = {
    running: say('running now', 'চলছে'),
    interrupted: say('did not finish', 'অসমাপ্ত'),
    failed: say('failed', 'ব্যর্থ'),
    finished: say('finished', 'সম্পন্ন'),
    unknown: say('no record', 'তথ্য নেই'),
  };
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
      {files.map(([name, seconds, old]) => (
        <div key={name} className="contents">
          <dt className="text-mist">{name}</dt>
          <dd className={`text-right font-semibold ${old ? 'text-place-text' : 'text-foam'}`}>{age(seconds)}</dd>
        </div>
      ))}
      {Object.entries(freshness.jobs).map(([job, state]) => (
        <div key={job} className="contents">
          <dt className="text-mist">{job === 'daily' ? say('Daily update', 'দৈনিক হালনাগাদ') : say('Weekly update', 'সাপ্তাহিক হালনাগাদ')}</dt>
          <dd className={`text-right font-semibold ${['failed', 'interrupted'].includes(state) ? 'text-loss-text' : 'text-foam'}`}>{states[state] || state}</dd>
        </div>
      ))}
    </dl>
  );
}
