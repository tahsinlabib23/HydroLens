import type { LegendRow } from '../mapTypes';

/** The filling of an area, drawn once per colour and kept. Sizes in screen pixels. */
type Weave = Extract<LegendRow['mark'], 'hatch' | 'waves' | 'stripes'> | 'reeds';

const WEAVES: Record<Weave, { width: number; height: number; draw: (ctx: CanvasRenderingContext2D) => void }> = {
  hatch: {
    width: 7,
    height: 7,
    draw: (ctx) => {
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const x of [-7, 0, 7]) {
        ctx.moveTo(x - 2, 9);
        ctx.lineTo(x + 9, -2);
      }
      ctx.stroke();
    },
  },
  waves: {
    width: 18,
    height: 12,
    draw: (ctx) => {
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [x, y] of [[1.5, 3.5], [10.5, 9.5], [-7.5, 9.5]]) {
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 2.5, y - 3, x + 5, y);
        ctx.quadraticCurveTo(x + 7.5, y + 3, x + 10, y);
      }
      ctx.stroke();
    },
  },
  stripes: {
    width: 12,
    height: 12,
    draw: (ctx) => {
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      for (const x of [-12, 0, 12]) {
        ctx.moveTo(x - 2, -2);
        ctx.lineTo(x + 14, 14);
      }
      ctx.stroke();
    },
  },
  // sparse wave strokes for wetlands: wider apart than on a change, so the two are never mistaken for each other
  reeds: {
    width: 46,
    height: 30,
    draw: (ctx) => {
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [x, y] of [[6, 8], [29, 23]]) {
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 3, y - 3, x + 6, y);
        ctx.quadraticCurveTo(x + 9, y + 3, x + 12, y);
      }
      ctx.stroke();
    },
  },
};

const made = new Map<string, HTMLCanvasElement>();

/** The pattern, moved so that it stays fixed to the ground and does not slide while the map is dragged. */
export function weave(ctx: CanvasRenderingContext2D, kind: Weave, colour: string, dpr: number, tx: number, ty: number): CanvasPattern | string {
  const { width, height, draw } = WEAVES[kind];
  const key = `${kind}${colour}${dpr}`;
  let tile = made.get(key);
  if (!tile) {
    tile = document.createElement('canvas');
    // whole pixels, or a thin seam shows between the repeats
    tile.width = Math.round(width * dpr);
    tile.height = Math.round(height * dpr);
    const own = tile.getContext('2d')!;
    own.scale(tile.width / width, tile.height / height);
    own.strokeStyle = colour;
    draw(own);
    made.set(key, tile);
  }
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return colour;
  pattern.setTransform(new DOMMatrix([width / tile.width, 0, 0, height / tile.height, tx % width, ty % height]));
  return pattern;
}
