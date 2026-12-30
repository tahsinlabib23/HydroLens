import type { ReactNode } from 'react';
import { say } from '../../i18n/localise';

/** One measured value with its name. `mark` ties it to a colour on the map. */
export function Reading({
  label,
  value,
  unit,
  note,
  mark,
  size = 'medium',
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  note?: ReactNode;
  mark?: 'loss' | 'gain' | 'place' | 'accent' | 'sand' | 'leaf';
  size?: 'small' | 'medium' | 'large';
}) {
  const dot = { loss: 'bg-loss', gain: 'bg-gain', place: 'bg-place', accent: 'bg-accent', sand: 'bg-sand', leaf: 'bg-leaf' };
  const text = { small: 'text-base', medium: 'text-2xl', large: 'text-[40px] sm:text-5xl' }[size];
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 text-xs font-semibold text-mist">
        {mark && <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${dot[mark]}`} />}
        <span>{label}</span>
      </div>
      <div className={`mt-1 font-bold leading-tight tracking-tight text-foam ${text}`}>
        {value}
        {unit && <span className="ml-1 text-[0.62em] font-semibold text-mist">{unit}</span>}
      </div>
      {note && <div className="mt-1 text-xs leading-relaxed text-haze">{note}</div>}
    </div>
  );
}

/** Where numbers come from: source, dates and unit on one line; how far to trust them opens below. */
export function SourceLine({
  source,
  href,
  dates,
  unit,
  limits,
  className = '',
}: {
  source: ReactNode;
  href?: string;
  dates?: ReactNode;
  unit?: ReactNode;
  limits?: ReactNode;
  className?: string;
}) {
  const facts = (
    <>
      <span>
        {say('Source', 'উৎস')}:{' '}
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className="text-accent-text underline decoration-accent/40 underline-offset-2 hover:text-foam">
            {source}
          </a>
        ) : (
          source
        )}
      </span>
      {dates && <span>{dates}</span>}
      {unit && <span>{unit}</span>}
    </>
  );
  const row = 'flex flex-wrap items-center gap-x-3 gap-y-0.5';
  if (!limits) return <p className={`text-xs text-haze ${row} ${className}`}>{facts}</p>;
  return (
    <div className={`text-xs text-haze ${className}`}>
      <p className={row}>{facts}</p>
      <details className="mt-1">
        <summary className="w-fit font-semibold text-mist hover:text-foam max-sm:py-3">{say('What this cannot tell you', 'এ থেকে যা জানা যায় না')}</summary>
        <div className="mt-1.5 max-w-prose leading-relaxed text-mist">{limits}</div>
      </details>
    </div>
  );
}

/** How far a job on the server has come. The bar shows the server's own number. */
export function JobProgress({ percent, message, className = '' }: { percent: number; message?: ReactNode; className?: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className={className}>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-accent transition-[width] duration-700 ease-river" style={{ width: `${Math.max(p, 2)}%` }} />
      </div>
      <p role="status" className="mt-2 flex items-baseline justify-between gap-3 text-xs text-mist">
        <span>{message}</span>
        <span className="tabular shrink-0 font-semibold text-foam">{p}%</span>
      </p>
    </div>
  );
}
