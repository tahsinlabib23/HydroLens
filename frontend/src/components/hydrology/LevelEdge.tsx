import { TONE, type LevelId } from './levels';

// Each edge is drawn in a box of 1440 by 90 that is stretched to the width of the screen. `body` is the upper limit of
// the level, `lines` are the few strokes that say what kind of limit it is.
const EDGE: Record<LevelId, { body: string; lines: string[] }> = {
  // the underside of a rain cloud, seen from the side
  sky: {
    body: 'M0 62C60 40 118 44 168 56C214 26 300 20 356 48C404 34 452 38 486 54C556 18 672 12 742 44C792 30 846 34 884 52C950 30 1034 28 1086 50C1142 36 1204 36 1244 54C1306 38 1384 40 1440 56V90H0Z',
    lines: ['M0 62C60 40 118 44 168 56C214 26 300 20 356 48C404 34 452 38 486 54C556 18 672 12 742 44C792 30 846 34 884 52C950 30 1034 28 1086 50C1142 36 1204 36 1244 54C1306 38 1384 40 1440 56'],
  },
  // the river's surface
  surface: {
    body: 'M0 44C80 37 150 37 232 43C330 50 420 50 516 43C620 36 700 36 800 43C900 50 990 50 1086 43C1190 36 1330 38 1440 45V90H0Z',
    lines: [
      'M0 44C80 37 150 37 232 43C330 50 420 50 516 43C620 36 700 36 800 43C900 50 990 50 1086 43C1190 36 1330 38 1440 45',
      'M150 58C196 54 238 54 284 58M620 60C690 54 750 54 822 60M1130 58C1170 55 1214 55 1256 58',
      'M330 70C362 67 394 67 428 70M900 72C944 68 990 68 1032 72',
    ],
  },
  // the bed of the river: a steep bank, the deep channel, a char, a second channel, the gentle bank
  ground: {
    body: 'M0 20H196C214 21 220 34 232 52C252 78 322 82 398 76C470 70 520 50 596 44C668 39 730 42 786 56C846 72 930 76 998 68C1076 58 1150 34 1238 26C1310 20 1380 18 1440 18V90H0Z',
    lines: ['M0 20H196C214 21 220 34 232 52C252 78 322 82 398 76C470 70 520 50 596 44C668 39 730 42 786 56C846 72 930 76 998 68C1076 58 1150 34 1238 26C1310 20 1380 18 1440 18'],
  },
  // layers of silt laid down one flood after another
  memory: {
    body: 'M0 40C210 30 380 34 566 44C760 54 940 52 1130 40C1250 33 1350 33 1440 38V90H0Z',
    lines: [
      'M0 40C210 30 380 34 566 44C760 54 940 52 1130 40C1250 33 1350 33 1440 38',
      'M0 28C220 19 392 22 570 32C762 42 946 40 1134 28C1254 21 1352 21 1440 26',
      'M0 16C230 9 400 10 574 20C764 30 950 28 1138 16C1258 10 1354 9 1440 14',
    ],
  },
  // where a bank may run one day: not yet a firm line
  outlook: {
    body: 'M0 46C180 46 330 34 520 34C730 34 860 56 1060 56C1220 56 1340 44 1440 40V90H0Z',
    lines: ['M0 46C180 46 330 34 520 34C730 34 860 56 1060 56C1220 56 1340 44 1440 40'],
  },
};
const LINE: Record<LevelId, string> = {
  sky: 'rgba(183, 200, 198, 0.4)',
  surface: 'rgba(83, 213, 220, 0.6)',
  ground: 'rgba(216, 193, 153, 0.55)',
  memory: 'rgba(183, 200, 198, 0.34)',
  outlook: 'rgba(183, 200, 198, 0.4)',
};

/** The line where one level ends and the next begins. A drawing, not data. */
export function LevelEdge({ tone }: { tone: LevelId }) {
  const { body, lines } = EDGE[tone];
  return (
    <svg aria-hidden="true" viewBox="0 0 1440 90" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-full -mb-px h-[54px] w-full sm:h-[90px]">
      <path d={body} fill={TONE[tone]} />
      {lines.map((d, i) => (
        <path key={d} d={d} fill="none" stroke={LINE[tone]} strokeWidth={1.4} strokeOpacity={1 - i * 0.3} strokeLinecap="round" strokeDasharray={tone === 'outlook' ? '9 8' : undefined} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
