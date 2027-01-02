import type { ReactNode } from 'react';
import { say } from '../../i18n/localise';
import type { AnswerTone, PlaceAnswer } from '../../utils/placeAnswer';
import { LEVEL_COLOURS } from '../map/layerCatalog';

const STEP: Record<AnswerTone, number | null> = { ok: 0, watch: 1, warn: 2, danger: 3, unknown: null };

/** Four stretches of bank in the colours they have on the map, washed away as far as the risk goes. */
function RiskBank({ tone }: { tone: AnswerTone }) {
  const step = STEP[tone];
  return (
    <svg aria-hidden="true" viewBox="0 0 212 26" className="h-[26px] w-[212px] max-w-full" fill="none">
      {LEVEL_COLOURS.map((colour, i) => {
        const on = step !== null && i <= step;
        const x = i * 54;
        return <path key={colour} d={`M${x + 3} ${15 - i * 2}q11-${5 + i * 1.5} 22 0t22 0`} stroke={on ? colour : 'rgba(255,255,255,0.2)'} strokeWidth={on ? 4 + i * 1.3 : 3} strokeLinecap="round" strokeDasharray={step === null ? '1 7' : undefined} />;
      })}
    </svg>
  );
}

/** The short answer for a place or an area: how bad, who is near, what to do. `children`: what can be done with it. */
export function Answer({ answer, heading, extra, children }: { answer: PlaceAnswer; heading: (title: string) => ReactNode; extra?: ReactNode; children?: ReactNode }) {
  return (
    <div>
      <RiskBank tone={answer.tone} />
      {heading(answer.title)}
      <div className="mt-3 space-y-2 text-[15px] leading-relaxed text-foam/90">
        {answer.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <p className="mt-4 border-l-2 border-accent pl-3.5 text-[15px] leading-relaxed text-foam">
        <strong className="block text-xs font-bold text-accent-text">{say('What to do', 'কী করবেন')}</strong>
        {answer.todo}
      </p>
      <p className="mt-3.5 text-xs leading-relaxed text-haze">{answer.note}</p>
      {extra}
      {children && <div className="mt-4 flex flex-wrap items-start gap-2">{children}</div>}
    </div>
  );
}
