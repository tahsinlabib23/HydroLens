import type { ReactNode } from 'react';

/** The small print in a lower corner of the full-screen views: picture credits on the left, how to read them on the right,
 *  where it stays clear of the assistant's round button. */
export function CornerNote({ side = 'left', children }: { side?: 'left' | 'right'; children: ReactNode }) {
  return (
    <p
      className={`pointer-events-none absolute bottom-6 z-10 hidden text-[11px] font-medium leading-4 text-white/65 [text-shadow:0_1px_8px_rgba(0,0,0,0.8)] min-[1100px]:block print:hidden ${
        side === 'left' ? 'left-5 max-w-[calc(50vw-280px)]' : 'right-[98px] max-w-[calc(50vw-388px)] text-right'
      }`}
    >
      {children}
    </p>
  );
}
