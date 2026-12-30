import type { ReactNode } from 'react';

/**
 * The ruled page: one margin line runs through all sections. In the margin stand dates and codes, to the right of it what
 * was written. --margin is the width left of the line.
 */
export function NotebookPage({ children }: { children: ReactNode }) {
  return (
    <div className="relative [--margin:60px] before:absolute before:inset-y-0 before:left-[var(--margin)] before:w-px before:bg-sand/45 sm:[--margin:104px]">
      {children}
    </div>
  );
}

export function Row({ margin, children, className = '', id }: { margin?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`grid grid-cols-[var(--margin)_minmax(0,1fr)] ${className}`}>
      <div className="min-w-0 pr-2.5 text-right sm:pr-5">{margin}</div>
      <div className="min-w-0 pl-4 sm:pl-8">{children}</div>
    </div>
  );
}

/** The day large, month and year under it: "29 / Dec 2026". `text` comes from longDate(). */
export function MarginDate({ text }: { text: string }) {
  const [day, ...rest] = text.split(' ');
  if (!rest.length) return null;
  return (
    <span className="block text-sand">
      <span className="tabular block text-[26px] font-extrabold leading-none tracking-[-0.02em] sm:text-[34px]">{day}</span>
      <span className="mt-1 block text-[11px] font-semibold leading-tight sm:text-xs">{rest.join(' ')}</span>
    </span>
  );
}

export function SectionTitle({ children, intro }: { children: ReactNode; intro?: ReactNode }) {
  return (
    <>
      <h2 className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-foam sm:text-[30px]">{children}</h2>
      {intro && <p className="mt-2 max-w-[56ch] text-[15px] leading-relaxed text-mist">{intro}</p>}
    </>
  );
}
