import type { View } from './geo.ts';
import { flatX, flatY } from './geo.ts';

/** Names on the map: our own list of towns and villages, the big rivers, and the names along rivers and canals. */
export const FONT = "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Noto Sans Bengali Variable', 'Noto Sans Bengali', system-ui, sans-serif";

export interface Look {
  size: number;
  weight: number;
  colour: string;
  italic?: boolean;
  /** letters set wide apart, for large regions */
  wide?: boolean;
}

const HALO = 'rgba(3, 14, 15, 0.82)';
const PAD = 5;

/** Written once with their dark halo and then only copied: drawing 80 outlined names in every frame is slow. */
const sprites = new Map<string, HTMLCanvasElement>();
export const forgetNames = () => sprites.clear();

let ruler: CanvasRenderingContext2D | null = null;
const fontOf = (look: Look) => `${look.italic ? 'italic ' : ''}${look.weight} ${look.size}px ${FONT}`;

export function textWidth(text: string, look: Look): number {
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = fontOf(look);
  if ('letterSpacing' in ruler) ruler.letterSpacing = look.wide ? '2px' : '0px';
  return ruler.measureText(text).width;
}

function sprite(text: string, look: Look, dpr: number): HTMLCanvasElement {
  const key = `${text}|${fontOf(look)}|${look.colour}|${dpr}`;
  let canvas = sprites.get(key);
  if (canvas) return canvas;
  if (sprites.size > 900) sprites.clear();
  canvas = document.createElement('canvas');
  const width = Math.ceil(textWidth(text, look)) + PAD * 2;
  const height = Math.ceil(look.size * 1.9);
  canvas.width = Math.ceil(width * dpr);
  canvas.height = Math.ceil(height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.font = fontOf(look);
  if (look.wide && 'letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 3.4;
  ctx.strokeText(text, PAD, height / 2);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = 5 * dpr;
  ctx.fillStyle = look.colour;
  ctx.fillText(text, PAD, height / 2);
  sprites.set(key, canvas);
  return canvas;
}

export interface Placed {
  text: string;
  look: Look;
  /** where the middle of the text (or its dot) is, in flat units */
  x: number;
  y: number;
  /** moved by this many pixels */
  dx: number;
  dy: number;
  turn: number;
  dot: boolean;
}

export type Taken = Array<[left: number, top: number, right: number, bottom: number]>;
export const isFree = (taken: Taken, l: number, t: number, r: number, b: number) => !taken.some((o) => l < o[2] && r > o[0] && t < o[3] && b > o[1]);

const TOWN: Record<string, Look> = {
  division: { size: 14, weight: 700, colour: '#ffffff', wide: true },
  city: { size: 13.5, weight: 700, colour: '#ffffff' },
  district: { size: 13, weight: 600, colour: '#eef6f3' },
  upazila: { size: 12.5, weight: 600, colour: '#e2eeea' },
  town: { size: 12.5, weight: 600, colour: '#e8f2ee' },
  union: { size: 12, weight: 500, colour: '#d2e0db' },
  suburb: { size: 12, weight: 500, colour: '#d2e0db' },
  village: { size: 12, weight: 500, colour: '#c6d6d1' },
};
const DOTTED = new Set(['city', 'town', 'village']);
const WATER: Look = { size: 13.5, weight: 600, colour: '#9ff0ee', italic: true };
const SMALL_WATER: Look = { size: 12, weight: 600, colour: '#9ff0ee', italic: true };
const SEA: Look = { size: 16, weight: 600, colour: 'rgba(159, 240, 238, 0.75)', italic: true, wide: true };
const SAME_NAME = 280; // pixels: an upazila, its town and its union often share a name
const MOST = 46;

export interface NamedLine {
  name: string;
  points: Float32Array;
  /** wide water: the name goes on it, not beside it */
  broad: boolean;
  rank: number;
}

interface NamesQuestion {
  view: View;
  places: any[];
  bigNames: any[];
  lines: NamedLine[];
  textOf: (item: any) => string;
  tier: (kind: string) => boolean;
  /** boxes other things already need */
  taken: Taken;
  /** where the free part of the map ends: the dock covers the rest */
  bottom: number;
  /** names that stand on the map already, and where on the screen */
  said: Array<[text: string, x: number, y: number]>;
}

/** The straightest stretch of a line that is long enough for its name, or null. */
function stretchFor(points: Float32Array, view: View, width: number, bottom: number) {
  const { k, tx, ty } = view;
  let best: { x: number; y: number; turn: number } | null = null;
  let straightest = 0.94;
  const n = points.length / 2;
  const px = (i: number) => points[i * 2] * k + tx;
  const py = (i: number) => points[i * 2 + 1] * k + ty;
  let j = 0;
  let along = 0;
  for (let i = 0; i < n - 1; i++) {
    if (j < i) {
      j = i;
      along = 0;
    }
    while (j < n - 1 && along < width) {
      along += Math.hypot(px(j + 1) - px(j), py(j + 1) - py(j));
      j++;
    }
    if (along < width) break;
    const [ax, ay, bx, by] = [px(i), py(i), px(j), py(j)];
    const x = (ax + bx) / 2;
    const y = (ay + by) / 2;
    if (x > 60 && x < view.width - 60 && y > 40 && y < bottom - 12) {
      const middle = 1 - (Math.abs(x / view.width - 0.5) + Math.abs(y / view.height - 0.5)) * 0.05;
      const straight = (Math.hypot(bx - ax, by - ay) / along) * middle;
      if (straight > straightest) {
        straightest = straight;
        let turn = Math.atan2(by - ay, bx - ax);
        if (turn > Math.PI / 2) turn -= Math.PI;
        if (turn < -Math.PI / 2) turn += Math.PI;
        best = { x, y, turn };
      }
    }
    along -= Math.hypot(px(i + 1) - px(i), py(i + 1) - py(i));
  }
  return best;
}

/** Decides which names fit. Done when the map has come to rest; while it moves, the same names move with it. */
export function placeNames({ view, places, bigNames, lines, textOf, tier, taken, bottom, said }: NamesQuestion): Placed[] {
  const out: Placed[] = [];
  const repeated = (text: string, x: number, y: number, within = SAME_NAME) => said.some((s) => s[0] === text && Math.abs(s[1] - x) < within && Math.abs(s[2] - y) < within);
  const put = (text: string, look: Look, x: number, y: number, dot = false): boolean => {
    const px = x * view.k + view.tx;
    const py = y * view.k + view.ty;
    if (px < 24 || px > view.width - 24 || py < 18 || py > view.height - 24 || repeated(text, px, py)) return false;
    const half = textWidth(text, look) / 2 + 6;
    const dy = dot ? -11 : 0;
    const high = look.size * 0.8;
    const box: Taken[number] = [px - half, py + dy - high, px + half, py + (dot ? 5 : high)];
    const air = look.weight < 600 ? 13 : 3; // villages and quarters stand wider apart
    if (!isFree(taken, box[0] - air, box[1] - air, box[2] + air, box[3] + air)) return false;
    taken.push(box);
    said.push([text, px, py]);
    out.push({ text, look, x, y, dx: 0, dy, turn: 0, dot });
    return true;
  };

  for (const item of bigNames) {
    if (item.kind !== 'sea' && item.kind !== 'river') continue;
    if (item.kind === 'sea' && view.zoom >= 10.5) continue;
    if (item.kind === 'river' && view.zoom >= 11.5) continue; // closer in the names follow the lines
    put(textOf(item), item.kind === 'sea' ? SEA : WATER, flatX(item.lon), flatY(item.lat));
  }

  let named = 0;
  for (const line of [...lines].sort((a, b) => b.rank - a.rank)) {
    if (named >= 16) break;
    const look = line.broad ? WATER : SMALL_WATER;
    const width = textWidth(line.name, look) + 16;
    const spot = stretchFor(line.points, view, width, bottom);
    if (!spot || repeated(line.name, spot.x, spot.y, 520)) continue;
    const away = line.broad ? 0 : look.size * 0.95;
    const x = spot.x + Math.sin(spot.turn) * away;
    const y = spot.y - Math.cos(spot.turn) * away;
    const halfWide = (Math.abs(Math.cos(spot.turn)) * width) / 2 + 8;
    const halfHigh = (Math.abs(Math.sin(spot.turn)) * width) / 2 + 8;
    const box: Taken[number] = [x - halfWide, y - halfHigh, x + halfWide, y + halfHigh];
    if (!isFree(taken, ...box)) continue;
    taken.push(box);
    said.push([line.name, spot.x, spot.y]);
    out.push({ text: line.name, look, x: (spot.x - view.tx) / view.k, y: (spot.y - view.ty) / view.k, dx: x - spot.x, dy: y - spot.y, turn: spot.turn, dot: false });
    named++;
  }

  // close in, an upazila's name belongs at its town or union, not at the upazila's middle (often in a river)
  const order = view.zoom >= 11.2 ? [...places.filter((p) => p.kind !== 'upazila'), ...places.filter((p) => p.kind === 'upazila')] : places;
  let count = 0;
  for (const item of order) {
    if (count >= MOST) break;
    const look = TOWN[item.kind];
    if (!look || !tier(item.kind)) continue;
    const x = flatX(item.lon);
    const y = flatY(item.lat);
    if (x < view.box[0] || x > view.box[2] || y < view.box[1] || y > view.box[3]) continue;
    const text = textOf(item);
    if (text && put(text, look, x, y, DOTTED.has(item.kind))) count++;
  }
  return out;
}

export function drawNames(ctx: CanvasRenderingContext2D, names: Placed[], view: View, dpr: number) {
  for (const name of names) {
    const x = name.x * view.k + view.tx;
    const y = name.y * view.k + view.ty;
    if (x < -120 || y < -60 || x > view.width + 120 || y > view.height + 60) continue;
    if (name.dot) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = name.look.colour;
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fill();
    }
    const image = sprite(name.text, name.look, dpr);
    const w = image.width / dpr;
    const h = image.height / dpr;
    if (name.turn) {
      ctx.save();
      ctx.translate(x + name.dx, y + name.dy);
      ctx.rotate(name.turn);
      ctx.drawImage(image, -w / 2, -h / 2, w, h);
      ctx.restore();
    } else ctx.drawImage(image, Math.round((x + name.dx - w / 2) * dpr) / dpr, Math.round((y + name.dy - h / 2) * dpr) / dpr, w, h);
  }
}
