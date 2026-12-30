import { useEffect, useRef, useState } from 'react';
import { say } from '../../i18n/localise';
import { useReducedMotion } from '../../hooks/useMedia';
import { headingId, LEVELS, sectionId, shortName, type LevelId } from './levels';

/** One tenth of a metre board as painted in Bangladesh: a comb of black bars, first on the left, then on the right. */
const COMB = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='26' height='44'%3E%3Crect width='26' height='44' fill='%23e9f1ee'/%3E%3Cpath fill='%23101917' d='M0 0h4v22H0zM0 0h13v4.4H0zM0 8.8h13v4.4H0zM0 17.6h13V22H0zM22 22h4v22h-4zM13 22h13v4.4H13zM13 30.8h13v4.4H13zM13 39.6h13V44H13z'/%3E%3C/svg%3E\")";

/**
 * How far the reader has come, from 0 (top of the first level) to 5 (end of the last), measured at a line a third of
 * the way down the screen. The levels differ in length, but each has the same length on the gauge.
 */
function readPosition(scroller: HTMLElement): number {
  const line = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.36;
  let position = 0;
  LEVELS.forEach((id, i) => {
    const box = document.getElementById(sectionId(id))?.getBoundingClientRect();
    if (box && box.top <= line) position = i + Math.min(1, (line - box.top) / Math.max(1, box.height));
  });
  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4 && scroller.scrollTop > 0) position = LEVELS.length;
  return position;
}

/** The measuring board that stands in every river of the country, as the way through the page. The water is the reader. */
export function StaffGauge() {
  const root = useRef<HTMLElement>(null);
  const [now, setNow] = useState<LevelId>('sky');
  const still = useReducedMotion();

  useEffect(() => {
    const scroller = root.current?.closest<HTMLElement>('.page-scroll');
    if (!scroller) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const position = readPosition(scroller);
      root.current?.style.setProperty('--read', String(position / LEVELS.length));
      setNow(LEVELS[Math.min(LEVELS.length - 1, Math.floor(position))]);
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    ask();
    scroller.addEventListener('scroll', ask, { passive: true });
    // levels grow when their data arrives
    const observer = new ResizeObserver(ask);
    observer.observe(scroller);
    LEVELS.forEach((id) => {
      const section = document.getElementById(sectionId(id));
      if (section) observer.observe(section);
    });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', ask);
      observer.disconnect();
    };
  }, []);

  const go = (id: LevelId) => {
    const heading = document.getElementById(headingId(id));
    heading?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
    heading?.focus({ preventScroll: true });
  };

  return (
    <nav ref={root} aria-label={say('Levels of this page', 'এই পাতার স্তর')} className="contents">
      {/* The page keeps the room under the header free with its own padding, and sticky distances count from there. */}
      {/* wide screens: the board stands at the left */}
      <div className="pointer-events-none absolute inset-0 z-20 hidden lg:block">
        <div className="mx-auto h-full max-w-[1240px] px-8">
          <div className="pointer-events-auto sticky top-5 flex h-[min(520px,calc(100dvh-var(--bar)-var(--dock)-64px))] w-[116px]">
            <div aria-hidden="true" className="relative w-[26px] shrink-0 overflow-hidden rounded-[4px]" style={{ backgroundImage: COMB, backgroundSize: '26px 44px' }}>
              <div className="absolute inset-x-0 bottom-0 top-0 origin-bottom bg-[rgba(10,74,84,0.88)]" style={{ transform: 'scaleY(calc(1 - var(--read, 0)))' }} />
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute -left-2 top-0 h-full w-[42px]" style={{ transform: 'translateY(calc(var(--read, 0) * 100%))' }}>
              <svg width="42" height="8" viewBox="0 0 42 8" className="-translate-y-1" fill="none" stroke="#53d5dc" strokeWidth="2" strokeLinecap="round">
                <path d="M1 4c4-3 7-3 10 0s7 3 10 0 7-3 10 0 7 3 10 0" />
              </svg>
            </div>
            <ol className="flex flex-1 flex-col">
              {LEVELS.map((id) => (
                <li key={id} className="flex-1">
                  <GaugeButton id={id} now={now} go={go} className="h-full w-full items-start justify-start pl-4 pt-1 text-left text-sm" />
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      {/* phones and tablets: the board lies under the header */}
      <div className="sticky top-[-10px] z-20 border-b border-line bg-abyss lg:hidden">
        <div aria-hidden="true" className="relative h-[9px] overflow-hidden" style={{ backgroundImage: 'repeating-linear-gradient(90deg, #101917 0 3px, #e9f1ee 3px 8px)' }}>
          <div className="absolute inset-0 origin-right border-l-2 border-[#53d5dc] bg-[rgba(10,74,84,0.9)]" style={{ transform: 'translateX(calc(var(--read, 0) * 100%))' }} />
        </div>
        <ol className="mx-auto grid max-w-[760px] grid-cols-5">
          {LEVELS.map((id) => (
            <li key={id}>
              <GaugeButton id={id} now={now} go={go} className="h-11 w-full items-center justify-center px-1 text-[13px]" />
            </li>
          ))}
        </ol>
      </div>
    </nav>
  );
}

function GaugeButton({ id, now, go, className }: { id: LevelId; now: LevelId; go: (id: LevelId) => void; className: string }) {
  const here = id === now;
  return (
    <button type="button" aria-current={here ? 'location' : undefined} onClick={() => go(id)} className={`flex leading-tight transition-colors duration-300 ${here ? 'font-bold text-foam' : 'font-medium text-mist hover:text-foam'} ${className}`}>
      {shortName(id)}
    </button>
  );
}
