// One look for every chart. The colours were checked for colour-blind readers on the dark ground (#071a1d).

/** Series colours, always used in this order. The first is water. */
export const SERIES = ['#22a7b8', '#cf8a2b', '#8f7ae0', '#4f9f62'] as const;

export const GRID = 'rgba(255, 255, 255, 0.09)';
export const AXIS_TEXT = '#8fa5a3';
export const LABEL_TEXT = '#b7c8c6';

/** For XAxis and YAxis. */
export const axis = {
  tick: { fill: AXIS_TEXT, fontSize: 12 },
  tickLine: false,
  axisLine: { stroke: 'rgba(255, 255, 255, 0.18)' },
} as const;

/** For CartesianGrid. */
export const grid = { stroke: GRID, vertical: false } as const;

/** The vertical line that follows the pointer. */
export const cursor = { stroke: 'rgba(255, 255, 255, 0.35)', strokeWidth: 1 } as const;
export const barCursor = { fill: 'rgba(255, 255, 255, 0.06)' } as const;
