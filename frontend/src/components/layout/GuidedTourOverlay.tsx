import { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { usePhone } from '../../hooks/useMedia';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { dateRange } from '../../utils/format';
import { tourSteps } from './tourSteps';

/** Where the card stands on wide screens. On phones it is always just above the dock. */
const STANDS = {
  left: 'min-[721px]:bottom-auto min-[721px]:left-5 min-[721px]:top-[calc(var(--bar)+126px)]',
  right: 'min-[721px]:right-5 min-[1280px]:bottom-6',
  beside: 'min-[721px]:right-5 min-[721px]:max-[1279px]:bottom-auto min-[721px]:max-[1279px]:top-[calc(var(--bar)+152px)] min-[1280px]:bottom-6',
};

/** A walk through the app: each step opens its screen, and a small card says what is to be seen there. */
export function GuidedTourOverlay() {
  const work = useWorkspace();
  const { tourStep, setTourStep, regions, placesState, dialog } = work;
  const phone = usePhone();
  const placesKnown = placesState !== 'loading' && placesState !== 'idle';
  const steps = tourSteps((id) => regions.some((r) => r.id === id));
  const at = Math.min(tourStep ?? 0, steps.length - 1);
  const step = steps[at];

  /** On a phone the card stands over the time line, so it gives the dates itself. */
  const datesOf = (covered: boolean): string => {
    const open = work.currentAnalysis;
    const dates = open?.region_id === step.place && open?.before?.datetime ? dateRange(open.before.datetime, open.after?.datetime) : '';
    if (!covered) return say('The dates of the two pictures stand on the time line below.', 'দুই ছবির তারিখ নিচের সময়রেখায়।');
    return dates && say(`The two pictures: ${dates}.`, `ছবি দুটি: ${dates}।`);
  };

  const latest = useRef(work);
  latest.current = work;
  useEffect(() => {
    if (!placesKnown) return;
    const { selectPlace, setMapViewMode, viewPlace, goTo } = latest.current;
    if (step.place) selectPlace(step.place, step.stage);
    else {
      if (step.stage === 'map') {
        viewPlace(null);
        setMapViewMode('bangladesh');
      }
      goTo(step.stage);
    }
    // the screen changes once for every step, also when the language changes in the middle
  }, [at, placesKnown]);

  // Not modal: the screen stays usable. Escape belongs to a window that is open above the tour.
  const card = useDialogFocus<HTMLDivElement>(true, () => !dialog && setTourStep(null), false);
  const last = at === steps.length - 1;
  return (
    <div
      ref={card}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-title"
      className={`sheet-in fixed inset-x-3 bottom-[calc(var(--dock)+2px)] z-[65] rounded-[18px] border border-line bg-deep px-4 pb-3 pt-3 shadow-dock focus:outline-none min-[721px]:inset-x-auto min-[721px]:w-[300px] min-[721px]:px-5 min-[721px]:pb-4 min-[721px]:pt-4 print:hidden ${STANDS[step.stands]}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-mist">{say(`Tour, step ${at + 1} of ${steps.length}`, `ঘুরে দেখা, ${steps.length} ধাপের ${at + 1} নম্বর`)}</p>
        <button type="button" onClick={() => setTourStep(null)} className="btn-icon -my-1 -mr-2 !h-10 !w-10" aria-label={say('End the tour', 'ঘুরে দেখা শেষ করুন')} title={say('End the tour', 'ঘুরে দেখা শেষ করুন')}>
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
      <div aria-live="polite">
        <h2 id="tour-title" className="mt-0.5 text-[17px] font-extrabold leading-snug tracking-[-0.01em] text-foam">
          {step.title}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-mist">{step.body}{step.dates && ` ${datesOf(phone)}`}</p>
      </div>
      <Stops at={at} names={steps.map((s) => s.title)} onGo={setTourStep} />
      <div className="mt-1 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-disabled={at === 0}
          onClick={() => at > 0 && setTourStep(at - 1)}
          className={`btn btn-quiet !min-h-[42px] !px-4 ${at === 0 ? 'opacity-40' : ''}`}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {say('Back', 'আগেরটি')}
        </button>
        <button type="button" data-autofocus onClick={() => setTourStep(last ? null : at + 1)} className="btn btn-primary !min-h-[42px]">
          {last ? say('Finish', 'শেষ করুন') : say('Next', 'পরেরটি')}
          {!last && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

const WIDTH = 270;
const SWING = 5;
const water = (x: number, shift = 0) => 20 + SWING * Math.sin((x / WIDTH) * Math.PI * 3 + 0.5) + shift;

/** The steps as stops along a small river that widens on its way to the sea. Water already travelled is bright. */
function Stops({ at, names, onGo }: { at: number; names: string[]; onGo: (step: number) => void }) {
  const piece = (from: number, to: number) => {
    const xs = Array.from({ length: 41 }, (_, i) => from + ((to - from) * i) / 40);
    const half = (x: number) => 1 + (3 * x) / WIDTH;
    const top = xs.map((x) => `${x.toFixed(1)} ${water(x, -half(x)).toFixed(1)}`);
    const bottom = xs.map((x) => `${x.toFixed(1)} ${water(x, half(x)).toFixed(1)}`).reverse();
    return `M${top.join('L')}L${bottom.join('L')}Z`;
  };
  const middle = (i: number) => ((i + 0.5) / names.length) * WIDTH;
  return (
    <div className="relative mt-1.5 h-10">
      <svg aria-hidden="true" viewBox={`0 0 ${WIDTH} 40`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <path d={piece(0, WIDTH)} className="fill-white/15" />
        <path d={piece(0, middle(at))} className="fill-accent" />
      </svg>
      <div className="absolute inset-0 flex">
        {names.map((name, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onGo(i)}
            aria-current={i === at ? 'step' : undefined}
            aria-label={say(`Step ${i + 1}: ${name}`, `ধাপ ${i + 1}: ${name}`)}
            title={name}
            className="group relative h-10 flex-1 rounded-lg"
          >
            <span
              aria-hidden="true"
              className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-all duration-300 ease-river ${
                i === at ? 'h-4 w-4 border-foam bg-place' : `h-3 w-3 border-[#06181b] ${i < at ? 'bg-accent-text' : 'bg-haze group-hover:bg-foam'}`
              }`}
              style={{ top: water(middle(i)) }}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
