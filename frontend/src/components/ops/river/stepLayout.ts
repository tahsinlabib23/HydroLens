import type { CaseStep } from '../cases/caseSteps.ts';
import { bend, turned, type RiverPoint } from './ribbon.ts';

interface Stop {
  /** the post in the water */
  x: number;
  y: number;
  label: { left: number; top: number; width: number };
  /** how far along the river the water stands when the case is here */
  front: number;
}
export interface StepPlan {
  height: number;
  main: RiverPoint[];
  arm: RiverPoint[];
  stops: Record<CaseStep, Stop>;
}

const MAIN: CaseStep[] = ['open', 'assigned', 'field_verified', 'resolved'];
const ends = (t: number) => Math.sqrt(Math.min(1, (1 - t) * 10)); // the closed end of the side arm is round

/** The way of one case across the page. `words` is the height kept free for the lines under each step. */
export function stepsAcross(width: number, words: number): StepPlan {
  const xs = [0.012, 0.277, 0.542, 0.84].map((share) => 8 + share * width);
  const middle = 74;
  const sway = (x: number) => middle + 8 * Math.sin((x / width) * Math.PI * 3.1 + 0.4);
  const main: RiverPoint[] = [];
  for (let x = -14; x <= width + 14; x += 6) main.push({ x, y: sway(x), half: 5.5 + (3.5 * x) / width });
  const mouth = xs[2] + (xs[3] - xs[2]) * 0.3;
  const armEnd = mouth + Math.max(70, width * 0.075);
  const arm = bend([mouth, sway(mouth)], [mouth + 36, sway(mouth) - 4], [armEnd - 40, 22], [armEnd, 22], (t) => 4.6 * ends(t));
  const top = middle + 30;
  const column = Math.min(236, (xs[1] - xs[0]) * 0.9);
  const stops = Object.fromEntries(
    MAIN.map((step, i) => [step, { x: xs[i], y: sway(xs[i]), front: xs[i], label: { left: Math.max(0, xs[i] - 7), top, width: i === 3 ? width - xs[i] + 7 : column } }]),
  );
  return {
    height: top + words,
    main,
    arm,
    stops: { ...stops, false_alarm: { x: armEnd - 6, y: 22, front: mouth + 8, label: { left: armEnd + 14, top: 10, width: width - armEnd - 14 } } } as Record<CaseStep, Stop>,
  };
}

const DOWN: CaseStep[] = ['open', 'assigned', 'field_verified', 'false_alarm', 'resolved'];

/** The same way on a phone, from top to bottom, `row` pixels for each step. */
export function stepsDown(width: number, row: number): StepPlan {
  const height = DOWN.length * row;
  const at = (step: CaseStep) => DOWN.indexOf(step) * row + 17;
  const sway = (y: number) => 20 + 5 * Math.sin((y / height) * Math.PI * 3.4 + 0.5);
  const main: RiverPoint[] = [];
  for (let y = -12; y <= height - row + 44; y += 4) main.push({ x: y, y: sway(y), half: 4.5 + (2.5 * y) / height });
  const mouth = at('field_verified') + row * 0.5;
  const arm = bend([mouth, sway(mouth)], [mouth + 14, sway(mouth) + 3], [at('false_alarm'), 34], [at('false_alarm'), 58], (t) => 3.8 * ends(t));
  const stops = Object.fromEntries(
    DOWN.map((step) => {
      const side = step === 'false_alarm';
      const left = side ? 76 : 50;
      return [step, { x: side ? 53 : sway(at(step)), y: at(step), front: side ? mouth + 6 : at(step), label: { left, top: at(step) - 12, width: width - left } }];
    }),
  );
  return { height, main: turned(main), arm: turned(arm), stops: stops as Record<CaseStep, Stop> };
}
