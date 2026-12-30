import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { useReducedMotion } from '../../hooks/useMedia';
import { say } from '../../i18n/localise';
import { seasonOf, wrapMonth, type Season } from './scene/season.ts';

const LAST = 11;
/** One year takes about half a minute. */
const MONTHS_PER_SECOND = 0.4;
const STEP_MS = 1800;

const shortMonths = () => [
  say('Jan', 'জানু'), say('Feb', 'ফেব্রু'), say('Mar', 'মার্চ'), say('Apr', 'এপ্রি'), say('May', 'মে'), say('Jun', 'জুন'),
  say('Jul', 'জুলা'), say('Aug', 'আগ'), say('Sep', 'সেপ্টে'), say('Oct', 'অক্টো'), say('Nov', 'নভে'), say('Dec', 'ডিসে'),
];
const longMonths = () => [
  say('January', 'জানুয়ারি'), say('February', 'ফেব্রুয়ারি'), say('March', 'মার্চ'), say('April', 'এপ্রিল'), say('May', 'মে'), say('June', 'জুন'),
  say('July', 'জুলাই'), say('August', 'আগস্ট'), say('September', 'সেপ্টেম্বর'), say('October', 'অক্টোবর'), say('November', 'নভেম্বর'), say('December', 'ডিসেম্বর'),
];
const seasonName = (season: Season) =>
  ({
    winter: say('dry winter', 'শীতকাল'),
    hot: say('hot and dry', 'গরমকাল'),
    monsoon: say('monsoon', 'বর্ষা'),
    after: say('after the rains', 'বর্ষার পরে'),
  })[season];

/** Moves the river scene through the year. `month` runs from 0 (January); it only has fractions while playing or dragging. */
export function SeasonBar({ month, onMonth, playing, onPlaying }: { month: number; onMonth: (month: number) => void; playing: boolean; onPlaying: (playing: boolean) => void }) {
  const reduced = useReducedMotion();
  const latest = useRef(month);
  latest.current = month;

  useEffect(() => {
    if (!playing) return;
    if (reduced) {
      const timer = window.setInterval(() => onMonth(wrapMonth(Math.round(latest.current) + 1)), STEP_MS);
      return () => window.clearInterval(timer);
    }
    let previous = 0;
    let request = requestAnimationFrame(function step(time) {
      if (previous) onMonth(wrapMonth(latest.current + (Math.min(100, time - previous) / 1000) * MONTHS_PER_SECOND));
      previous = time;
      request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [playing, reduced, onMonth]);

  const whole = wrapMonth(Math.round(month));
  const season = seasonName(seasonOf(whole));
  const when = `${shortMonths()[whole]} · ${season}`;
  const shown = Math.min(month, LAST);
  const move = (to: number) => {
    onPlaying(false);
    onMonth(to);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowRight: whole + 1, ArrowUp: whole + 1, ArrowLeft: whole - 1, ArrowDown: whole - 1, PageUp: whole + 3, PageDown: whole - 3, Home: 0, End: LAST };
    if (!(e.key in steps)) return;
    e.preventDefault();
    move(Math.min(LAST, Math.max(0, steps[e.key])));
  };

  return (
    <div className="fade-in absolute bottom-[calc(84px+var(--safe-bottom))] left-1/2 z-[5] w-[min(820px,94vw)] -translate-x-1/2 min-[721px]:bottom-[92px] print:hidden">
      <p className="mx-auto mb-1.5 w-fit rounded-full bg-[rgba(10,16,20,0.6)] px-3 py-0.5 text-center text-2xs font-medium text-white/90">
        {say('An illustration of a river year, not satellite data', 'নদীর এক বছরের আঁকা দৃশ্য, স্যাটেলাইটের তথ্য নয়')}
      </p>
      <div className="flex items-center gap-3.5 rounded-xl [@media(max-height:500px)]:hidden border border-white/[0.13] bg-[rgba(10,16,20,0.66)] px-3 py-2 backdrop-blur-[14px] min-[721px]:px-4">
        <button
          type="button"
          className="relative grid h-8 w-8 flex-none place-items-center rounded-full bg-white text-[#0a2422] transition-transform duration-300 ease-river before:absolute before:-inset-1.5 active:scale-95"
          aria-label={playing ? say('Pause the year', 'বছর থামান') : say('Play the year', 'বছর চালান')}
          onClick={() => {
            if (playing) onMonth(whole);
            onPlaying(!playing);
          }}
        >
          {playing ? <Pause size={13} fill="currentColor" strokeWidth={0} /> : <Play size={13} fill="currentColor" strokeWidth={0} className="translate-x-px" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="mb-0.5 text-[12.5px] font-bold leading-5 text-foam min-[721px]:hidden" aria-hidden="true">
            {when}
          </p>
          <input
            type="range"
            className="slider -my-2.5 block !h-10"
            style={{ '--fill': '0%' } as CSSProperties}
            min={0}
            max={LAST}
            step={0.01}
            value={shown}
            aria-label={say('Month of the river year', 'বছরের কোন মাস')}
            aria-valuetext={`${longMonths()[whole]}, ${season}`}
            onChange={(e) => move(Number(e.target.value))}
            onPointerUp={() => onMonth(Math.round(Number(shown)))}
            onKeyDown={onKeyDown}
          />
          {/* the thumb is 17px wide, so the middle of the first month lies 8.5px from the edge */}
          <div className="relative mx-[8.5px] h-4 text-2xs font-semibold text-mist" aria-hidden="true">
            {shortMonths().map((name, i) => (
              <span
                key={i}
                className={`absolute top-0 -translate-x-1/2 whitespace-nowrap leading-4 transition-colors duration-300 ${i % 2 ? 'max-[720px]:hidden' : ''} ${i === whole ? 'text-white' : ''}`}
                style={{ left: `${(i / LAST) * 100}%` }}
              >
                {name}
              </span>
            ))}
          </div>
        </div>
        <p className="hidden min-w-[136px] whitespace-nowrap text-right text-[13px] font-bold text-foam min-[721px]:block" aria-hidden="true">
          {when}
        </p>
      </div>
    </div>
  );
}
