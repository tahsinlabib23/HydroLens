import type { CaseStep } from '../cases/caseSteps.ts';

const RIVER = 'M4 17C14 11 24 22 36 16S58 12 69 17S92 21 104 15';
const ARM = 'M75 18C80 12 82 7 90 6';
/** where the four steps and the side arm lie, and how much of the line's length the water has by then (in hundredths) */
const POSTS: Record<CaseStep, [x: number, y: number, water: number]> = {
  open: [4, 17, 0],
  assigned: [36, 16, 32],
  field_verified: [69, 17, 65],
  resolved: [104, 15, 100],
  false_alarm: [90, 6, 71],
};
const ORDER: CaseStep[] = ['open', 'assigned', 'field_verified', 'resolved'];

/** The way of one case in the size of a word, for the rows of the ledger. The name of the step stands beside it. */
export function StepMark({ step }: { step: CaseStep }) {
  const [x, y, water] = POSTS[step] ?? POSTS.open;
  const alarm = step === 'false_alarm';
  return (
    <svg aria-hidden="true" viewBox="0 0 110 26" width="110" height="26" className="shrink-0" fill="none" strokeLinecap="round">
      <g className="stroke-sand/45" strokeWidth="1.4" strokeDasharray="0.1 3.6">
        <path d={RIVER} />
        <path d={ARM} />
      </g>
      <path d={RIVER} pathLength={100} className="stroke-accent" strokeWidth="3.4" strokeDasharray={`${water} 200`} opacity={water ? 1 : 0} />
      {alarm && <path d={ARM} className="stroke-accent" strokeWidth="2.6" />}
      {ORDER.map((s) => {
        const [px, py, w] = POSTS[s];
        return s === step ? null : <circle key={s} cx={px} cy={py} r="2.2" className={w < water ? 'fill-foam' : 'fill-abyss stroke-sand/70'} strokeWidth="1" />;
      })}
      <circle cx={x} cy={y} r="4" className={`stroke-abyss ${step === 'resolved' || alarm ? 'fill-foam' : 'fill-place'}`} strokeWidth="1.2" />
    </svg>
  );
}
