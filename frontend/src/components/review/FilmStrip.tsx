import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { longDate } from '../../utils/format';
import type { Bounds } from '../compare/projection.ts';
import { axisOf, monsoons, monthName, monthTicks, placeOn } from '../map/workspace/timelineAxis.ts';
import { FilmFrame } from './FilmFrame';
import { filmMonths, isWetMonth, oldestFirst, timeOf, type CatalogScene } from './scenes.ts';

export type Side = 'before' | 'after';

interface FilmStripProps {
  scenes: CatalogScene[];
  regionId: string;
  place: Bounds | null;
  beforeId: string;
  afterId: string;
  onPick: (id: string, side?: Side) => void;
  onCovered: (id: string, percent: number) => void;
}

/** All pictures of the period in the order they were taken, as a strip of film, under a true time axis. */
export function FilmStrip({ scenes, regionId, place, beforeId, afterId, onPick, onCovered }: FilmStripProps) {
  const { lang } = useWorkspace();
  const months = useMemo(() => filmMonths(scenes), [scenes]);
  const ordered = useMemo(() => oldestFirst(scenes), [scenes]);
  const film = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  // the part of the film that is in view, as moments in time
  const [inView, setInView] = useState<[number, number] | null>(null);
  // one stop for the Tab key; the arrow keys move along the film
  const [at, setAt] = useState<string>(afterId || ordered[ordered.length - 1]?.id);

  const look = () => {
    const box = film.current?.getBoundingClientRect();
    if (!box) return;
    const seen = [...film.current!.querySelectorAll<HTMLElement>('[data-time]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.right > box.left + r.width / 2 && r.left < box.right - r.width / 2;
    });
    if (seen.length) setInView([Number(seen[0].dataset.time), Number(seen[seen.length - 1].dataset.time)]);
  };
  const frameOf = (id: string) => film.current?.querySelector<HTMLElement>(`[data-scene="${CSS.escape(id)}"]`);
  const bring = (id: string, smooth: boolean) => {
    const frame = frameOf(id);
    if (!frame || !film.current) return;
    const left = frame.offsetLeft - film.current.clientWidth / 2 + frame.offsetWidth / 2;
    film.current.scrollTo({ left, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => {
      setWidth(entry.contentRect.width);
      look();
    });
    if (track.current) watcher.observe(track.current);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    const start = afterId || ordered[ordered.length - 1]?.id;
    setAt(start);
    bring(start, false);
    look();
    // only when a new search brought other pictures
  }, [scenes]);

  const axis = useMemo(() => axisOf(scenes.map((s) => s.datetime)), [scenes]);
  if (!axis) return null;
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; // a shortcut of the browser
    const i = ordered.findIndex((s) => s.id === at);
    const key = e.key.toLowerCase();
    if (e.code === 'KeyE' || e.code === 'KeyL') {
      e.preventDefault();
      onPick(at, e.code === 'KeyE' ? 'before' : 'after'); // the place of the key, so that a Bangla keyboard works too
      return;
    }
    const to = { arrowright: i + 1, arrowleft: i - 1, home: 0, end: ordered.length - 1 }[key];
    const next = to === undefined ? null : ordered[Math.max(0, Math.min(ordered.length - 1, to))];
    if (!next) return;
    e.preventDefault();
    setAt(next.id);
    bring(next.id, true);
    frameOf(next.id)?.focus({ preventScroll: true });
  };
  const jump = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    const time = axis.start + ((clientX - box.left) / box.width) * (axis.end - axis.start);
    bring(ordered.reduce((best, s) => (Math.abs(timeOf(s) - time) < Math.abs(timeOf(best) - time) ? s : best)).id, true);
  };
  const seenFrom = inView && placeOn(axis, inView[0]);
  const seenTo = inView && placeOn(axis, inView[1]);

  return (
    <div>
      {/* the whole period; pressing it winds the film to that date. The film itself does the same for the keyboard. */}
      <div ref={track} aria-hidden="true" onClick={(e) => jump(e.clientX)} className="relative h-14 cursor-pointer select-none">
        {monsoons(axis).map((m) => (
          <span key={m.from} className="absolute top-0 h-8 rounded-sm bg-accent-soft" style={{ left: `${placeOn(axis, m.from)}%`, width: `${placeOn(axis, m.to)! - placeOn(axis, m.from)!}%` }}>
            <span className="absolute inset-x-0 top-0.5 overflow-hidden text-center text-2xs font-semibold text-accent-text">{say('monsoon', 'বর্ষা')}</span>
          </span>
        ))}
        <span className="absolute inset-x-0 top-8 h-px bg-white/25" />
        {seenFrom != null && seenTo != null && (
          <span className="absolute top-[14px] h-[22px] rounded-md border border-foam/60 bg-white/10 transition-[left,width] duration-150" style={{ left: `calc(${seenFrom}% - 6px)`, width: `calc(${seenTo - seenFrom}% + 12px)` }} />
        )}
        {ordered.map((s) => {
          const on = s.id === beforeId || s.id === afterId;
          return <span key={s.id} className={`absolute -translate-x-1/2 rounded-full ${on ? 'top-[14px] z-10 h-[22px] w-[5px] bg-place' : 'top-[19px] h-[13px] w-[2px] bg-foam/70'}`} style={{ left: `${placeOn(axis, s.datetime)}%` }} />;
        })}
        {monthTicks(axis, width).map((t) => (
          <span key={t.at} className="absolute top-9 whitespace-nowrap text-2xs text-haze" style={{ left: `${placeOn(axis, t.at)}%` }}>
            {monthName(t.at, lang, t.withYear)}
          </span>
        ))}
      </div>

      <div
        ref={film}
        onScroll={look}
        onKeyDown={onKey}
        role="group"
        aria-label={say('Film strip of the pictures found. Arrow keys move, E sets the earlier picture, L the later one.', 'পাওয়া ছবির ফিল্ম। তীর-বোতামে সরুন, E দিয়ে আগের ছবি, L দিয়ে পরের ছবি ঠিক করুন।')}
        className="relative -mx-5 overflow-x-auto overscroll-x-contain bg-tide px-5 sm:mx-0 sm:rounded-lg sm:px-0"
      >
        <div className="flex w-max min-w-full">
          {months.map(({ key, scenes: found }) => (
            <section key={key} aria-label={monthName(new Date(`${key}-15T00:00:00Z`).getTime(), lang, true)} className={`flex shrink-0 flex-col border-r border-abyss ${isWetMonth(key) ? 'bg-accent-soft' : ''}`}>
              <Holes />
              <div className="flex flex-1">
                {found.length ? (
                  found.map((scene) => (
                    <FilmFrame
                      key={scene.id}
                      scene={scene}
                      regionId={regionId}
                      place={place}
                      chosen={scene.id === beforeId ? 'before' : scene.id === afterId ? 'after' : null}
                      focusable={scene.id === at}
                      onFocus={() => setAt(scene.id)}
                      onPress={() => onPick(scene.id)}
                      onCovered={onCovered}
                    />
                  ))
                ) : (
                  <p className="grid w-28 place-items-center px-3 text-center text-2xs leading-snug text-haze">{say('no picture under your cloud limit', 'আপনার মেঘের সীমার মধ্যে ছবি নেই')}</p>
                )}
              </div>
              <Holes />
              <p className="sticky left-0 w-fit whitespace-nowrap px-2.5 pb-2 pt-1 text-2xs font-semibold text-mist">
                {monthName(new Date(`${key}-15T00:00:00Z`).getTime(), lang, true)}
                {isWetMonth(key) && <span className="font-normal text-accent-text"> {say('monsoon', 'বর্ষা')}</span>}
              </p>
            </section>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-haze max-md:hidden">
        {say('Keyboard: arrow keys move along the film, E lays a picture down as the earlier one, L as the later one.', 'কিবোর্ড: তীর-বোতামে সরুন, E চাপলে আগের ছবি, L চাপলে পরের ছবি।')}{' '}
        {say(`Newest picture: ${longDate(ordered[ordered.length - 1].datetime)}.`, `সবচেয়ে নতুন ছবি: ${longDate(ordered[ordered.length - 1].datetime)}।`)}
      </p>
    </div>
  );
}

const Holes = () => <span aria-hidden="true" className="block h-3 bg-[radial-gradient(circle_at_center,#04100f_2.6px,transparent_3px)] bg-[length:14px_12px]" />;
