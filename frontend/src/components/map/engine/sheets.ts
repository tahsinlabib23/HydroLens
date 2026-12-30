import type { LayerKey } from '../../../types/canalwatch';
import { MAP_COLOURS, markOf, type MapMark } from '../layerCatalog.ts';
import { addToPath, distanceTo, isInside, meets, shapeOf, spotOn, type Shape, type View } from './geo.ts';
import { weave } from './patterns.ts';

/** One pressable shape of a layer. */
export interface Thing {
  /** layer and number of the shape in the server's list */
  key: string;
  layer: LayerKey;
  index: number;
  properties: any;
  shape: Shape;
  mark: MapMark;
  /** longest side of its box, in flat units */
  size: number;
  /** a spot on the shape, for its dot and its label */
  spot: [x: number, y: number];
}

/** All shapes of one layer, ready to be drawn and pressed. */
export interface Sheet {
  layer: LayerKey;
  collection: any;
  /** largest first */
  things: Thing[];
  /** drawn in this order, low first */
  z: number;
  /** answers a press in this order, high first */
  pressed: number;
  /** shapes of one look, joined to one path; made anew when the zoom changes which spots are too small to see */
  groups: { least: number; list: Array<{ mark: MapMark; path: Path2D; dots: Thing[] }> } | null;
}

/** Which layer lies on which, and which one answers a press where two overlap (thin or small things first). */
const ORDER: Partial<Record<LayerKey, [z: number, pressed?: number]>> = {
  'admin-boundaries': [15],
  microzones: [24],
  'osm-wetlands': [28],
  'erosion-probability': [30],
  'canal-fill-risk': [31],
  'pond-loss': [58, 71],
  'cegis-2026': [32],
  'cegis-hotspots': [33],
  'real-erosion': [34],
  'osm-waterways': [35],
  'bank-risk': [48, 72],
  'high-vv': [50],
  detail: [52],
  'new-water': [55],
  'water-loss': [60],
  'ml-prob': [64],
};

const DARK = 'rgba(3, 14, 15, 0.78)';
const LINE_WIDTH = [3, 3.6, 4.6, 5.6];

export function sheetOf(layer: LayerKey, collection: any, features: Array<{ feature: any; index: number }>): Sheet {
  const things: Thing[] = [];
  for (const { feature, index } of features) {
    const shape = shapeOf(feature?.geometry);
    if (!shape) continue;
    const [w, n, e, s] = shape.box;
    things.push({
      key: `${layer}:${index}`,
      layer,
      index,
      properties: feature.properties || {},
      shape,
      mark: markOf(layer, feature.properties),
      size: Math.max(e - w, s - n),
      spot: spotOn(shape),
    });
  }
  things.sort((a, b) => b.size - a.size);
  const [z, pressed = z] = ORDER[layer] || [10];
  return { layer, collection, things, z, pressed, groups: null };
}

/** Spots smaller than this are drawn as a dot, so that they can still be seen and pressed. */
const DOT_BELOW = 6;
const seenChange = (layer: LayerKey) => layer === 'water-loss' || layer === 'new-water' || layer === 'ml-prob' || layer === 'pond-loss';

function groupsOf(sheet: Sheet, zoom: number) {
  const step = Math.round(zoom * 2) / 2;
  const least = seenChange(sheet.layer) ? DOT_BELOW / 2 ** (step - 10) : 0;
  if (sheet.groups?.least === least) return sheet.groups.list;
  const byLook = new Map<string, { mark: MapMark; path: Path2D; dots: Thing[] }>();
  for (const thing of sheet.things) {
    const { colour, mark, step: level } = thing.mark;
    const look = `${colour}|${mark}|${level}`;
    let group = byLook.get(look);
    if (!group) byLook.set(look, (group = { mark: thing.mark, path: new Path2D(), dots: [] }));
    if (thing.size < least && thing.shape.kind === 'area') group.dots.push(thing);
    else addToPath(group.path, thing.shape);
  }
  // higher levels on top
  const list = [...byLook.values()].sort((a, b) => (a.mark.step ?? -1) - (b.mark.step ?? -1));
  sheet.groups = { least, list };
  return list;
}

