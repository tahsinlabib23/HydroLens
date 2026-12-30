import { useMemo, useState } from 'react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { bdDateTime, longDate } from '../../../utils/format';
import { useSending } from '../../account/useSending';
import { CountryPicture } from './CountryPicture';
import { COUNT_RUN, lastRun, placeCounts, type PipelineRun } from './pipelineRuns.ts';
import { RunButton, RunError } from './RunButton';

/** Which places have a saved satellite check, and which are still without one: the picture and the list say the same. */
export function PlacesCheck({ runs, onRan }: { runs: PipelineRun[]; onRan: () => void }) {
  const { regions, selectPlace } = useWorkspace();
  const { busy, error, send } = useSending();
  const [fresh, setFresh] = useState<PipelineRun | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const last = lastRun(runs, COUNT_RUN);
  // right after a press the answer is newer than the overview
  const run = fresh && (!last || fresh.created_at > last.created_at) ? fresh : last;
  const places = useMemo(() => (run ? placeCounts(regions, run.summary_json?.saved_analyses_by_pilot ?? {}) : []), [regions, run]);
  const without = places.filter((p) => !p.checks).length;

  const start = () =>
    void send(async () => {
      setFresh((await api.runIngestionCheck()) as PipelineRun);
      onRan();
    });

  return (
    <section aria-labelledby="places-title" className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
      <div className="lg:order-2">
        <h2 id="places-title" className="text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
          {!run
            ? say('Does every place have a satellite check?', 'সব এলাকার কি স্যাটেলাইট পর্যবেক্ষণ আছে?')
            : without
              ? say(`${without} of ${places.length} places have no satellite check`, `${places.length}টি এলাকার ${without}টিতে স্যাটেলাইট পর্যবেক্ষণ নেই`)
              : say('Every place has a satellite check', 'সব এলাকার স্যাটেলাইট পর্যবেক্ষণ আছে')}
        </h2>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-mist">
          {say('This only counts what is saved on the server. It does not fetch new satellite pictures: that happens with a check of one place.', 'এতে শুধু সার্ভারে যা রাখা আছে তা গোনা হয়। নতুন স্যাটেলাইট ছবি আসে না। তার জন্য একটি এলাকার পর্যবেক্ষণ চালাতে হয়।')}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          <RunButton busy={busy} onRun={start}>
            {busy ? say('Counting…', 'গোনা হচ্ছে…') : run ? say('Count again', 'আবার গুনুন') : say('Count now', 'এখন গুনুন')}
          </RunButton>
          <p role="status" className="tabular text-[13px] text-mist">
            {run ? say(`Counted ${longDate(run.created_at)}, ${bdDateTime(run.created_at).slice(11)}`, `গোনা হয়েছে ${longDate(run.created_at)}, ${bdDateTime(run.created_at).slice(11)}`) : say('Not counted yet', 'এখনো গোনা হয়নি')}
          </p>
        </div>
        <RunError message={error} />

        {places.length > 0 && (
          <ul className="mt-7 grid border-t-2 border-sand-deep sm:grid-cols-2 sm:gap-x-8">
            {places.map((p) => (
              <li key={p.id} className="border-b border-hair" onMouseEnter={() => setLit(p.id)} onMouseLeave={() => setLit(null)}>
                <button
                  type="button"
                  disabled={!p.at}
                  onFocus={() => setLit(p.id)}
                  onBlur={() => setLit(null)}
                  onClick={() => selectPlace(p.id, 'review')}
                  className="group flex min-h-[52px] w-full items-center gap-3.5 py-2 text-left -outline-offset-2"
                >
                  <span className={`tabular w-7 shrink-0 text-right text-xl font-extrabold leading-none ${p.checks ? 'text-foam' : 'text-place-text'}`}>{p.checks}</span>
                  <span className="min-w-0 flex-1 text-sm leading-snug">
                    <span className="block break-words font-semibold text-foam underline-offset-4 group-enabled:group-hover:underline">{p.label}</span>
                    <span className={`block text-xs ${p.checks ? 'text-haze' : 'text-place-text'}`}>
                      {p.checks ? (p.checks === 1 ? say('saved check', 'সংরক্ষিত পর্যবেক্ষণ') : say('saved checks', 'সংরক্ষিত পর্যবেক্ষণ')) : say('none yet: start one', 'এখনো নেই: একটি চালান')}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <CountryPicture places={places} lit={lit} />
    </section>
  );
}
