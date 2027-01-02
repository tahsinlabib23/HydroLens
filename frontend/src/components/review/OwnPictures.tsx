import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Search, X } from 'lucide-react';
import { api, rawReason } from '../../api/client';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import type { Bounds } from '../compare/projection.ts';
import { Choice } from '../ui/Choice';
import { SourceLine } from '../ui/Data';
import { Field } from '../ui/Field';
import { Nothing, Problem, Waiting } from '../ui/Notes';
import { FilmStrip, type Side } from './FilmStrip';
import { checkJob } from './jobStore';
import { CloudLimit, lastMonths, PeriodFields, periodError, type Period } from './PeriodFields';
import { boundsOf, viewOf } from './placeView.ts';
import { Print, PRINT_ASPECT } from './Print';
import { otherPath, RadarPair, type RadarChoice } from './RadarPair';
import { hasPicture, sceneFrame } from './scenePicture';
import { daysApart, LANDSAT, pairProblem, RADAR, samePath, seasonGap, SENTINEL_2, suggestPair, type CatalogScene, type Collection, type PairProblem } from './scenes.ts';
import { isBusy, refusalWords } from './serverWords';

/** The archive hands out at most this many pictures per question, the newest first. */
const MOST = 100;
const NO_RADAR: RadarChoice = { on: false, before: null, after: null };

type Found = { state: 'none' | 'searching' } | { state: 'error'; message: string } | { state: 'ready'; scenes: CatalogScene[]; hidden: number; cut: boolean; collection: Collection };

