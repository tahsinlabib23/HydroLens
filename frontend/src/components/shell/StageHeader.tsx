import type { ReactNode } from 'react';
import { PlaceBackdrop } from './PlaceBackdrop';
import { PlaceSelect } from './PlaceSelect';

/**
 * The head of a page-like screen: what it is, for which place, and one sentence on how to read it, over the place
 * itself seen from above. Put it first in the stage, outside the page's own column.
 */
export function StageHeader({ title, intro, place = true, children }: { title: ReactNode; intro?: ReactNode; place?: boolean; children?: ReactNode }) {
  return (
    <header className="relative isolate -mt-[calc(var(--bar)+8px)] pt-[calc(var(--bar)+8px)]">
      <PlaceBackdrop className="h-[calc(100%+130px)]" />
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-end justify-between gap-x-10 gap-y-6 px-5 pb-10 pt-10 sm:px-8 sm:pb-14 sm:pt-20">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-[clamp(32px,4.2vw,58px)] font-extrabold leading-[1.04] tracking-[-0.025em] text-foam [text-shadow:0_2px_30px_rgba(0,0,0,0.55)]">{title}</h1>
          {intro && <p className="mt-4 max-w-xl text-base leading-relaxed text-foam/85 [text-shadow:0_1px_14px_rgba(0,0,0,0.8)]">{intro}</p>}
        </div>
        <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
          {children}
          {place && <PlaceSelect className="w-full sm:w-auto" />}
        </div>
      </div>
    </header>
  );
}
