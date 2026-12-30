import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ChevronUp, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { localise, say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { AreaFacts, namesOf } from './AreaFacts';
import { LegendMark } from './LegendMark';
import { kindName, LOSS_AND_GAIN } from './spotLook';
import { areaDigits, useShownCheck } from './useShownCheck';

/** The two areas in one line, for the closed file. */
function ShortFigures() {
  const { check, waiting, lossHa, gainHa } = useShownCheck();
  if (!check) return null;
  return (
    <span className={`flex items-center gap-3 text-xs font-semibold text-mist transition-opacity ${waiting ? 'opacity-50' : ''}`}>
      {(['loss', 'gain'] as const).map((kind) => (
        <span key={kind} title={kindName(kind)} className="tabular flex items-center gap-1.5 whitespace-nowrap">
          <LegendMark {...LOSS_AND_GAIN[kind]} />
          <span className="sr-only">{kindName(kind)}: </span>
          {say(`${areaDigits(kind === 'loss' ? lossHa : gainHa)} ha`, `${areaDigits(kind === 'loss' ? lossHa : gainHa)} হেক্টর`)}
        </span>
      ))}
    </span>
  );
}

function PlaceName({ small = false }: { small?: boolean }) {
  const { activeRegion } = useWorkspace();
  if (!activeRegion) return null;
  const [name, water] = namesOf(activeRegion);
  const where = [
    say(activeRegion.upazila, activeRegion.upazila_bn || activeRegion.upazila),
    say(activeRegion.district, activeRegion.district_bn || String(localise(activeRegion.district))),
  ].filter((part, i, all) => part && !/Nationwide/i.test(part) && all.indexOf(part) === i);
  return (
    <>
      <h2 className={`font-extrabold leading-tight tracking-[-0.01em] text-foam ${small ? 'truncate text-[15px]' : 'text-[22px]'}`}>{name}</h2>
      {!small && <p className="mt-1 text-[13px] leading-snug text-mist">{[water, where.join(', ')].filter(Boolean).join(' · ')}</p>}
    </>
  );
}

/** Wide screens: a sheet at the left edge that folds away to a tab with the two numbers. */
export function AreaPanel({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const { activeRegion, showOnMap } = useWorkspace();
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [activeRegion?.id]);
  if (!open)
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => onOpen(true)}
        className="glass swap-in flex max-w-full items-center gap-3 rounded-[16px] py-2.5 pl-4 pr-3.5 text-left transition duration-300 ease-river hover:border-white/30"
      >
        <span className="min-w-0">
          <PlaceName small />
          <span className="mt-1 block">
            <ShortFigures />
          </span>
        </span>
        <PanelLeftOpen className="h-[18px] w-[18px] shrink-0 text-mist" aria-hidden="true" />
        <span className="sr-only">{say('Open the place file', 'এলাকার তথ্য খুলুন')}</span>
      </button>
    );
  return (
    <aside aria-label={say('About this place', 'এই এলাকা সম্পর্কে')} className="glass sheet-in flex max-h-full flex-col overflow-hidden rounded-[20px] !bg-[rgba(6,20,23,0.82)]">
      <header className="flex items-start justify-between gap-2 border-b border-hair pb-3 pl-5 pr-2.5 pt-4">
        <div className="min-w-0">
          <PlaceName />
        </div>
        <button type="button" aria-expanded onClick={() => onOpen(false)} aria-label={say('Fold the place file away', 'এলাকার তথ্য গুটিয়ে রাখুন')} title={say('Fold away', 'গুটিয়ে রাখুন')} className="btn-icon -mt-1.5 !h-10 !w-10">
          <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </header>
      <div ref={scroll} tabIndex={0} role="region" aria-label={say('Facts about this place', 'এই এলাকার তথ্য')} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-3.5 -outline-offset-2">
        <AreaFacts onShowSpot={showOnMap} />
      </div>
    </aside>
  );
}

/** Phones: one line above the timeline; a press or an upward swipe opens the sheet over the lower part of the map. */
export function AreaPeek({ open, onOpen, children }: { open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  const { showOnMap, activeRegion } = useWorkspace();
  const from = useRef<number | null>(null);
  const [pull, setPull] = useState(0);
  const sheet = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const swiped = useRef(false);

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [activeRegion?.id, open]);
  useEffect(() => {
    if (!open) return;
    sheet.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  const close = () => {
    onOpen(false);
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
  };

  const drag = {
    onPointerDown: (e: PointerEvent) => {
      from.current = e.clientY;
      swiped.current = false;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent) => {
      if (from.current !== null) setPull(e.clientY - from.current);
    },
    onPointerUp: () => {
      if (Math.abs(pull) > 36) {
        swiped.current = true;
        onOpen(pull < 0);
      }
      from.current = null;
      setPull(0);
    },
    onPointerCancel: () => {
      from.current = null;
      setPull(0);
    },
  };
  // the click that ends a swipe is not a press
  const press = (act: () => void) => () => (swiped.current ? void (swiped.current = false) : act());

  if (open)
    return (
      <div
        ref={sheet}
        role="region"
        aria-label={say('About this place', 'এই এলাকা সম্পর্কে')}
        className="glass sheet-in flex h-[min(620px,calc(100dvh-var(--dock)-128px))] flex-col overflow-hidden rounded-[24px] !bg-[rgba(6,20,23,0.95)] shadow-dock"
        style={{ transform: pull > 0 ? `translateY(${pull}px)` : undefined }}
      >
        <button type="button" aria-expanded onClick={press(close)} {...drag} className="flex w-full touch-none items-start justify-between gap-3 px-5 pb-3 pt-5 text-left -outline-offset-4">
          <span aria-hidden="true" className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-white/30" />
          <span className="min-w-0">
            <PlaceName />
          </span>
          <ChevronUp className="mt-1 h-5 w-5 shrink-0 rotate-180 text-mist" aria-hidden="true" />
          <span className="sr-only">{say('Close', 'বন্ধ করুন')}</span>
        </button>
        <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
          <AreaFacts
            onShowSpot={(...spot) => {
              onOpen(false);
              showOnMap(...spot);
            }}
          />
        </div>
      </div>
    );
  return (
    <div className="glass rounded-[18px] !bg-[rgba(7,22,26,0.74)]">
      <button
        ref={opener}
        type="button"
        aria-expanded={false}
        onClick={press(() => onOpen(true))}
        {...drag}
        className="relative flex min-h-[46px] w-full touch-none items-center gap-3 border-b border-line px-3.5 pb-1.5 pt-3 text-left -outline-offset-4"
        style={{ transform: pull < 0 ? `translateY(${Math.max(pull, -14)}px)` : undefined }}
      >
        <span aria-hidden="true" className="absolute left-1/2 top-1.5 h-1 w-9 -translate-x-1/2 rounded-full bg-white/25" />
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
          <span className="min-w-0 max-w-full">
            <PlaceName small />
          </span>
          <ShortFigures />
        </span>
        <ChevronUp className="h-4 w-4 shrink-0 text-mist" aria-hidden="true" />
        <span className="sr-only">{say('Open the place file', 'এলাকার তথ্য খুলুন')}</span>
      </button>
      {children}
    </div>
  );
}