/** Search the archive, lay two pictures side by side, have them compared. */
export function OwnPictures() {
  const { activeRegion } = useWorkspace();
  const job = checkJob.use();
  const [collection, setCollection] = useState<Collection>(SENTINEL_2);
  const [period, setPeriod] = useState<Period>(() => lastMonths(12));
  const [cloud, setCloud] = useState(40);
  const [found, setFound] = useState<Found>({ state: 'none' });
  const [beforeId, setBeforeId] = useState('');
  const [afterId, setAfterId] = useState('');
  const [side, setSide] = useState<Side>('before');
  const [radar, setRadar] = useState<RadarChoice>(NO_RADAR);
  const [covered, setCovered] = useState<Record<string, number>>({});
  const asked = useRef(0);
  const place = useMemo(() => boundsOf(activeRegion?.geometry_json), [activeRegion]);
  const busy = isBusy(job);

  const search = async () => {
    if (!activeRegion || periodError(period)) return;
    const mine = (asked.current += 1);
    setFound({ state: 'searching' });
    try {
      const answer = await api.searchScenes({ region_id: activeRegion.id, collection, start: period.start, end: period.end, max_cloud: cloud, limit: MOST });
      if (mine !== asked.current) return;
      const all = (answer.scenes || []) as CatalogScene[];
      // the archive applies the cloud limit to Sentinel-2 only
      let scenes = collection === LANDSAT ? all.filter((s) => s.cloud_cover == null || s.cloud_cover < cloud) : all;
      // the server knows which pictures show the whole place at the same river level; it has no proposal for Landsat
      const advised = collection === LANDSAT ? null : await api.getSuggestedPair({ region_id: activeRegion.id, collection, start: period.start, end: period.end, max_cloud: cloud }).catch(() => null);
      if (mine !== asked.current) return;
      const chosen = advised?.before && advised.after ? ([advised.before, advised.after] as CatalogScene[]) : null;
      if (chosen) scenes = [...scenes, ...chosen.filter((s) => !scenes.some((known) => known.id === s.id))];
      const pair = chosen && !pairProblem(chosen[0], chosen[1]) ? { before: chosen[0].id, after: chosen[1].id } : suggestPair(scenes, place);
      setBeforeId(pair?.before ?? '');
      setAfterId(pair?.after ?? '');
      setRadar(NO_RADAR);
      setFound({ state: 'ready', scenes, hidden: all.filter((s) => !scenes.some((kept) => kept.id === s.id)).length, cut: all.length >= MOST, collection });
    } catch (error) {
      if (mine === asked.current) setFound({ state: 'error', message: refusalWords({ text: rawReason(error) }) });
    }
  };

  const scenes = found.state === 'ready' ? found.scenes : [];
  const before = scenes.find((s) => s.id === beforeId);
  const after = scenes.find((s) => s.id === afterId);
  const learn = useCallback((id: string, percent: number) => setCovered((known) => (known[id] === percent ? known : { ...known, [id]: percent })), []);
  // how much of the place the two chosen pictures show, also when their frames are out of view
  useEffect(() => {
    if (!place || !activeRegion) return;
    const stop = new AbortController();
    for (const scene of [before, after])
      if (scene && hasPicture(scene))
        sceneFrame(scene, activeRegion.id, place, stop.signal).then(
          (frame) => !stop.signal.aborted && learn(scene.id, frame.covered),
          () => {}, // the print says it when a picture is missing
        );
    return () => stop.abort();
  }, [before, after, place, activeRegion, learn]);
  const pick = (id: string, asSide?: Side) => {
    setRadar(NO_RADAR); // the radar pair belongs to the two dates before
    if (!asSide && (id === beforeId || id === afterId)) {
      // pressed again: take it off the table
      const was: Side = id === beforeId ? 'before' : 'after';
      (was === 'before' ? setBeforeId : setAfterId)('');
      setSide(was);
      return;
    }
    const to = asSide ?? side;
    if (to === 'before') {
      setBeforeId(id);
      if (id === afterId) setAfterId('');
    } else {
      setAfterId(id);
      if (id === beforeId) setBeforeId('');
    }
    setSide(to === 'before' ? 'after' : 'before');
  };
  const problem = pairProblem(before, after, radar.on ? (radar.before ?? undefined) : undefined, radar.on ? (radar.after ?? undefined) : undefined) ?? (radar.on && !radar.before && !radar.after ? 'radar-one' : null);

  const start = () => {
    if (!activeRegion || !before || !after || problem || busy) return;
    const of = ({ collection: from, id }: CatalogScene) => ({ collection: from, id });
    void checkJob.start(activeRegion.id, async () => {
      const queued = await api.runAnalysisJob({
        region_id: activeRegion.id,
        before: of(before),
        after: of(after),
        ...(radar.on && radar.before && radar.after ? { sar_before: of(radar.before), sar_after: of(radar.after) } : {}),
      });
      return { job_id: queued.job_id, analysis_id: queued.analysis_id, chosen: { before: before.datetime, after: after.datetime } };
    });
  };

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        className="grid gap-x-10 gap-y-6 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)]"
      >
        <Field label={say('Satellite', 'স্যাটেলাইট')} hint={aboutSatellite(collection)}>
          {(ids) => (
            <select {...ids} value={collection} onChange={(e) => {
                asked.current += 1; // an answer about the other satellite no longer fits
                setFound({ state: 'none' });
                setBeforeId('');
                setAfterId('');
                setCollection(e.target.value as Collection);
              }} className="control">
              <option value={SENTINEL_2}>{say('Sentinel-2: photos, every 2 to 5 days', 'Sentinel-2: ছবি, ২ থেকে ৫ দিন পরপর')}</option>
              <option value={LANDSAT}>{say('Landsat: photos, every 8 days', 'Landsat: ছবি, ৮ দিন পরপর')}</option>
              <option value={RADAR}>{say('Sentinel-1: radar, sees through cloud', 'Sentinel-1: রাডার, মেঘ ভেদ করে দেখে')}</option>
            </select>
          )}
        </Field>
        <PeriodFields value={period} onChange={setPeriod} />
        <div className="flex flex-col justify-between gap-5 max-lg:md:col-span-2">
          {collection !== RADAR && <CloudLimit value={cloud} onChange={setCloud} />}
          <button type="submit" disabled={found.state === 'searching' || Boolean(periodError(period)) || !activeRegion} className={`btn self-start max-sm:w-full lg:mt-auto ${found.state === 'ready' ? 'btn-quiet' : 'btn-primary'}`}>
            <Search className="h-4 w-4" aria-hidden="true" />
            {say('Find pictures', 'ছবি খুঁজুন')}
          </button>
        </div>
      </form>

      <div aria-live="polite" className="mt-8">
        {found.state === 'searching' && <Waiting>{say('Looking through the satellite archive…', 'স্যাটেলাইট ছবির ভান্ডার দেখা হচ্ছে…')}</Waiting>}
        {found.state === 'error' && <Problem message={found.message} onRetry={() => void search()} />}
        {found.state === 'ready' && scenes.length === 0 && (
          <Nothing title={say('No pictures in this period.', 'এই সময়ে কোনো ছবি নেই।')}>
            {found.hidden > 0
              ? say(`${found.hidden} pictures have more cloud than you allowed. Raise the limit, or use radar.`, `${found.hidden}টি ছবিতে আপনার সীমার চেয়ে বেশি মেঘ। সীমা বাড়ান, অথবা রাডার নিন।`)
              : say('Choose a longer period, allow more cloud, or use radar, which sees through cloud.', 'আরও লম্বা সময় দিন, বেশি মেঘ মেনে নিন, অথবা রাডার নিন, যা মেঘ ভেদ করে দেখে।')}
          </Nothing>
        )}
      </div>

      {found.state === 'ready' && scenes.length > 0 && place && activeRegion && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <p className="text-sm text-mist">
              <strong className="text-foam">{say(`${scenes.length} ${scenes.length === 1 ? 'picture' : 'pictures'} found.`, `${scenes.length}টি ছবি পাওয়া গেছে।`)}</strong>{' '}
              {found.hidden > 0 && say(`${found.hidden} more were too cloudy. `, `আরও ${found.hidden}টিতে মেঘ বেশি ছিল। `)}
              {found.cut && say('These are the newest ones. Choose an earlier last day to see older ones.', 'এগুলো সবচেয়ে নতুন। পুরোনো ছবি দেখতে শেষ তারিখ আগে নিন।')}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-mist">
              <span>{say('Press a picture to lay it down as', 'ছবিতে চাপলে সেটি হবে')}</span>
              <Choice
                label={say('What the next picture becomes', 'পরের চাপে ছবিটি কী হবে')}
                size="small"
                value={side}
                onChange={setSide}
                options={[
                  { value: 'before', label: say('Earlier', 'আগের') },
                  { value: 'after', label: say('Later', 'পরের') },
                ]}
                className="max-[720px]:[&_button]:min-h-[40px]"
              />
            </div>
          </div>
          <FilmStrip scenes={scenes} regionId={activeRegion.id} place={place} beforeId={beforeId} afterId={afterId} onPick={pick} onCovered={learn} />

          <div className="mt-8 grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_300px]">
            {(['before', 'after'] as const).map((which) => (
              <Slot
                key={which}
                side={which}
                scene={which === 'before' ? before : after}
                regionId={activeRegion.id}
                place={place}
                next={side === which}
                onClear={() => {
                  (which === 'before' ? setBeforeId : setAfterId)('');
                  setSide(which);
                  setRadar(NO_RADAR);
                }}
              />
            ))}
            <div className="flex flex-col items-start gap-4">
              <PairFacts before={before} after={after} problem={problem} covered={covered} />
              {(before || after) && (
                <button
                  type="button"
                  onClick={() => {
                    setBeforeId(afterId);
                    setAfterId(beforeId);
                    setRadar(NO_RADAR);
                  }}
                  className={`btn btn-sm max-[720px]:min-h-[40px] ${problem === 'order' ? 'btn-light' : 'btn-quiet'}`}
                >
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  {say('Swap the two', 'দুটি অদলবদল করুন')}
                </button>
              )}
              <div className="mt-auto w-full border-t border-line pt-4">
                <button type="button" onClick={start} disabled={Boolean(problem) || busy} className="btn btn-primary w-full">
                  {busy ? say('A check is running', 'একটি পর্যবেক্ষণ চলছে') : say('Compare these two', 'এই দুটি তুলনা করুন')}
                </button>
                <p className="mt-2.5 text-xs leading-relaxed text-haze">{say('Takes two to five minutes. The number of checks per hour is limited.', 'দুই থেকে পাঁচ মিনিট লাগে। প্রতি ঘণ্টায় পর্যবেক্ষণের সংখ্যা সীমিত।')}</p>
              </div>
            </div>
          </div>
          {found.collection !== RADAR && before && after && !['order', 'same-day', 'satellite'].includes(problem ?? '') && (
            <RadarPair key={`${beforeId}/${afterId}`} regionId={activeRegion.id} place={place} before={before} after={after} value={radar} onChange={setRadar} />
          )}
          <SourceLine
            className="mt-7"
            source={say('Microsoft Planetary Computer, public archive of Copernicus and USGS pictures', 'Microsoft Planetary Computer, Copernicus ও USGS-এর ছবির উন্মুক্ত ভান্ডার')}
            limits={say('The cloud share counts the whole picture, not only your place. A picture can also end inside your place, because the satellite passes in strips. Look at the frames before you choose.', 'মেঘের হিসাব পুরো ছবির, শুধু আপনার এলাকার নয়। স্যাটেলাইট ফালি ধরে ছবি তোলে, তাই ছবি এলাকার মাঝখানেও শেষ হতে পারে। বাছার আগে ছবিগুলো দেখে নিন।')}
          />
        </>
      )}
    </div>
  );
}

