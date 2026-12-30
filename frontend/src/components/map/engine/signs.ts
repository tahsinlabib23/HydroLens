import type { ObservationItem, RegionItem } from '../../../types/canalwatch';
import { MAP_COLOURS } from '../layerCatalog.ts';
import { flatX, flatY, type View } from './geo.ts';
import { FONT, isFree, textWidth, type Look, type Taken } from './names.ts';
import type { Thing } from './sheets.ts';

/** Places, reports, the frame of the open place and the labels of the largest changes. */
const DARK = 'rgba(3, 14, 15, 0.86)';
const LINE = 'rgba(255, 255, 255, 0.2)';

export interface PlaceSign {
  region: RegionItem;
  name: string;
  x: number;
  y: number;
}

export interface ReportSign {
  report: ObservationItem;
  x: number;
  y: number;
}

export const placeSigns = (places: Array<{ region: RegionItem; label: string }>): PlaceSign[] =>
  places
    .filter(({ region }) => Array.isArray(region.center) && region.center.every(Number.isFinite))
    .map(({ region, label }) => ({ region, name: label.split(' · ')[0].trim(), x: flatX(region.center[1]), y: flatY(region.center[0]) }));

export const reportSigns = (reports: ObservationItem[]): ReportSign[] =>
  reports.flatMap((report) => {
    const point = report.geometry_json as any;
    const [lng, lat] = point?.type === 'Point' && Array.isArray(point.coordinates) ? point.coordinates.map(Number) : [];
    return Number.isFinite(lng) && Number.isFinite(lat) ? [{ report, x: flatX(lng), y: flatY(lat) }] : [];
  });

const PLACE: Look = { size: 12.5, weight: 700, colour: '#ffffff' };

