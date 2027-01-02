import { localise, say } from '../../../i18n/localise.ts';
import { horizonName } from '../../hydrology/outlook/words.ts';
import { monthYear } from '../../hydrology/words.ts';
import type { MapDrawings, MapDrawMode } from '../../../state/useMapDrawing';
import type { ScanAnywhereTarget } from '../../../state/useScanAnywhere';
import { flatX, flatY, type View } from './geo.ts';
import type { Look } from './names.ts';
import { drawReport, pill } from './signs.ts';

/** What a person has put on the map: bank line, blocked canal, watch zone, place of a report, the square to check. */
export interface Drawn {
  drawings: MapDrawings;
  drawMode: MapDrawMode;
  reportPoint: [number, number] | null;
  scan: ScanAnywhereTarget | null;
  /** the place of a list on another page, until the map is pressed */
  goal?: GeoJSON.Geometry | null;
}

const AMBER = '#f5a623';
const PALE = '#ffd27a';
const DARK = 'rgba(3, 14, 15, 0.8)';
const SMALL: Look = { size: 12, weight: 700, colour: '#ffffff' };

/** A spot that says something when the pointer is on it. */
interface Told {
  x: number;
  y: number;
  text: string;
}

export function drawDrawn(ctx: CanvasRenderingContext2D, { drawings, reportPoint, scan, goal }: Drawn, view: View): Told[] {
  const told: Told[] = [];
  const at = ([lng, lat]: number[]): [number, number] => [flatX(lng) * view.k + view.tx, flatY(lat) * view.k + view.ty];
  const line = (points: number[][], width: number, colour: string, dash: number[] = [], closed = false) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (closed) ctx.closePath();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    ctx.strokeStyle = DARK;
    ctx.lineWidth = width + 3;
    ctx.stroke();
    ctx.setLineDash(dash);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const handle = (x: number, y: number, text: string, fill = AMBER, number = '') => {
    ctx.beginPath();
    ctx.arc(x, y, number ? 10 : 7.5, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    if (number) {
      ctx.font = `800 11.5px ${"'Plus Jakarta Sans Variable', 'Noto Sans Bengali', sans-serif"}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1d1204';
      ctx.fillText(number, x, y + 0.5);
    }
    told.push({ x, y, text });
  };

  // ---- the place that was chosen in a list
  const parts = goal?.type === 'Polygon' ? [goal.coordinates] : goal?.type === 'MultiPolygon' ? goal.coordinates : [];
  parts.forEach((rings) => rings.forEach((ring) => line(ring.map(at), 2.4, PALE, [8, 6], true)));

  // ---- a line from the water to the land, and where the bank may be later
  const { coords, horizons } = drawings.transect;
  if (coords.length) {
    const points = coords.map(at);
    const [a, b] = points;
    if (b) {
      line(points, 3, AMBER, [8, 7]);
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const metre = (view.k * 262144) / (40_075_016.686 * Math.cos((coords[0][1] * Math.PI) / 180));
      (horizons || []).forEach((h: any, i: number) => {
        const spot = h?.predicted_coordinate_wgs84;
        if (!Array.isArray(spot) || spot.length !== 2 || !spot.every(Number.isFinite)) return;
        const [x, y] = at(spot);
        const low = (Number(h.lower_m) - Number(h.predicted_shift_m)) * metre;
        const high = (Number(h.upper_m) - Number(h.predicted_shift_m)) * metre;
        // the wide pale band: between the least and the most that is expected
        if (Number.isFinite(low) && Number.isFinite(high)) {
          ctx.globalAlpha = 0.34;
          ctx.strokeStyle = PALE;
          ctx.lineCap = 'butt';
          ctx.lineWidth = 16;
          ctx.beginPath();
          ctx.moveTo(x + ux * low, y + uy * low);
          ctx.lineTo(x + ux * high, y + uy * high);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        line([[x - uy * 17, y + ux * 17], [x + uy * 17, y - ux * 17]], 2.6, PALE);
        const shift = Number(h.predicted_shift_m);
        const when = localise(h.horizon_due ? monthYear(h.horizon_due) : horizonName({ label: String(h.horizon_label) }));
        const text = `${when}: ${localise(`${shift.toFixed(0)} m`)}`;
        pill(ctx, text, x - uy * (i % 2 ? -26 : 26) + (uy * (i % 2 ? -1 : 1) > 0 ? -110 : 0), y + ux * (i % 2 ? -26 : 26), SMALL);
        const [from, to] = [Number(h.lower_m).toFixed(1), Number(h.upper_m).toFixed(1)];
        told.push({ x, y, text: say(`${when} forecast: ${shift.toFixed(1)} m (${from} to ${to} m)`, `${when} পূর্বাভাস: ${localise(`${shift.toFixed(1)} m`)} (${localise(from)} থেকে ${localise(`${to} m`)})`) });
      });
      handle(b[0], b[1], say('End on the land', 'মাটির দিকের মাথা'));
    }
    handle(a[0], a[1], say('Start in the water', 'পানির দিকের মাথা'), '#53d5dc');
  }

  // ---- a canal that is thought of as blocked
  const { coord, result } = drawings.scenario;
  const piece = result?.nearest_mapped_segment?.coordinates_wgs84;
  if (Array.isArray(piece) && piece.length >= 2) line(piece.map(at), 5, '#ff9d4d', [2, 9]);
  if (coord) {
    const [x, y] = at(coord);
    handle(x, y, say('Where the canal is blocked in this trial', 'এই পরীক্ষায় খাল যেখানে আটকানো'));
    ctx.strokeStyle = '#1d1204';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 3, y - 3);
    ctx.lineTo(x + 3, y + 3);
    ctx.moveTo(x + 3, y - 3);
    ctx.lineTo(x - 3, y + 3);
    ctx.stroke();
  }

  // ---- corners of a watch zone
  const corners = drawings.microzone.map(at);
  if (corners.length > 2) {
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 166, 35, 0.16)';
    ctx.fill();
  }
  if (corners.length > 1) line(corners, 2.2, AMBER, [7, 6], corners.length > 2);
  corners.forEach(([x, y], i) => handle(x, y, say(`Corner ${i + 1}`, `কোণ ${localise(i + 1)}`), AMBER, String(localise(i + 1))));

  // ---- where the report is about
  if (reportPoint) {
    const [x, y] = at(reportPoint);
    drawReport(ctx, x, y, false, true);
    told.push({ x, y: y - 14, text: say('The place of your report', 'আপনার রিপোর্টের জায়গা') });
  }

  // ---- the square that is to be checked
  if (scan) {
    const [west, south, east, north] = scan.bbox;
    const [l, t] = at([west, north]);
    const [r, b] = at([east, south]);
    ctx.fillStyle = 'rgba(245, 166, 35, 0.09)';
    ctx.fillRect(l, t, r - l, b - t);
    line([[l, t], [r, t], [r, b], [l, b]], 2, AMBER, [9, 7], true);
    const [x, y] = at([scan.lon, scan.lat]);
    const name = say(scan.suggested_label, scan.suggested_label_bn || scan.suggested_label);
    if (r - l > 60 && name) pill(ctx, name, l + 10, t + 20, SMALL);
    handle(x, y, say(`Area to check: ${name}`, `যে এলাকা দেখা হবে: ${name}`));
  }
  return told;
}
