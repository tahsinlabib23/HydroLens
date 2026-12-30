import { toMercator } from '../compare/projection.ts';
import { LOSS_AND_GAIN } from '../map/workspace/spotLook';
import { spotsOf } from '../map/workspace/spotRows.ts';
import type { View } from './placeView.ts';

/** Thin lines for one direction of change, waves for the other: the patterns of the map. */
function patternOf(ctx: CanvasRenderingContext2D, kind: 'loss' | 'gain', scale: number): CanvasPattern | null {
  const tile = document.createElement('canvas');
  const size = Math.round((kind === 'loss' ? 9 : 14) * scale);
  tile.width = tile.height = size;
  const pen = tile.getContext('2d')!;
  pen.strokeStyle = LOSS_AND_GAIN[kind].colour;
  pen.lineWidth = 1.7 * scale;
  pen.beginPath();
  if (kind === 'loss')
    for (const shift of [-size, 0, size]) {
      pen.moveTo(shift - 2, size + 2);
      pen.lineTo(shift + size + 2, -2);
    }
  else {
    pen.moveTo(0, size / 2);
    pen.quadraticCurveTo(size / 4, 0, size / 2, size / 2);
    pen.quadraticCurveTo((size * 3) / 4, size, size, size / 2);
  }
  pen.stroke();
  return ctx.createPattern(tile, 'repeat');
}

/** Draws the marked spots of a check over a picture, with the colours and patterns they have on the map. */
export function drawMarks(canvas: HTMLCanvasElement, shapes: GeoJSON.FeatureCollection | null, view: View, scale: number) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!shapes) return;
  const x = canvas.width / (view.east - view.west);
  const y = canvas.height / (view.north - view.south);
  const least = 1.2 * scale;
  for (const kind of ['gain', 'loss'] as const) {
    const path = new Path2D();
    for (const { feature } of spotsOf(shapes, kind)) {
      const geometry = feature.geometry as any;
      const rings: number[][][] = geometry.type === 'Polygon' ? geometry.coordinates : geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];
      for (const ring of rings) {
        const dots = ring.map(([lon, lat]) => {
          const [mx, my] = toMercator(lon, lat);
          return [(mx - view.west) * x, (view.north - my) * y];
        });
        if (Math.max(...dots.map((d) => d[0])) - Math.min(...dots.map((d) => d[0])) < least) continue; // smaller than a dot of the print
        dots.forEach(([px, py], i) => (i ? path.lineTo(px, py) : path.moveTo(px, py)));
        path.closePath();
      }
    }
    const { colour } = LOSS_AND_GAIN[kind];
    ctx.fillStyle = colour;
    ctx.globalAlpha = 0.16;
    ctx.fill(path, 'evenodd');
    ctx.globalAlpha = 1;
    ctx.fillStyle = patternOf(ctx, kind, scale) ?? colour;
    ctx.fill(path, 'evenodd');
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(4,16,15,0.55)';
    ctx.lineWidth = 2.6 * scale;
    ctx.stroke(path);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.3 * scale;
    ctx.stroke(path);
  }
}
