import { useId, type ReactNode } from 'react';
import { bankStrokes, lineAlong, waterShape, type RiverPoint } from './ribbon.ts';

export interface Arm {
  points: RiverPoint[];
  /** no water has come here: the sandy bed shows */
  dry?: boolean;
}

/**
 * A river as survey maps draw it: strokes on the land side of both banks, the sandy bed, and the water. All banks are
 * drawn first and every bed covers what lies under it, so arms join without a line across their mouth.
 * `front` cuts the water of the first arm at this many pixels along the river: that far the case has come.
 */
export function Drawing({
  width,
  height,
  arms,
  front,
  down = false,
  ground = 'fill-abyss',
  children,
}: {
  width: number;
  height: number;
  arms: Arm[];
  front?: number;
  /** the river runs from top to bottom */
  down?: boolean;
  /** the colour under the drawing */
  ground?: 'fill-abyss' | 'fill-deep';
  children?: ReactNode;
}) {
  const id = `river${useId().replaceAll(':', '')}`;
  const shapes = arms.map((arm) => waterShape(arm.points));
  const cut = (i: number) => (i === 0 && front !== undefined ? `url(#${id}-front)` : undefined);
  const wet = (i: number) => `transition-opacity duration-700 ease-river ${arms[i].dry ? 'opacity-0' : 'opacity-100'}`;
  return (
    <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="absolute left-0 top-0 block overflow-visible" fill="none">
      <defs>
        <pattern id={`${id}-sand`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
          <circle cx="1.6" cy="1.6" r="0.75" className="fill-sand" />
          <circle cx="5.2" cy="4.9" r="0.55" className="fill-sand" />
        </pattern>
        {front !== undefined && (
          <clipPath id={`${id}-front`}>
            <rect x="-40" y="-40" className="desk-front" style={down ? { width: width + 80, height: front + 40 } : { width: front + 40, height: height + 80 }} />
          </clipPath>
        )}
      </defs>
      <g className="stroke-sand" strokeWidth="1" strokeOpacity="0.42">
        {arms.map(({ points }, i) => (
          <path key={i} d={bankStrokes(points, 1, 4, 5, 7) + bankStrokes(points, -1, 4, 5, 7)} />
        ))}
        {arms.map(({ points }, i) => (
          <path key={i} d={lineAlong(points, 1, 3.5) + lineAlong(points, -1, 3.5)} strokeOpacity="0.75" />
        ))}
      </g>
      {shapes.map((d, i) => (
        <g key={i}>
          <path d={d} className={`${ground} ${ground === 'fill-abyss' ? 'stroke-abyss' : 'stroke-deep'}`} strokeWidth="6" />
          <path d={d} className="fill-sand" fillOpacity="0.07" />
          <path d={d} fill={`url(#${id}-sand)`} fillOpacity="0.4" />
        </g>
      ))}
      {shapes.map((d, i) => (
        <g key={i} clipPath={cut(i)}>
          <g className={wet(i)}>
            <path d={d} className={ground} />
            <path d={d} className="fill-accent" fillOpacity="0.56" />
          </g>
        </g>
      ))}
      {arms.map(({ points }, i) => (
        <g key={i} clipPath={cut(i)}>
          <g className={`stroke-accent-text ${wet(i)}`} strokeWidth="1" strokeLinecap="round">
            <path d={lineAlong(points, 0.55)} strokeOpacity="0.55" strokeDasharray="16 34" className="desk-flow" />
            <path d={lineAlong(points, -0.5)} strokeOpacity="0.4" strokeDasharray="10 40" className="desk-flow" style={{ animationDuration: '9s' }} />
          </g>
        </g>
      ))}
      {children}
    </svg>
  );
}
