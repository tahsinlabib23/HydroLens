import { useId } from 'react';

const BUBBLE = 'M23 4.5C12 4.5 4 12.3 4 22.3S12 40 23 40c2.1 0 4-.3 5.8-.8 3.6 2.9 8.3 4.4 13.7 4-2.4-2.7-3.8-5.5-4.2-8.3 2.3-3.3 3.7-7.7 3.7-12.6C42 12.3 34 4.5 23 4.5Z';

/** A speech bubble with a drop's tip; where others have lines of text, a river and its side channel run through it. */
export function AssistantMark({ className = '' }: { className?: string }) {
  const id = `ask${useId().replaceAll(':', '')}`;
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={className}>
      <defs>
        <clipPath id={id}>
          <path d={BUBBLE} />
        </clipPath>
      </defs>
      <path d={BUBBLE} className="fill-accent" />
      <g clipPath={`url(#${id})`} className="stroke-foam" strokeLinecap="round">
        <path d="M-2 19C7 12 13 14 19 20S33 28 48 20" strokeWidth="5" />
        <path d="M-2 30C7 25 12 25 18 29S30 34 40 31" strokeWidth="2.6" />
      </g>
    </svg>
  );
}
