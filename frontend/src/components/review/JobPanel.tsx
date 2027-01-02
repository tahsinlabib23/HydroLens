import { useEffect, useRef } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { longDate } from '../../utils/format';
import { JobProgress } from '../ui/Data';
import { Problem, Waiting } from '../ui/Notes';
import { checkJob, type ServerJob } from './jobStore';
import { refusalWords, stepWords } from './serverWords';

/** How the check that was started here is getting on. The numbers and steps are the server's own. */
export function JobPanel({ className = '' }: { className?: string }) {
  const { placeOptions, activeRegionId, selectPlace, openNewCheck, selectedAnalysisId } = useWorkspace();
  const job = checkJob.use();
  const box = useRef<HTMLDivElement>(null);
  // just started: the answer to the press must be in view
  useEffect(() => {
    if (job?.state === 'sending') box.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [job?.state]);
  if (!job) return null;
  const place = placeOptions.find((o) => o.region.id === job.regionId)?.label ?? job.regionId;
  return (
    <div ref={box} className={`border-t border-line pt-6 ${className}`}>
      <h3 className="text-lg font-bold tracking-[-0.01em] text-foam">{titleOf(job, place)}</h3>
      {job.chosen?.before && job.chosen.after && job.state !== 'failed' && (
        <p className="mt-1.5 text-sm text-mist">
          {say(`Pictures: ${longDate(job.chosen.before)} and ${longDate(job.chosen.after)}`, `ছবি: ${longDate(job.chosen.before)} ও ${longDate(job.chosen.after)}`)}
          {job.chosen.mode && `. ${modeWords(job.chosen.mode)}`}
        </p>
      )}
      {job.state === 'sending' && <Waiting className="mt-4">{say('Asking the server. It looks through the satellite archive first.', 'সার্ভারকে জানানো হচ্ছে। এটি আগে ছবির ভান্ডার দেখে নেয়।')}</Waiting>}
      {job.state === 'running' && (
        <div className="mt-4 max-w-2xl">
          <JobProgress percent={job.percent} message={stepWords(job.message)} />
          <p className="mt-3 text-sm leading-relaxed text-mist">
            {say('You can leave this page. The check goes on on the server, and its result waits for you here.', 'এই পাতা ছেড়ে যেতে পারেন। সার্ভারে কাজ চলতে থাকবে, ফল এখানেই পাবেন।')}
          </p>
        </div>
      )}
      {job.state === 'done' && (
        <div role="status" className="mt-2">
          <p className="max-w-2xl text-sm leading-relaxed text-mist">
            {job.regionId === activeRegionId && job.analysisId !== selectedAnalysisId
              ? say('Another check is open at the top of this page. The marks are places to go and check, not proof.', 'এই পাতার শুরুতে এখন অন্য একটি পর্যবেক্ষণ খোলা। চিহ্নগুলো গিয়ে দেখার জায়গা, প্রমাণ নয়।')
              : job.regionId === activeRegionId
              ? say('It is now open at the top of this page. The marks are places to go and check, not proof.', 'এটি এখন এই পাতার শুরুতে খোলা আছে। চিহ্নগুলো গিয়ে দেখার জায়গা, প্রমাণ নয়।')
              : say('It opens when you go to that place. The marks are places to go and check, not proof.', 'ওই এলাকায় গেলে এটি খুলবে। চিহ্নগুলো গিয়ে দেখার জায়গা, প্রমাণ নয়।')}
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (job.analysisId) openNewCheck(job.regionId, job.analysisId);
                selectPlace(job.regionId, 'map');
              }}
            >
              {say('Open it on the map', 'মানচিত্রে খুলুন')}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => checkJob.forget()}>
              {say('Put this away', 'সরিয়ে রাখুন')}
            </button>
          </div>
        </div>
      )}
      {job.state === 'failed' && job.error && <Problem className="mt-4 max-w-2xl" message={refusalWords(job.error)} />}
    </div>
  );
}

const titleOf = (job: ServerJob, place: string): string => {
  if (job.state === 'done') return say(`The new check of ${place} is ready`, `${place}: নতুন পর্যবেক্ষণ তৈরি`);
  if (job.state === 'failed') return say(`The check of ${place} did not work`, `${place}: পর্যবেক্ষণ করা যায়নি`);
  return say(`Checking ${place}`, `${place}: পর্যবেক্ষণ চলছে`);
};

/** The four answers of the server (canalwatchai/sar_fusion.py). */
const modeWords = (mode: string): string =>
  ({
    sar_cloud_fallback: say('Radar only, because cloud hid the ground.', 'শুধু রাডার, কারণ মেঘে মাটি ঢাকা ছিল।'),
    sar_all_weather: say('Radar only.', 'শুধু রাডার।'),
    optical_sar_fusion: say('Photos and radar together.', 'ছবি ও রাডার একসাথে।'),
    optical_sentinel2: say('Photos only.', 'শুধু ছবি।'),
  })[mode] ?? '';
