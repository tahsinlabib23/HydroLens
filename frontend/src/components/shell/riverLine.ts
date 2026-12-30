/** A small river running down beside a list: it swings from side to side and widens towards the sea. */
export const LINE_WIDTH = 44;

const centre = (at: number) => LINE_WIDTH / 2 + 9 * Math.sin(at * 1.75 + 0.6) + 3 * Math.sin(at * 3.1);

/** Where row `row` meets the river, in pixels from the left. */
export const bendAt = (row: number) => centre(row + 0.5);

/** The water of one row as an SVG path in a box of LINE_WIDTH by 100. Rows join without a step. */
export function riverPiece(row: number, rows: number): string {
  const left: string[] = [];
  const right: string[] = [];
  for (let i = 0; i <= 20; i++) {
    const at = row + i / 20;
    const half = 1.1 + (4.4 * at) / Math.max(rows, 1);
    const y = (i * 5).toFixed(0);
    left.push(`${(centre(at) - half).toFixed(2)} ${y}`);
    right.unshift(`${(centre(at) + half).toFixed(2)} ${y}`);
  }
  return `M${left.join('L')}L${right.join('L')}Z`;
}
