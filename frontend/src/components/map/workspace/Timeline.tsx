import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Pause, Play } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useLow, usePhone } from '../../../hooks/useMedia';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import type { AnalysisSummary } from '../../../types/canalwatch';
import { dateRange, longDate, pictureDate } from '../../../utils/format';
import { axisOf, monsoons, monthName, monthTicks, nearestTo, placeOn } from './timelineAxis.ts';
import { useShownCheck } from './useShownCheck';

const STEP_MS = 1800;
/** Below this share the numbers describe only a part of the place. */
const ENOUGH_COMPARED = 90;

/** The saved satellite checks of the open place, on a real time axis. */
export function Timeline() {
  const { analyses, selectedAnalysisId, checksState, checksMessage, reloadChecks, goTo, apiOnline } = useWorkspace();
  const line = 'flex min-h-[54px] flex-wrap items-center justify-center gap-x-4 gap-y-1 px-5 py-2 text-sm text-mist';
  if (analyses.length && selectedAnalysisId) return <Checks analyses={analyses} selected={selectedAnalysisId} />;
  if (checksState === 'error' && apiOnline !== false)
    return (
      <div role="alert" className={line}>
        <span>{checksMessage}</span>
        <button type="button" className="btn btn-sm btn-quiet" onClick={reloadChecks}>
          {say('Try again', 'আবার চেষ্টা করুন')}
        </button>
      </div>
    );
  if (checksState === 'ready' || checksState === 'missing')
    return (
      <div className={line}>
        <span>{say('No satellite check of this place yet.', 'এই এলাকার এখনো কোনো স্যাটেলাইট পর্যবেক্ষণ নেই।')}</span>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => goTo('review')}>
          {say('Make a check', 'পর্যবেক্ষণ করুন')}
        </button>
      </div>
    );
  if (checksState === 'error') return <p className={line}>{say('The saved checks could not be read.', 'সংরক্ষিত পর্যবেক্ষণ পড়া যায়নি।')}</p>;
  return (
    <p role="status" className={line}>
      {say('Fetching the saved checks…', 'সংরক্ষিত পর্যবেক্ষণ আনা হচ্ছে…')}
    </p>
  );
}