/** Shapes in flat units, stroked and filled in screen pixels. */
export function onScreen(path: Path2D, view: View): Path2D {
  const out = new Path2D();
  out.addPath(path, new DOMMatrix([view.k, 0, 0, view.k, view.tx, view.ty]));
  return out;
}

function stroke(ctx: CanvasRenderingContext2D, path: Path2D, colour: string, width: number, alpha = 1, dash: number[] = []) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.stroke(path);
}

function fill(ctx: CanvasRenderingContext2D, path: Path2D, colour: string | CanvasPattern, alpha: number) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.fill(path);
}

/** Draws a path the way the legend shows the mark. `bright`: the pointer is on it. */
function drawMark(ctx: CanvasRenderingContext2D, layer: LayerKey, mark: MapMark, path: Path2D, view: View, dpr: number, bright = false) {
  const { colour } = mark;
  const lift = bright ? 1.35 : 1;
  const close = Math.max(0, Math.min(1, (view.zoom - 11) / 3)); // 0 far out, 1 close up
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (mark.mark) {
    case 'hatch':
    case 'waves': {
      if (layer === 'osm-wetlands') {
        fill(ctx, path, colour, 0.16 * lift);
        fill(ctx, path, weave(ctx, 'reeds', colour, dpr, view.tx, view.ty), 0.62);
        stroke(ctx, path, DARK, 3, 0.45);
        stroke(ctx, path, colour, 1.4, 0.85);
        break;
      }
      fill(ctx, path, colour, (0.2 + 0.06 * (1 - close)) * lift);
      fill(ctx, path, weave(ctx, mark.mark, colour, dpr, view.tx, view.ty), 0.86);
      stroke(ctx, path, DARK, 3.4, 0.72);
      stroke(ctx, path, colour, bright ? 2.4 : 1.6);
      break;
    }
    case 'stripes':
      fill(ctx, path, colour, 0.14 * lift);
      fill(ctx, path, weave(ctx, 'stripes', colour, dpr, view.tx, view.ty), 0.5 + 0.09 * (mark.step ?? 1));
      if (bright) stroke(ctx, path, colour, 1.6);
      break;
    case 'fill':
      fill(ctx, path, colour, 0.3 * lift);
      stroke(ctx, path, DARK, 2.4, 0.5);
      stroke(ctx, path, colour, bright ? 2 : 1.1, 0.95);
      break;
    case 'ring':
      fill(ctx, path, colour, 0.34 * lift);
      stroke(ctx, path, DARK, 9, 0.55);
      stroke(ctx, path, colour, 7);
      stroke(ctx, path, DARK, 4.2, 0.9);
      stroke(ctx, path, colour, bright ? 2.4 : 1.6);
      break;
    case 'outline':
    case 'broken-line':
    case 'dashed': {
      const areaLayer = layer === 'microzones' || layer === 'cegis-hotspots' || layer === 'cegis-2026';
      const isLine = layer === 'bank-risk';
      const width = isLine ? LINE_WIDTH[mark.step ?? 0] : layer === 'admin-boundaries' ? 1.1 : layer === 'ml-prob' ? 1.7 : 2;
      if (areaLayer || layer === 'ml-prob' || layer === 'pond-loss') fill(ctx, path, colour, (layer === 'ml-prob' ? 0.13 : 0.08) * lift);
      if (layer !== 'admin-boundaries') stroke(ctx, path, DARK, width + 2.6, 0.7);
      stroke(ctx, path, colour, bright ? width + 0.8 : width, 1, mark.mark === 'outline' ? [] : isLine ? [9, 8] : [7, 6]);
      break;
    }
    case 'dot': {
      stroke(ctx, path, DARK, 6 + (mark.step ?? 0), 0.8, [0.01, 10]);
      stroke(ctx, path, colour, 3.4 + (mark.step ?? 0) * 0.9 + (bright ? 1.4 : 0), 1, [0.01, 10]);
      break;
    }
    default: {
      if (layer === 'admin-boundaries') {
        stroke(ctx, path, colour, 1.1);
        break;
      }
      const width = layer === 'bank-risk' ? LINE_WIDTH[mark.step ?? 0] : 2.4;
      stroke(ctx, path, DARK, width + 3, 0.8);
      stroke(ctx, path, colour, bright ? width + 1.2 : width);
    }
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

function drawDot(ctx: CanvasRenderingContext2D, colour: string, x: number, y: number, radius: number) {
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x, y, radius + 1.1, 0, Math.PI * 2);
  ctx.fillStyle = DARK;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
}

/** Far out the small spots would cover the river they lie in: they shrink, and below this zoom only the place shows. */
const dotRadius = (zoom: number) => Math.max(1.5, Math.min(2.7, 1.5 + (zoom - 10) * 0.45));
const CHANGES_FROM_ZOOM = 9;

export const showsAt = (layer: LayerKey, zoom: number) => zoom >= CHANGES_FROM_ZOOM || !(seenChange(layer) || layer === 'detail' || layer === 'high-vv');

export function drawSheet(ctx: CanvasRenderingContext2D, sheet: Sheet, view: View, dpr: number) {
  if (!sheet.things.length || !showsAt(sheet.layer, view.zoom)) return;
  for (const { mark, path, dots } of groupsOf(sheet, view.zoom)) {
    drawMark(ctx, sheet.layer, mark, onScreen(path, view), view, dpr);
    const radius = dotRadius(view.zoom);
    for (const thing of dots) {
      if (meets(thing.shape.box, view.box)) drawDot(ctx, mark.colour, thing.spot[0] * view.k + view.tx, thing.spot[1] * view.k + view.ty, radius);
    }
  }
}

/** One shape by itself: under the pointer, or picked. */
export function drawThing(ctx: CanvasRenderingContext2D, thing: Thing, view: View, dpr: number) {
  const x = thing.spot[0] * view.k + view.tx;
  const y = thing.spot[1] * view.k + view.ty;
  if (thing.shape.kind === 'area' && thing.size * view.k < DOT_BELOW) {
    drawDot(ctx, thing.mark.colour, x, y, dotRadius(view.zoom) + 1.4);
    return;
  }
  const path = new Path2D();
  addToPath(path, thing.shape);
  drawMark(ctx, thing.layer, thing.mark, onScreen(path, view), view, dpr, true);
}

/** The topmost shape under the pointer. `reach`: how many pixels beside a thin or small thing still count. */
export function thingAt(sheets: Sheet[], view: View, px: number, py: number, reach: number): Thing | null {
  const x = (px - view.tx) / view.k;
  const y = (py - view.ty) / view.k;
  const near = reach / view.k;
  const order = [...sheets].sort((a, b) => b.pressed - a.pressed);
  for (const sheet of order) {
    if (!showsAt(sheet.layer, view.zoom)) continue;
    let best: Thing | null = null;
    let least = near;
    // smallest first, so that a small spot inside a large one can be pressed
    for (let i = sheet.things.length - 1; i >= 0; i--) {
      const thing = sheet.things[i];
      const [w, n, e, s] = thing.shape.box;
      if (x < w - near || x > e + near || y < n - near || y > s + near) continue;
      if (thing.shape.kind === 'area') {
        if (isInside(thing.shape, x, y)) return thing;
        if (thing.size * view.k > 18) continue; // large enough to be hit exactly
      }
      const away = distanceTo(thing.shape, x, y);
      if (away < least) {
        least = away;
        best = thing;
      }
    }
    if (best) return best;
  }
  return null;
}

/** Calm highlight of the picked shape: a dark gap and a second, white outline around it. */
export function drawPicked(ctx: CanvasRenderingContext2D, thing: Thing, view: View, dpr: number) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (thing.shape.kind === 'area' && thing.size * view.k < DOT_BELOW) {
    const x = thing.spot[0] * view.k + view.tx;
    const y = thing.spot[1] * view.k + view.ty;
    ctx.beginPath();
    ctx.arc(x, y, dotRadius(view.zoom) + 5, 0, Math.PI * 2);
    ctx.strokeStyle = DARK;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = MAP_COLOURS.frame;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else {
    const path = new Path2D();
    addToPath(path, thing.shape);
    const shown = onScreen(path, view);
    const line = thing.shape.kind === 'line';
    stroke(ctx, shown, DARK, line ? 13 : 10, 0.7);
    stroke(ctx, shown, MAP_COLOURS.frame, line ? 10 : 7);
    stroke(ctx, shown, DARK, line ? 7 : 4.4);
  }
  drawThing(ctx, thing, view, dpr);
  ctx.restore();
}
