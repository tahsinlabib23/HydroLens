import { useEffect, useMemo, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import type { SpectralHistoryResponse } from '../../types/canalwatch';
import { SpotPicture } from '../map/workspace/SpotPicture';
import { kindName } from '../map/workspace/spotLook';
import { insideOf, spotsOf } from '../map/workspace/spotRows.ts';
import { JobProgress, SourceLine } from '../ui/Data';
import { Nothing, Problem, Waiting, WhenReady } from '../ui/Notes';
import { HistoryCharts } from './HistoryCharts';
import { readingsOf } from './historyData.ts';
import { historyJob } from './jobStore';
import { isBusy, refusalWords, stepWords } from './serverWords';

/** Two years of monthly pictures in three simple questions, for one marked spot or for the whole place. */
export function History() {
  const { activeRegionId, spotHistoryOf } = useWorkspace();
  const whole = useRemote<SpectralHistoryResponse>(activeRegionId, () => api.getSpectralHistory(activeRegionId!));
  const job = historyJob.use();

  // somebody else, or this browser before a reload, may have started it already
  const running = whole.data?.active_job;
  useEffect(() => {
    if (running && activeRegionId) historyJob.join(activeRegionId, running.id, running.progress, running.message);
  }, [running, activeRegionId]);
  const { reload } = whole;
  useEffect(() => {
    if (job?.state !== 'done' || job.opened || job.regionId !== activeRegionId) return;
    historyJob.markOpened();
    reload();
  }, [job, activeRegionId, reload]);

  if (spotHistoryOf !== null) return <OneSpot index={spotHistoryOf} hasWhole={Boolean(whole.data?.history)} />;
  return (
    <WhenReady of={whole} waiting={say('Looking for the saved readings…', 'সংরক্ষিত মান খোঁজা হচ্ছে…')}>
      {(data) => (data.history?.points?.length ? <Drawn history={data.history} head={<WholeHead history={data.history} />} /> : <Build />)}
    </WhenReady>
  );
}

function WholeHead({ history }: { history: NonNullable<SpectralHistoryResponse['history']> }) {
  const { activeRegion } = useWorkspace();
  const months = history.points?.length;
  return (
    <p className="max-w-2xl text-sm leading-relaxed text-mist">
      <strong className="text-foam">{say(`The whole place: ${activeRegion?.label ?? ''}.`, `পুরো এলাকা: ${activeRegion?.label ?? ''}।`)}</strong>{' '}
      {typeof history.months_with_50_percent_coverage === 'number' &&
        !!months &&
        say(`In ${history.months_with_50_percent_coverage} of ${months} months more than half of it was visible. `, `${months} মাসের মধ্যে ${history.months_with_50_percent_coverage} মাসে অর্ধেকের বেশি দেখা গেছে। `)}
      {say('Press "Two-year history" beside a marked spot above to see that spot alone.', 'শুধু একটি জায়গার জন্য ওপরে চিহ্নিত জায়গার পাশে "দুই বছরের ইতিহাস" চাপুন।')}
    </p>
  );
}

function Drawn({ history, head, ofSpot = false }: { history: any; head: ReactNode; ofSpot?: boolean }) {
  const readings = useMemo(() => readingsOf(history.points), [history]);
  const any = readings.some((r) => !r.gap);
  return (
    <>
      {head}
      <div className="mt-7">
        {any ? (
          <HistoryCharts readings={readings} ofSpot={ofSpot} />
        ) : (
          <Nothing title={say('No month could be read.', 'কোনো মাসই পড়া যায়নি।')}>
            {ofSpot
              ? say('The spot is too small, or cloud hid it in every picture.', 'জায়গাটি খুব ছোট, অথবা প্রতিটি ছবিতে মেঘে ঢাকা ছিল।')
              : say('Cloud hid the place in every picture.', 'প্রতিটি ছবিতে এলাকা মেঘে ঢাকা ছিল।')}
          </Nothing>
        )}
      </div>
      <SourceLine
        className="mt-5"
        source={say('Copernicus Sentinel-2, the clearest picture of each month', 'Copernicus Sentinel-2, প্রতি মাসের সবচেয়ে পরিষ্কার ছবি')}
        dates={history.period_start && history.period_end && `${monthOf(history.period_start)} – ${monthOf(history.period_end)}`}
        unit={say('Index values from -1 to 1, no unit', 'সূচকের মান -১ থেকে ১, একক নেই')}
        limits={
          <>
            {say('Each value is the average of one picture a month. A flood between two pictures stays unseen. The values have not been checked against measurements on the ground, and they are not a forecast.', 'প্রতিটি মান মাসে একটি ছবির গড়। দুই ছবির মাঝের বন্যা ধরা পড়ে না। মানগুলো মাঠের মাপের সাথে মেলানো হয়নি, এবং এগুলো পূর্বাভাস নয়।')}
            {history.notice && (
              <details className="mt-2">
                <summary className="w-fit font-semibold hover:text-foam max-[720px]:py-2">{say("The server's own note", 'সার্ভারের নিজের নোট (ইংরেজিতে)')}</summary>
                <p lang="en" className="mt-1">{history.notice}</p>
              </details>
            )}
          </>
        }
      />
    </>
  );
}

function OneSpot({ index, hasWhole }: { index: number; hasWhole: boolean }) {
  const { analysisGeoJson, selectedAnalysisId, spotHistory, spotHistoryLoading, spotHistoryProgress, spotHistoryError, clearSpotHistory, loadSpotHistory, showOnMap } = useWorkspace();
  const spot = useMemo(() => spotsOf(analysisGeoJson, 'all').find((s) => s.index === index), [analysisGeoJson, index]);
  const at = spot && insideOf(spot);
  const again = () => selectedAnalysisId && void loadSpotHistory(selectedAnalysisId, index);
  const wholeFirst = Boolean(spotHistoryError && /24-month AOI/i.test(spotHistoryError));
  const head = (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
      {spot && <SpotPicture spot={spot} size={148} />}
      <div className="min-w-0 max-w-lg">
        <h3 className="text-xl font-bold tracking-[-0.01em] text-foam">
          {spot?.areaM2 ? say(`${kindName(spot.kind)}: a spot of ${hectares(spot.areaM2)} hectares`, `${kindName(spot.kind)}: ${hectares(spot.areaM2)} হেক্টরের একটি জায়গা`) : say('One marked spot', 'একটি চিহ্নিত জায়গা')}
        </h3>
        {at && (
          <p className="tabular mt-1.5 text-sm text-mist">
            {at.lat.toFixed(4)}°N, {at.lng.toFixed(4)}°E
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={clearSpotHistory} className="btn btn-sm btn-quiet max-[720px]:min-h-[40px]">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {say('Back to the whole place', 'পুরো এলাকায় ফিরুন')}
          </button>
          {at && (
            <button type="button" onClick={() => showOnMap(at.lat, at.lng)} className="btn btn-sm btn-quiet max-[720px]:min-h-[40px]">
              {say('Show on the map', 'মানচিত্রে দেখান')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
  if (spotHistory) return <Drawn history={spotHistory} head={head} ofSpot />;
  return (
    <>
      {head}
      <div className="mt-7 max-w-2xl">
        {spotHistoryLoading &&
          (spotHistoryProgress ? <JobProgress percent={spotHistoryProgress.percent} message={stepWords(spotHistoryProgress.message)} /> : <Waiting>{say('Asking the server…', 'সার্ভারকে জানানো হচ্ছে…')}</Waiting>)}
        {spotHistoryLoading && <p className="mt-3 text-sm text-mist">{say('The server reads about 24 pictures. This takes one to two minutes.', 'সার্ভার প্রায় ২৪টি ছবি পড়ছে। এক থেকে দুই মিনিট লাগে।')}</p>}
        {spotHistoryError && !wholeFirst && <Problem message={refusalWords({ text: spotHistoryError })} onRetry={again} />}
        {wholeFirst &&
          (hasWhole ? (
            <Nothing title={say('The readings of the whole place are ready now.', 'পুরো এলাকার মান এখন তৈরি।')}>
              <button type="button" onClick={again} className="btn btn-primary mt-2">
                {say('Read this spot now', 'এখন এই জায়গা পড়ুন')}
              </button>
            </Nothing>
          ) : (
            <Build />
          ))}
      </div>
    </>
  );
}

/** Nothing has been read for this place yet: say what it takes, and offer to do it. */
function Build() {
  const { activeRegionId, spotHistoryOf } = useWorkspace();
  const job = historyJob.use();
  const mine = job && job.regionId === activeRegionId ? job : null;
  if (mine?.state === 'sending') return <Waiting>{say('Asking the server…', 'সার্ভারকে জানানো হচ্ছে…')}</Waiting>;
  if (mine?.state === 'running')
    return (
      <div className="max-w-2xl">
        <JobProgress percent={mine.percent} message={stepWords(mine.message)} />
        <p className="mt-3 text-sm leading-relaxed text-mist">{say('The server reads one picture for every month. You can leave this page; it goes on.', 'সার্ভার প্রতি মাসের একটি করে ছবি পড়ছে। পাতা ছেড়ে যেতে পারেন, কাজ চলবে।')}</p>
      </div>
    );
  return (
    <div>
      <Nothing title={say('The last two years of this place have not been read yet.', 'এই এলাকার গত দুই বছর এখনো পড়া হয়নি।')}>
        <p className="max-w-xl">
          {spotHistoryOf !== null
            ? say('The history of one spot uses the same monthly pictures, so the whole place comes first. ', 'একটি জায়গার ইতিহাস একই মাসিক ছবি থেকে আসে, তাই আগে পুরো এলাকা পড়তে হয়। ')
            : ''}
          {say('The server can do it now. It reads the clearest picture of each of the last 24 months, which takes several minutes and counts as one of the checks per hour.', 'সার্ভার এখনই তা করতে পারে। গত ২৪ মাসের প্রতি মাসের সবচেয়ে পরিষ্কার ছবিটি পড়ে, এতে কয়েক মিনিট লাগে এবং ঘণ্টার একটি পর্যবেক্ষণ হিসেবে গোনা হয়।')}
        </p>
        <button type="button" disabled={!activeRegionId || isBusy(job)} onClick={() => activeRegionId && void historyJob.start(activeRegionId, () => api.startSpectralHistory(activeRegionId))} className="btn btn-primary mt-4">
          {isBusy(job) ? say('Another place is being read', 'অন্য একটি এলাকা পড়া হচ্ছে') : say('Read the last two years', 'গত দুই বছর পড়ুন')}
        </button>
      </Nothing>
      {mine?.state === 'failed' && mine.error && <Problem className="mt-5 max-w-xl" message={refusalWords(mine.error)} />}
    </div>
  );
}

/** "2026-12" as people write it. */
const monthOf = (period: string): string => new Intl.DateTimeFormat(say('en-GB', 'bn-BD'), { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${period}-01T00:00:00Z`));

const hectares = (m2: number): string => {
  const ha = m2 / 10_000;
  return ha >= 10 ? ha.toFixed(1) : ha.toFixed(2);
};
