import { useMemo, type ReactNode } from 'react';
import { stepName, STEPS, type CaseStep } from '../cases/caseSteps.ts';
import { useWidth } from '../useWidth';
import { Drawing } from './Drawing';
import { stepsAcross, stepsDown } from './stepLayout.ts';

const ACROSS_FROM = 640;
const RIGHT_WAY: CaseStep[] = ['open', 'assigned', 'field_verified', 'resolved'];

/**
 * The way of a case as a river with posts: water as far as the case has come, a dry bed after that, and the false alarm
 * as a side arm. Without `now` it explains the way itself, with water everywhere.
 */
export function StepRiver({
  label,
  now,
  lines,
  words,
  row,
  ground = 'fill-abyss',
}: {
  label: string;
  now?: CaseStep;
  /** what stands under the name of a step: its date, or an explanation */
  lines: Partial<Record<CaseStep, ReactNode>>;
  /** pixels kept for those lines: under the river, and for each step on a phone */
  words: number;
  row: number;
  ground?: 'fill-abyss' | 'fill-deep';
}) {
  const [box, width] = useWidth<HTMLOListElement>();
  const down = width < ACROSS_FROM;
  const plan = useMemo(() => (width ? (down ? stepsDown(width, row) : stepsAcross(width, words)) : null), [width, down, row, words]);
  const passed = (step: CaseStep) => !now || step === now || (step !== 'false_alarm' && RIGHT_WAY.indexOf(step) < (now === 'false_alarm' ? 3 : RIGHT_WAY.indexOf(now)));

  return (
    <ol ref={box} aria-label={label} className="relative" style={{ height: plan?.height ?? (down ? row * 5 : words + 104) }}>
      {plan && (
        <>
          <li role="presentation" className="contents">
            <Drawing
              width={width}
              height={plan.height}
              down={down}
              ground={ground}
              arms={[{ points: plan.main }, { points: plan.arm, dry: !passed('false_alarm') }]}
              front={now ? plan.stops[now].front : undefined}
            >
              {STEPS.map((step) => {
                const { x, y } = plan.stops[step];
                if (step === now)
                  return (
                    <g key={step} className="fade-in">
                      <circle cx={x} cy={y} r="12.5" className="fill-place" fillOpacity="0.25" />
                      <circle cx={x} cy={y} r="7.5" className="fill-place stroke-foam" strokeWidth="2.4" />
                    </g>
                  );
                return passed(step) ? (
                  <circle key={step} cx={x} cy={y} r="4.6" className="fill-foam stroke-abyss" strokeWidth="1.6" />
                ) : (
                  <circle key={step} cx={x} cy={y} r="4.4" className="fill-abyss stroke-sand" strokeWidth="1.5" />
                );
              })}
            </Drawing>
          </li>
          {STEPS.map((step) => (
            <li key={step} aria-current={step === now ? 'step' : undefined} className="absolute" style={plan.stops[step].label}>
              <p className={`text-sm font-bold leading-snug ${step === now ? 'text-place-text' : passed(step) ? 'text-foam' : 'text-haze'}`}>{stepName(step)}</p>
              {lines[step] && <div className="mt-0.5 text-xs leading-relaxed text-mist">{lines[step]}</div>}
            </li>
          ))}
        </>
      )}
    </ol>
  );
}