export function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, look: Look = PLACE, ground = DARK, edge = LINE) {
  const width = textWidth(text, look) + 20;
  const height = look.size + 12;
  ctx.beginPath();
  ctx.roundRect(x, y - height / 2, width, height, height / 2);
  ctx.fillStyle = ground;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = edge;
  ctx.stroke();
  ctx.font = `${look.weight} ${look.size}px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = look.colour;
  ctx.fillText(text, x + 10, y + 0.5);
  return width;
}

export interface PlacedSign extends PlaceSign {
  /** where the label goes beside the dot; null when there is no room for it */
  label: { dx: number; dy: number } | null;
  open: boolean;
  /** belongs to the module that is open */
  own: boolean;
}

/** The open place first, then those of the open module: their labels get the room. */
export function placeLabelsOf(signs: PlaceSign[], view: View, openId: string | null, module: string, taken: Taken): PlacedSign[] {
  const rank = (s: PlaceSign) => (s.region.id === openId ? 0 : s.region.module === module ? 1 : 2);
  return [...signs]
    .sort((a, b) => rank(a) - rank(b))
    .map((sign) => {
      const x = sign.x * view.k + view.tx;
      const y = sign.y * view.k + view.ty;
      const placed: PlacedSign = { ...sign, label: null, open: sign.region.id === openId, own: sign.region.module === module };
      if (x < -20 || y < -20 || x > view.width + 20 || y > view.height + 20) return placed;
      taken.push([x - 11, y - 11, x + 11, y + 11]);
      const width = textWidth(sign.name, PLACE) + 20;
      for (const [dx, dy] of [[-width / 2, -28], [16, 0], [-width - 16, 0], [-width / 2, 28], [14, -22], [-width - 14, -22], [14, 22], [-width - 14, 22]]) {
        const box: Taken[number] = [x + dx - 3, y + dy - 14, x + dx + width + 3, y + dy + 14];
        const others = taken.filter((t) => !(t[0] === x - 11 && t[1] === y - 11));
        if (box[0] < 6 || box[2] > view.width - 6 || !isFree(others, ...box)) continue;
        taken.push(box);
        placed.label = { dx, dy };
        break;
      }
      return placed;
    });
}

export function drawPlaces(ctx: CanvasRenderingContext2D, signs: PlacedSign[], view: View, pointed: string | null) {
  // the open place last, on top of its neighbours
  for (let i = signs.length - 1; i >= 0; i--) {
    const sign = signs[i];
    const x = sign.x * view.k + view.tx;
    const y = sign.y * view.k + view.ty;
    if (x < -160 || y < -40 || x > view.width + 160 || y > view.height + 40) continue;
    const bright = sign.region.id === pointed;
    const radius = (sign.own ? 7 : 5) + (sign.open || bright ? 1.5 : 0);
    ctx.beginPath();
    ctx.arc(x, y, radius + 3.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(3, 14, 15, 0.5)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = sign.own ? MAP_COLOURS.place : '#12292b';
    ctx.fill();
    ctx.lineWidth = sign.own ? 2.2 : 2;
    ctx.strokeStyle = sign.own ? '#ffffff' : MAP_COLOURS.place;
    ctx.stroke();
    const at = sign.label || (bright ? { dx: 16, dy: 0 } : null);
    if (at) pill(ctx, sign.name, x + at.dx, y + at.dy, sign.own || bright ? PLACE : { ...PLACE, colour: '#b9cbc7', weight: 600 }, bright ? '#0e3338' : DARK, sign.open ? 'rgba(245, 166, 35, 0.75)' : LINE);
  }
}

export function placeAt(signs: PlacedSign[], view: View, px: number, py: number): PlaceSign | null {
  for (const sign of signs) {
    const x = px - (sign.x * view.k + view.tx);
    const y = py - (sign.y * view.k + view.ty);
    if (Math.hypot(x, y) <= 15) return sign;
    if (sign.label && x > sign.label.dx && x < sign.label.dx + textWidth(sign.name, PLACE) + 20 && Math.abs(y - sign.label.dy) < 14) return sign;
  }
  return null;
}

/** A small drop with its tip on the spot. Filled once an official has checked the report. */
export function drawReport(ctx: CanvasRenderingContext2D, x: number, y: number, checked: boolean, bright = false) {
  const r = bright ? 8 : 6.6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - r * 0.5, y - r * 0.9, x - r, y - r * 1.2, x - r, y - r * 2);
  ctx.arc(x, y - r * 2, r, Math.PI, 0);
  ctx.bezierCurveTo(x + r, y - r * 1.2, x + r * 0.5, y - r * 0.9, x, y);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4.6;
  ctx.strokeStyle = DARK;
  ctx.stroke();
  ctx.fillStyle = checked ? MAP_COLOURS.report : 'rgba(8, 30, 32, 0.9)';
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = MAP_COLOURS.report;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - r * 2, 2, 0, Math.PI * 2);
  ctx.fillStyle = checked ? '#1b2a22' : MAP_COLOURS.report;
  ctx.fill();
}

export function reportAt(signs: ReportSign[], view: View, px: number, py: number): ReportSign | null {
  for (let i = signs.length - 1; i >= 0; i--) {
    const x = px - (signs[i].x * view.k + view.tx);
    const y = py - (signs[i].y * view.k + view.ty);
    if (Math.abs(x) <= 12 && y <= 5 && y >= -25) return signs[i];
  }
  return null;
}

/** The watched area: four corners, as in a viewfinder. */
export function drawArea(ctx: CanvasRenderingContext2D, box: [number, number, number, number], view: View) {
  const [l, t, r, b] = [box[0] * view.k + view.tx, box[1] * view.k + view.ty, box[2] * view.k + view.tx, box[3] * view.k + view.ty];
  const arm = Math.max(5, Math.min(26, (r - l) * 0.14, (b - t) * 0.14));
  if (r - l < 14) return;
  const path = new Path2D();
  for (const [x, y, sx, sy] of [[l, t, 1, 1], [r, t, -1, 1], [r, b, -1, -1], [l, b, 1, -1]]) {
    path.moveTo(x + arm * sx, y);
    path.lineTo(x, y);
    path.lineTo(x, y + arm * sy);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = DARK;
  ctx.lineWidth = 5;
  ctx.globalAlpha = 0.6;
  ctx.stroke(path);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = MAP_COLOURS.frame;
  ctx.lineWidth = 2;
  ctx.stroke(path);
}

export interface Flag {
  thing: Thing;
  number: string;
  text: string;
  dx: number;
  dy: number;
  width: number;
}

const FLAG: Look = { size: 12.5, weight: 700, colour: '#ffffff' };

/** Labels of the largest changes, above their shape, where there is room. */
export function flagsOf(tops: Array<{ thing: Thing; number: string; text: string }>, view: View, taken: Taken): Flag[] {
  return tops.flatMap(({ thing, number, text }) => {
    const x = thing.spot[0] * view.k + view.tx;
    const y = thing.spot[1] * view.k + view.ty;
    if (x < 0 || y < 0 || x > view.width || y > view.height) return [];
    const width = 26 + (text ? textWidth(text, FLAG) + 8 : 0);
    const up = Math.min(60, y - (thing.shape.box[1] * view.k + view.ty)) + 16;
    const down = Math.min(60, thing.shape.box[3] * view.k + view.ty - y) + 16;
    for (const [dx, dy] of [[-13, -up], [-13, down], [-width - 14, 0], [14, 0], [-width / 2, -up - 20], [-width / 2, down + 20]]) {
      const box: Taken[number] = [x + dx - 2, y + dy - 13, x + dx + width + 2, y + dy + 13];
      if (box[0] < 8 || box[2] > view.width - 8 || !isFree(taken, ...box)) continue;
      taken.push(box);
      return [{ thing, number, text, dx, dy, width }];
    }
    return [];
  });
}

export function drawFlags(ctx: CanvasRenderingContext2D, flags: Flag[], view: View, pointed: string | null) {
  for (const { thing, number, text, dx, dy } of flags) {
    const x = thing.spot[0] * view.k + view.tx + dx;
    const y = thing.spot[1] * view.k + view.ty + dy;
    const bright = thing.key === pointed;
    ctx.beginPath();
    ctx.arc(x + 13, y, bright ? 12 : 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(3, 14, 15, 0.6)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + 13, y, bright ? 10.5 : 9.5, 0, Math.PI * 2);
    ctx.fillStyle = MAP_COLOURS.loss;
    ctx.fill();
    ctx.font = `800 11.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#24060a';
    ctx.fillText(number, x + 13, y + 0.5);
    if (!text) continue;
    ctx.textAlign = 'left';
    ctx.font = `${FLAG.weight} ${FLAG.size}px ${FONT}`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = 'rgba(3, 14, 15, 0.85)';
    ctx.strokeText(text, x + 28, y + 0.5);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x + 28, y + 0.5);
  }
}

export function flagAt(flags: Flag[], view: View, px: number, py: number): Thing | null {
  for (const { thing, dx, dy, width } of flags) {
    const x = px - (thing.spot[0] * view.k + view.tx + dx);
    const y = py - (thing.spot[1] * view.k + view.ty + dy);
    if (x >= 0 && x <= width && Math.abs(y) <= 14) return thing;
  }
  return null;
}
