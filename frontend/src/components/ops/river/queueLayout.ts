import type { CaseStep } from '../cases/caseSteps.ts';
import { bend, dotPlaces, poolFor, turned, widthAt, type RiverPoint } from './ribbon.ts';

interface Placed {
  x: number;
  y: number;
}
interface PoolPlan {
  /** where the dots of this step go, one per case */
  dots: Placed[];
  /** the thin line from the pool to its words */
  leader: string;
  /** where the words stand */
  label: { left: number; top: number; width: number; height?: number };
  /** the water itself can be pressed too */
  press: { left: number; top: number; width: number; height: number };
}
export interface QueuePlan {
  height: number;
  arms: Array<{ points: RiverPoint[] }>;
  pools: Record<CaseStep, PoolPlan>;
}

const COLUMN = 1240; // the text column of the page, and the space beside it
const GUTTER = 32;
/** half the height of the words beside the side arm, and how far the river swings up and down */
const WORDS_HALF = 26;
const SWAY = 11;
const ALARM_WORDS = 172;
const MAIN: CaseStep[] = ['open', 'assigned', 'field_verified', 'resolved'];

const placed = (count: number, rx: number, ry: number, x: number, y: number): Placed[] => dotPlaces(count, rx, ry).map((d) => ({ x: x + d.x, y: y + d.y }));

/** The river of cases across the page. It comes in from the left edge of the screen and leaves on the right. */
export function queueAcross(width: number, counts: Record<CaseStep, number>): QueuePlan {
  const left = Math.max(GUTTER, (width - COLUMN) / 2 + GUTTER);
  const inner = width - 2 * left;
  const xs = [0.045, 0.31, 0.575, 0.86].map((share) => left + share * inner);
  const pools = MAIN.map((step, i) => poolFor(counts[step], xs[i], 13));
  const alarm = poolFor(counts.false_alarm, 0, 11);

  const alarmY = Math.max(WORDS_HALF, 16 + alarm.half);
  const middle = Math.max(alarmY + alarm.half + 34, alarmY + WORDS_HALF + SWAY + pools[3].half + 6, 26 + Math.max(...pools.map((p) => p.half)));
  const sway = (x: number) => middle + SWAY * Math.sin(((x - left) / inner) * Math.PI * 2.9 + 0.5);
  const base = (x: number) => 5 + (3.5 * x) / width;

  const main: RiverPoint[] = [];
  for (let x = -30; x <= width + 30; x += 6) main.push({ x, y: sway(x), half: widthAt(x, base(x), pools) });

  // the side arm leaves half way between the last two steps and ends in its own pool
  const usual = xs[2] + (xs[3] - xs[2]) * 0.36;
  const reach = Math.max(96, inner * 0.085) + alarm.rx;
  // on a narrow page it leaves earlier, so that its words fit on one line each
  const alarmX = Math.min(usual + reach, width - ALARM_WORDS - 22 - alarm.reach);
  const mouth = Math.max(xs[2] + 16, Math.min(usual, alarmX - reach));
  const arm = bend([mouth, sway(mouth)], [mouth + 46, sway(mouth) - 6], [alarmX - 60 - alarm.rx, alarmY], [alarmX + alarm.reach + 4, alarmY], (t) => {
    const x = mouth + (alarmX + alarm.reach + 4 - mouth) * t;
    const end = Math.min(1, (1 - t) * 9); // the closed end of the arm is round
    return widthAt(x, 4.2, [{ ...alarm, at: alarmX }]) * Math.sqrt(end);
  });

  const wordsTop = middle + Math.max(...pools.map((p) => p.half)) + 26;
  const column = Math.min(210, (xs[1] - xs[0]) * 0.86);
  const plans = Object.fromEntries(
    MAIN.map((step, i) => {
      const { rx, ry, half, reach } = pools[i];
      const [x, y] = [xs[i], sway(xs[i])];
      const plan: PoolPlan = {
        dots: placed(counts[step], rx, ry, x, y),
        leader: `M${x} ${y + half + 5}V${wordsTop}`,
        label: { left: x, top: wordsTop, width: column },
        press: { left: x - reach, top: y - half, width: 2 * reach, height: 2 * half },
      };
      return [step, plan];
    }),
  );
  const alarmEnd = alarmX + alarm.reach + 10;
  return {
    height: wordsTop + 92,
    arms: [{ points: main }, { points: arm }],
    pools: {
      ...plans,
      false_alarm: {
        dots: placed(counts.false_alarm, alarm.rx, alarm.ry, alarmX, alarmY),
        leader: '',
        label: { left: alarmEnd, top: alarmY - WORDS_HALF, width: Math.min(190, width - alarmEnd - 12) },
        press: { left: alarmX - alarm.reach, top: alarmY - alarm.half, width: 2 * alarm.reach, height: 2 * alarm.half },
      },
    } as Record<CaseStep, PoolPlan>,
  };
}

