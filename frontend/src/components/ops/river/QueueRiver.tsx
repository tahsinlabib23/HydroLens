import { useMemo } from 'react';
import { say } from '../../../i18n/localise';
import { countSteps, isClosed, stepName, STEPS, type CaseStep, type OpsCase } from '../cases/caseSteps.ts';
import { useWidth } from '../useWidth';
import { Drawing } from './Drawing';
import { queueAcross, queueDown } from './queueLayout.ts';

/** From this width on the river runs from left to right. */
const ACROSS_FROM = 720;

const waitsFor = (step: CaseStep) =>
  ({
    open: say('waiting for an officer', 'কর্মকর্তা ঠিক হয়নি'),
    assigned: say('waiting for a field visit', 'মাঠে দেখা বাকি'),
    field_verified: say('waiting for a decision', 'সিদ্ধান্ত বাকি'),
    resolved: say('settled', 'মিটে গেছে'),
    false_alarm: say('nothing was wrong', 'সমস্যা ছিল না'),
  })[step];

/**
 * Every case as a dot on the way it takes, from open to resolved, with the false alarms in a side arm. Where many
 * cases wait, the water is wide. A press on a step shows only the cases that stand there.
 */
export function QueueRiver({ cases, step, onStep }: { cases: OpsCase[]; step: CaseStep | null; onStep: (step: CaseStep | null) => void }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const counts = useMemo(() => countSteps(cases), [cases]);
  const across = width >= ACROSS_FROM;
  const plan = useMemo(() => (width ? (across ? queueAcross(width, counts) : queueDown(width, counts)) : null), [width, across, counts]);
  const dots = useMemo(() => {
    const seen: Partial<Record<CaseStep, number>> = {};
    // oldest first, so that a new case lands at the edge of its pool and the others stay where they are
    return [...cases]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .flatMap((c) => {
        const place = plan?.pools[c.status]?.dots[(seen[c.status] = (seen[c.status] ?? -1) + 1)];
        return place ? [{ id: c.id, step: c.status, ...place }] : [];
      });
  }, [cases, plan]);

  return (
    <div ref={box} className="relative" style={{ height: plan?.height ?? 340 }}>
      {plan && (
        <>
          <Drawing width={width} height={plan.height} arms={plan.arms} down={!across}>
            {STEPS.map((s) => (
              <path key={s} d={plan.pools[s].leader} className={step === s ? 'stroke-sand' : 'stroke-sand/40'} strokeWidth="1" />
            ))}
            {dots.map((dot) => (
              <g key={dot.id} className="desk-move" style={{ transform: `translate(${dot.x}px, ${dot.y}px)` }}>
                <circle
                  r="3.6"
                  className={`fade-in stroke-abyss transition-colors duration-700 ${isClosed(dot.step) ? 'fill-mist' : 'fill-place'} ${step && step !== dot.step ? 'opacity-40' : ''}`}
                  strokeWidth="1.4"
                />
              </g>
            ))}
          </Drawing>
          <ul aria-label={say('Cases at each step. Press one to see only those.', 'কোন ধাপে কতটি কেস। শুধু সেগুলো দেখতে চাপ দিন।')}>
            {STEPS.map((s) => {
              const { label, press } = plan.pools[s];
              const on = step === s;
              const beside = !across || s === 'false_alarm'; // number and words in one line
              return (
                <li key={s}>
                  <span aria-hidden="true" className="absolute cursor-pointer rounded-full" style={press} onClick={() => onStep(on ? null : s)} />
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => onStep(on ? null : s)}
                    className={`group absolute text-left ${across ? 'border-l pl-3.5' : 'border-b border-hair'} ${beside ? 'flex items-center gap-3' : 'pb-1'} ${across ? (on ? 'border-sand' : 'border-sand/40') : ''}`}
                    style={label}
                  >
                    <span className={`block font-extrabold leading-none tracking-tight ${across ? 'text-[34px]' : 'w-9 shrink-0 text-right text-[26px]'} ${counts[s] ? 'text-foam' : 'text-haze'}`}>{counts[s]}</span>
                    <span className="block min-w-0">
                      <span className={`block text-[15px] font-bold leading-snug underline-offset-4 group-hover:underline ${beside ? '' : 'mt-2'} ${on ? 'text-sand underline' : 'text-foam'}`}>{stepName(s)}</span>
                      <span className="block text-xs text-mist">{waitsFor(s)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
