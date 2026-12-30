import { useEffect, useMemo, useRef, useState } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { longDate, pictureDate } from '../../utils/format';
import { axisOf, monsoons, monthName, monthTicks, placeOn } from '../map/workspace/timelineAxis.ts';
import { useShownCheck } from '../map/workspace/useShownCheck';
import { satelliteName } from './satelliteName';

/** More rows than this are folded away: the newest ones matter most. */
const ROWS = 6;

/** Every saved check of the place on one time axis, one line each: press a line to lay its pictures on the table. */
export function SavedChecks({ className = '' }: { className?: string }) {
  const { analyses, selectedAnalysisId, selectAnalysis, lang } = useWorkspace();
  const { check } = useShownCheck();
  const [all, setAll] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(500);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (track.current) watcher.observe(track.current);
    return () => watcher.disconnect();
  }, []);
  // the short list does not say when the earlier picture was taken; it is learned as checks are opened
  const [starts, setStarts] = useState<Record<string, string>>({});
  const begins = check?.before?.datetime;
  useEffect(() => {
    if (check?.id && begins) setStarts((known) => (known[check.id] ? known : { ...known, [check.id]: begins }));
  }, [check?.id, begins]);

  const newest = useMemo(() => [...analyses].reverse(), [analyses]);
  const dates = [...analyses.map(pictureDate), ...analyses.map((a) => starts[a.id])];
  const axis = useMemo(() => axisOf(dates), [dates.join()]);
  if (!axis) return null;
  const shown = newest.filter((a, i) => all || i < ROWS || a.id === selectedAnalysisId);
  return (
    <div className={className}>
      <h3 className="text-base font-bold text-foam">
        {say(`${analyses.length} saved ${analyses.length === 1 ? 'check' : 'checks'} of this place`, `এই এলাকার ${analyses.length}টি সংরক্ষিত পর্যবেক্ষণ`)}
      </h3>
      <div className="relative mt-3">
        <ol className="border-t border-hair">
          {shown.map((a) => {
            const on = a.id === selectedAnalysisId;
            const to = placeOn(axis, pictureDate(a)) ?? 100;
            const from = starts[a.id] ? placeOn(axis, starts[a.id]) : null;
            const scene = { collection: (a as any).after_collection ?? a.after?.collection, platform: (a.after as any)?.platform };
            return (
              <li key={a.id} className="border-b border-hair">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => selectAnalysis(a.id)}
                  className={`grid min-h-[56px] w-full grid-cols-1 items-center gap-x-6 gap-y-2 py-2.5 text-left transition-colors duration-300 md:grid-cols-[250px_minmax(0,1fr)] ${on ? '' : 'hover:bg-white/[0.04]'}`}
                >
                  <span className="flex items-center gap-3">
                    <span aria-hidden="true" className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-2 ${on ? 'border-foam' : 'border-haze'}`}>
                      {on && <span className="h-2 w-2 rounded-full bg-foam" />}
                    </span>
                    <span className="min-w-0">
                      <span className={`tabular block text-sm font-bold ${on ? 'text-foam' : 'text-mist'}`}>{longDate(pictureDate(a))}</span>
                      <span className="block text-2xs text-haze">
                        {satelliteName(scene)}, {say(`made ${longDate(a.created_at)}`, `তৈরি ${longDate(a.created_at)}`)}
                      </span>
                    </span>
                  </span>
                  <span aria-hidden="true" className="relative block h-5">
                    {monsoons(axis).map((m) => (
                      <span key={m.from} className="absolute -inset-y-[18px] bg-accent-soft max-md:inset-y-0" style={{ left: `${placeOn(axis, m.from)}%`, width: `${placeOn(axis, m.to)! - placeOn(axis, m.from)!}%` }} />
                    ))}
                    <span className="absolute inset-x-0 top-1/2 h-px bg-white/15" />
                    {from !== null && <span className={`absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full ${on ? 'bg-foam' : 'bg-haze'}`} style={{ left: `${from}%`, width: `${to - from}%` }} />}
                    {from !== null && <span className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-abyss ${on ? 'border-foam' : 'border-haze'}`} style={{ left: `${from}%` }} />}
                    <span className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ${on ? 'bg-foam' : 'bg-haze'}`} style={{ left: `${to}%` }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-1.5 md:pl-[274px]">
          <div ref={track} aria-hidden="true" className="relative h-5 text-2xs text-haze">
            {monthTicks(axis, width).map((t) => (
              <span key={t.at} className="absolute whitespace-nowrap" style={{ left: `${placeOn(axis, t.at)}%` }}>
                {monthName(t.at, lang, t.withYear)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-xs text-haze">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-5 rounded-sm bg-accent-soft" />
          {say('Monsoon, June to October', 'বর্ষা, জুন থেকে অক্টোবর')}
        </span>
        {newest.length > shown.length && (
          <button type="button" onClick={() => setAll(true)} className="btn-text font-semibold">
            {say(`Show all ${newest.length}`, `সব ${newest.length}টি দেখান`)}
          </button>
        )}
      </div>
    </div>
  );
}