const aboutSatellite = (collection: Collection): string =>
  collection === SENTINEL_2
    ? say('Shows things from 10 metres. The best choice for riverbanks and canals.', '১০ মিটার বা বড় জিনিস দেখায়। নদীতীর ও খালের জন্য সবচেয়ে ভালো।')
    : collection === LANDSAT
      ? say('Shows things from 30 metres. Too coarse for narrow canals.', '৩০ মিটার বা বড় জিনিস দেখায়। সরু খালের জন্য যথেষ্ট নয়।')
      : say('Works in the monsoon and at night. Its pictures take longer to load.', 'বর্ষায় ও রাতেও কাজ করে। ছবি আসতে বেশি সময় লাগে।');

/** One place on the light table: the chosen picture as a print, or an empty spot that says what belongs there. */
function Slot({ side, scene, regionId, place, next, onClear }: { side: Side; scene?: CatalogScene; regionId: string; place: Bounds; next: boolean; onClear: () => void }) {
  const name = side === 'before' ? say('Earlier', 'আগে') : say('Later', 'পরে');
  if (!scene)
    return (
      <div className={`grid min-h-[220px] place-items-center rounded-md border border-dashed p-8 text-center transition-colors duration-300 ${next ? 'border-place/70' : 'border-line'}`}>
        <p className="max-w-[230px] text-sm leading-relaxed text-mist">
          <strong className="mb-1 block text-base text-foam">{name}</strong>
          {side === 'before'
            ? say('Press a picture in the film to lay it here as the earlier one.', 'আগের ছবি হিসেবে এখানে রাখতে ফিল্মের একটি ছবিতে চাপুন।')
            : say('Press a picture in the film to lay it here as the later one.', 'পরের ছবি হিসেবে এখানে রাখতে ফিল্মের একটি ছবিতে চাপুন।')}
        </p>
      </div>
    );
  return (
    <div className="self-start">
      <Print small name={name} scene={scene} regionId={regionId} place={place} view={viewOf(place, PRINT_ASPECT)} instead={hasPicture(scene) ? undefined : say('The archive has no small picture of Landsat. You can still compare it.', 'ভান্ডারে Landsat-এর ছোট ছবি নেই। তবু তুলনা করা যায়।')}>
        <button type="button" onClick={onClear} aria-label={say(`Take the ${name.toLowerCase()} picture away`, `${side === 'before' ? 'আগের' : 'পরের'} ছবি সরান`)} title={say('Take away', 'সরান')} className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full bg-abyss/75 text-foam transition-colors hover:bg-abyss">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </Print>
    </div>
  );
}

