import type { ReactNode } from 'react';

/** The box beside the pointer: what was read, then when or where. It stays inside the drawing. */
export function ProbeTip({ x, width, top = 0, value, children }: { x: number; width: number; top?: number; value: ReactNode; children?: ReactNode }) {
  const right = x > width / 2;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-10 max-w-[220px] rounded-xl border border-line bg-[rgba(8,24,27,0.97)] px-3.5 py-2.5 text-xs leading-relaxed text-mist shadow-dock"
      style={{ top, ...(right ? { right: width - x + 12 } : { left: x + 12 }) }}
    >
      <strong className="tabular block text-sm text-foam">{value}</strong>
      {children}
    </div>
  );
}
