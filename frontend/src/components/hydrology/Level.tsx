import type { ReactNode } from 'react';
import { LevelEdge } from './LevelEdge';
import { headingId, sectionId, TONE, type LevelId } from './levels';

/**
 * One level of the cut through the delta. It starts with the line of its own upper edge (cloud, water surface, river
 * bed …), drawn over the end of the level before it, and leaves room at the left for the staff gauge on wide screens.
 */
export function Level({ id, tone = id, title, lead, children }: { id: LevelId; tone?: LevelId; title: ReactNode; lead?: ReactNode; children: ReactNode }) {
  return (
    <section id={sectionId(id)} aria-labelledby={headingId(id)} className="relative" style={{ background: TONE[tone] }}>
      <LevelEdge tone={tone} />
      <div className="mx-auto max-w-[1240px] px-5 pb-28 pt-10 sm:px-8 sm:pb-36 sm:pt-14 lg:pl-[176px]">
        <div className="max-w-2xl">
          {/* the gauge moves the focus here, so that reading goes on from the chosen level */}
          <h2 id={headingId(id)} tabIndex={-1} className="scroll-mt-20 text-[clamp(27px,3.1vw,42px)] font-extrabold leading-[1.1] tracking-[-0.02em] text-foam lg:scroll-mt-10">
            {title}
          </h2>
          {lead && <p className="mt-3 text-base leading-relaxed text-mist">{lead}</p>}
        </div>
        <div className="mt-9 sm:mt-11">{children}</div>
      </div>
    </section>
  );
}