const PROBLEMS: Record<PairProblem, () => string> = {
  missing: () => say('Choose two pictures: an earlier and a later one.', 'দুটি ছবি বাছুন: একটি আগের, একটি পরের।'),
  order: () => say('The earlier picture is newer than the later one. Swap them.', 'আগের ছবিটি পরেরটির চেয়ে নতুন। অদলবদল করুন।'),
  'same-day': () => say('Both pictures are from the same day. Choose two different days.', 'দুটি ছবি একই দিনের। আলাদা দুটি দিন বাছুন।'),
  satellite: () => say('Both pictures must come from the same kind of satellite.', 'দুটি ছবি একই ধরনের স্যাটেলাইটের হতে হবে।'),
  'radar-one': () => say('Choose a radar picture for both dates, or leave radar out.', 'দুই তারিখের জন্যই রাডার ছবি বাছুন, অথবা রাডার বাদ দিন।'),
  'radar-order': () => say('The earlier radar picture must come before the later one.', 'আগের রাডার ছবি পরেরটির আগে তোলা হতে হবে।'),
  'radar-close': () => say('The two radar pictures must be at least 24 hours apart.', 'দুটি রাডার ছবির মাঝে অন্তত ২৪ ঘণ্টা থাকতে হবে।'),
  'radar-far': () => say('A radar picture must be within five days of its photo.', 'রাডার ছবি মূল ছবির পাঁচ দিনের মধ্যে তোলা হতে হবে।'),
};
/** Below this share of the place a picture leaves much out. */
const MOSTLY = 95;

