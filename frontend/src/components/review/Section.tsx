import type { ReactNode } from 'react';

/** A part of the review page: its heading, one or two lines on what it answers, then the work itself. */
export function Section({ id, title, intro, aside, children, className = '' }: { id: string; title: ReactNode; intro?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} tabIndex={-1} className={`focus-visible:!outline-none ${className}`}>
      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div className="min-w-0 max-w-2xl">
            <h2 id={`${id}-title`} className="text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
              {title}
            </h2>
            {intro && <p className="mt-2.5 text-[15px] leading-relaxed text-mist">{intro}</p>}
          </div>
          {aside}
        </div>
        <div className="mt-7 sm:mt-9">{children}</div>
      </div>
    </section>
  );
}