function Checks({ analyses, selected }: { analyses: AnalysisSummary[]; selected: string }) {
  const { lang, selectAnalysis, stage } = useWorkspace();
  const { check, comparedPercent, byRadar, waiting } = useShownCheck();
  const low = useLow();
  const phone = usePhone() && !low;
  const [playing, setPlaying] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (track.current) watcher.observe(track.current);
    return () => watcher.disconnect();
  }, []);
  const many = analyses.length > 1;
  const at = Math.max(0, analyses.findIndex((a) => a.id === selected));

  // the first check's earlier picture is where the axis begins, so moving between checks never shifts it
  const first = analyses[0].id;
  const oldest = useRemote<AnalysisSummary>(first === check?.id ? null : first, () => api.getAnalysisDetail(first));
  const begins = useRef<Record<string, string | undefined>>({});
  for (const known of [check, oldest.data]) if (known?.before?.datetime) begins.current[known.id] = known.before.datetime;
  const starts = analyses.map((a) => begins.current[a.id] ?? null);

  const ends = analyses.map(pictureDate);
  const axis = useMemo(() => axisOf([...starts, ...ends])!, [starts.join(), ends.join()]);
  const dots = ends.map((d) => placeOn(axis, d));
  const from = placeOn(axis, starts[at]);
  const to = dots[at] ?? 100;

  useEffect(() => {
    if (!playing) return;
    if (at >= analyses.length - 1 || stage !== 'map') {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => selectAnalysis(analyses[at + 1].id), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, at, analyses, stage, selectAnalysis]);
  useEffect(() => setPlaying(false), [first]);

  const play = () => {
    if (!playing && at === analyses.length - 1) selectAnalysis(analyses[0].id); // from the start again
    setPlaying((p) => !p);
  };
  const open = (i: number) => {
    setPlaying(false);
    const next = analyses[Math.max(0, Math.min(analyses.length - 1, i))];
    if (next.id !== selected) selectAnalysis(next.id);
  };
  const onKey = (e: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowUp: at + 1, ArrowLeft: at - 1, ArrowDown: at - 1, Home: 0, End: analyses.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    open(to);
  };
  const onPoint = (e: PointerEvent<HTMLDivElement>) => {
    const box = track.current?.getBoundingClientRect();
    if (!many || !box || (e.type === 'pointermove' && !e.buttons)) return;
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    open(nearestTo(dots, ((e.clientX - box.left) / box.width) * 100));
  };

  const shownFrom = check?.id === selected ? check.before?.datetime : starts[at];
  const range = dateRange(shownFrom, ends[at]);
  const spoken = `${range.replace('→', say('to', 'থেকে'))}${many ? `, ${say(`check ${at + 1} of ${analyses.length}`, `${analyses.length}টির মধ্যে ${at + 1} নম্বর পর্যবেক্ষণ`)}` : ''}`;
  const little = comparedPercent !== null && comparedPercent < ENOUGH_COMPARED;
  const ticks = monthTicks(axis, width);
  const when = (
    <div className="max-[720px]:flex max-[720px]:flex-wrap max-[720px]:items-baseline max-[720px]:justify-between max-[720px]:gap-x-3 min-[721px]:max-w-[256px] min-[721px]:text-right">
      <p className="tabular whitespace-nowrap text-[13px] font-bold leading-5 text-foam">{range}</p>
      {little && (
        <p className={`text-2xs font-semibold leading-4 text-place-text transition-opacity ${waiting ? 'opacity-40' : ''}`}>
          {byRadar
            ? say(`Photos clear over ${comparedPercent}%, the rest by radar`, `ছবিতে ${comparedPercent}% পরিষ্কার, বাকিটা রাডারে`)
            : say(`Only ${comparedPercent}% of the area could be compared`, `এলাকার মাত্র ${comparedPercent}% তুলনা করা গেছে`)}
        </p>
      )}
    </div>
  );

  return (
    <div className="flex items-center gap-4 px-4 py-2 min-[721px]:gap-5 min-[721px]:px-[18px] max-[720px]:gap-3 max-[720px]:px-3">
      {many && (
        <button
          type="button"
          onClick={play}
          aria-label={playing ? say('Pause', 'থামান') : say('Show the checks one after another', 'পর্যবেক্ষণগুলো একে একে দেখান')}
          title={playing ? say('Pause', 'থামান') : say('Show the checks one after another', 'পর্যবেক্ষণগুলো একে একে দেখান')}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-accent-ink transition duration-300 ease-river hover:bg-accent-strong max-[720px]:h-10 max-[720px]:w-10"
        >
          {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden="true" /> : <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />}
        </button>
      )}
      <div className="min-w-0 flex-1">
        {phone && when}
        <div
          role={many ? 'slider' : 'img'}
          tabIndex={many ? 0 : undefined}
          aria-label={many ? say('Satellite checks over time', 'সময় ধরে স্যাটেলাইট পর্যবেক্ষণ') : `${say('Satellite check', 'স্যাটেলাইট পর্যবেক্ষণ')}: ${spoken}`}
          aria-valuemin={many ? 1 : undefined}
          aria-valuemax={many ? analyses.length : undefined}
          aria-valuenow={many ? at + 1 : undefined}
          aria-valuetext={many ? spoken : undefined}
          onKeyDown={many ? onKey : undefined}
          onPointerDown={onPoint}
          onPointerMove={onPoint}
          className={`relative h-[46px] touch-none select-none rounded-lg px-2.5 ${many ? 'cursor-pointer' : ''}`}
        >
          <div ref={track} className="relative h-full">
            {monsoons(axis).map((wet) => {
              const left = placeOn(axis, wet.from)!;
              const width = placeOn(axis, wet.to)! - left;
              return (
                <div key={wet.from} className="absolute top-[3px] h-[25px] overflow-hidden rounded-[5px] bg-gain/[0.13]" style={{ left: `${left}%`, width: `${width}%` }}>
                  {width > (phone ? 24 : 14) && (
                    <span className="block truncate px-1.5 text-[10.5px] font-semibold leading-[13px] text-foam/65">{say('Monsoon', 'বর্ষা')}</span>
                  )}
                </div>
              );
            })}
            <div className="absolute inset-x-0 top-[20px] h-1 rounded-full bg-white/25" />
            {from !== null && (
              <div
                className="absolute top-[20px] h-1 rounded-full bg-accent transition-[left,width] duration-500 ease-river"
                style={{ left: `${from}%`, width: `${Math.max(0, to - from)}%` }}
              />
            )}
            {from !== null && (
              <span className="absolute top-[17px] h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 border-accent bg-deep transition-[left] duration-500 ease-river" style={{ left: `${from}%` }} />
            )}
            {dots.map((dot, i) =>
              dot === null || i === at ? null : (
                <span key={analyses[i].id} title={longDate(ends[i])} className="absolute top-[16.5px] h-[11px] w-[11px] -translate-x-1/2 rounded-full border-2 border-deep bg-foam/80" style={{ left: `${dot}%` }} />
              ),
            )}
            <span className="absolute top-[13px] h-[18px] w-[18px] -translate-x-1/2 rounded-full border-[3px] border-accent bg-white shadow-[0_2px_8px_rgba(0,0,0,0.4)] transition-[left] duration-500 ease-river" style={{ left: `${to}%` }} />
            <div aria-hidden="true" className="absolute inset-x-0 top-[31px] text-[11px] font-semibold leading-[15px] text-foam/65">
              {ticks.map(({ at: t, withYear }) => (
                <span key={t} className="absolute whitespace-nowrap" style={{ left: `${placeOn(axis, t)}%` }}>
                  {monthName(t, lang, withYear)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      {!phone && when}
    </div>
  );
}