const ROW = 68;
const DOWN: CaseStep[] = ['open', 'assigned', 'field_verified', 'false_alarm', 'resolved'];

/** The same river on a phone: it runs down the left side, and every step has a row. */
export function queueDown(width: number, counts: Record<CaseStep, number>): QueuePlan {
  const height = DOWN.length * ROW;
  const at = (step: CaseStep) => (DOWN.indexOf(step) + 0.5) * ROW;
  const WIDEST = 27;
  const narrow = (step: CaseStep, y: number) => {
    const pool = poolFor(counts[step], y, 11);
    const ry = Math.min(pool.ry, WIDEST - 8);
    const rx = Math.min(pool.rx * (pool.ry / Math.max(ry, 1)), ROW * 0.4);
    return { ...pool, ry, rx, half: Math.min(pool.half, WIDEST), reach: Math.min(pool.reach, ROW * 0.52) };
  };
  const pools = MAIN.map((step) => narrow(step, at(step)));
  const sway = (y: number) => 36 + 5 * Math.sin((y / height) * Math.PI * 3.2 + 0.6);
  const main: RiverPoint[] = [];
  for (let y = -26; y <= height + 26; y += 4) main.push({ x: y, y: sway(y), half: widthAt(y, 4 + (2.5 * y) / height, pools) });

  const alarm = narrow('false_alarm', 0);
  const alarmX = 84;
  const mouth = at('field_verified') + ROW * 0.46;
  // drawn with x and y exchanged, like the main river above
  const arm = bend([mouth, sway(mouth)], [mouth + 14, sway(mouth) + 4], [at('false_alarm'), 56], [at('false_alarm'), alarmX + alarm.reach * 0.8], (t) => {
    const across = 40 + (alarmX + alarm.reach * 0.8 - 40) * t;
    return widthAt(across, 3.6, [{ ...alarm, half: Math.min(alarm.half, 20), at: alarmX }]) * Math.sqrt(Math.min(1, (1 - t) * 8));
  });

  const words = 118;
  const plans = Object.fromEntries(
    DOWN.map((step) => {
      const side = step === 'false_alarm';
      const pool = side ? alarm : pools[MAIN.indexOf(step)];
      const y = at(step);
      const x = side ? alarmX - 4 : sway(y);
      const plan: PoolPlan = {
        dots: side ? placed(counts[step], pool.rx * 0.7, Math.min(pool.ry, 12), x, y) : placed(counts[step], pool.ry, pool.rx, x, y),
        leader: '',
        label: { left: words, top: y - ROW / 2, width: width - words - 20, height: ROW },
        press: { left: x - 30, top: y - ROW / 2, width: 60, height: ROW },
      };
      return [step, plan];
    }),
  );
  return { height, arms: [{ points: turned(main) }, { points: turned(arm) }], pools: plans as Record<CaseStep, PoolPlan> };
}