function PairFacts({ before, after, problem, covered }: { before?: CatalogScene; after?: CatalogScene; problem: PairProblem | null; covered: Record<string, number> }) {
  const least = Math.min(...[before, after].map((s) => (s ? (covered[s.id] ?? 100) : 100)));
  const days = before && after ? daysApart(before, after) : 0;
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {before && after && !problem && (
        <p>
          <span className="tabular block text-[30px] font-extrabold leading-none tracking-[-0.02em] text-foam">{say(`${days} ${days === 1 ? 'day' : 'days'}`, `${days} দিন`)}</span>
          <span className="mt-1.5 block text-mist">
            {seasonGap(before.datetime, after.datetime) <= 45
              ? say('apart, and from the same season: the river stands about as high in both.', 'ব্যবধান, একই ঋতুর ছবি: দুটিতেই নদীর পানি প্রায় সমান উঁচু।')
              : say('apart, but from different seasons. The river level alone can change the picture.', 'ব্যবধান, কিন্তু আলাদা ঋতুর ছবি। শুধু পানির উচ্চতার কারণেও ছবি বদলাতে পারে।')}
          </span>
        </p>
      )}
      {problem && (
        <p role="status" className={problem === 'missing' ? 'text-mist' : 'text-place-text'}>
          {PROBLEMS[problem]()}
        </p>
      )}
      {before && after && before.collection === RADAR && after.collection === RADAR && !problem && !samePath(before, after) && <p className="text-place-text">{otherPath()}</p>}
      {least < MOSTLY && <p className="text-place-text">{say(`One of them shows only ${least}% of the place. The rest cannot be compared.`, `একটি ছবি এলাকার মাত্র ${least}% দেখায়। বাকিটা তুলনা করা যাবে না।`)}</p>}
      <details className="text-xs text-mist">
        <summary className="w-fit font-semibold hover:text-foam max-[720px]:py-2">{say('Which pictures go together', 'কোন ছবি একসাথে চলে')}</summary>
        <ul className="mt-1.5 list-disc space-y-1 pl-4 leading-relaxed">
          <li>{say('Both from the same kind of satellite.', 'দুটিই একই ধরনের স্যাটেলাইটের।')}</li>
          <li>{say('Two different days in Bangladesh, the earlier one first.', 'বাংলাদেশের আলাদা দুটি দিন, আগেরটি প্রথমে।')}</li>
          <li>{say('Extra radar: within five days of its photo, and the two radar pictures at least 24 hours apart.', 'বাড়তি রাডার: মূল ছবির পাঁচ দিনের মধ্যে, আর দুটি রাডার ছবির মাঝে অন্তত ২৪ ঘণ্টা।')}</li>
        </ul>
      </details>
    </div>
  );
}
