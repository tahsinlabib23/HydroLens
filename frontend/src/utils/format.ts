import { say } from '../i18n/localise.ts';
import type { AreaMetric } from '../types/canalwatch';

export function dhakaIsoDate(value?: string | null, fallback = '—'): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return fallback;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const dateParts = (value?: string | null) => {
  const date = new Date(value || '');
  if (!Number.isFinite(date.getTime())) return null;
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(say('en-GB', 'bn-BD'), { timeZone: 'Asia/Dhaka', ...options }).format(date);
  return { dayMonth: `${part({ day: 'numeric' })} ${part({ month: say('short', 'long') as 'short' | 'long' })}`, year: part({ year: 'numeric' }) };
};

/** A date as people write it, "5 May 2026" or "৫ মে ২০২৬", in Bangladesh time. Empty when there is none. */
export function longDate(value?: string | null): string {
  const date = dateParts(value);
  return date ? `${date.dayMonth} ${date.year}` : '';
}

/** "5 May → 26 Dec 2026": the year is written once when both dates are in the same one. */
export function dateRange(before?: string | null, after?: string | null): string {
  const from = dateParts(before);
  const to = dateParts(after);
  if (!from || !to) return longDate(after) || longDate(before);
  return `${from.dayMonth}${from.year === to.year ? '' : ` ${from.year}`} → ${to.dayMonth} ${to.year}`;
}

/** Bangladesh date and time, e.g. 2026-12-24 15:30 */
export function bdDateTime(value?: string | null): string {
  const date = new Date(value || '');
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('sv-SE', { timeZone: 'Asia/Dhaka', dateStyle: 'short', timeStyle: 'short' });
}

export function formatHectares(val?: number | null): string {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return `${n.toLocaleString('en-US', { maximumFractionDigits: n >= 10 ? 1 : 2 })} ha`;
}

export function formatAreaMetric(metric?: AreaMetric | null): string {
  if (!metric || metric.area_hectares == null) return '—';
  const ha = Number(metric.area_hectares);
  const m2 = Number(metric.area_m2 ?? ha * 10000);
  const dec = Number(metric.area_decimal_estimate ?? m2 / 40.47);
  const katha = Number(metric.area_katha_estimate ?? m2 / 66.9);
  // no more digits than a picture of 10 m dots can tell
  const digits = (value: number, most: number) => value.toLocaleString('en-US', { maximumFractionDigits: value >= 10 ? Math.max(0, most - 1) : most });
  return `${digits(ha, 2)} ha · ${digits(dec, 1)} dec · ${digits(katha, 1)} katha`;
}

export function liveFeatureRole(feature: any): string {
  const props = feature?.properties || {};
  if (props.feature_role) return String(props.feature_role);
  const cls = String(props.class || '');
  if (cls === 'possible_water_to_land_change' || cls === 'possible_new_water_extent') return 'candidate_parent';
  if (cls === 'possible_high_vv_structure_backscatter_change') return 'proxy_overlay';
  return 'candidate_subclass';
}

export function featureBboxCenter(feature: any): { lat: number; lng: number; bboxAreaDeg2: number } | null {
  const geom = feature?.geometry;
  if (!geom?.coordinates) return null;
  let minLng = Infinity,
    maxLng = -Infinity,
    minLat = Infinity,
    maxLat = -Infinity;
  const visit = (coords: any) => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      if (coords[0] < minLng) minLng = coords[0];
      if (coords[0] > maxLng) maxLng = coords[0];
      if (coords[1] < minLat) minLat = coords[1];
      if (coords[1] > maxLat) maxLat = coords[1];
      return;
    }
    for (const c of coords) visit(c);
  };
  visit(geom.coordinates);
  if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) return null;
  return {
    lat: (minLat + maxLat) / 2,
    lng: (minLng + maxLng) / 2,
    bboxAreaDeg2: Math.max(0, (maxLng - minLng) * (maxLat - minLat)),
  };
}

/** The pond layer with its weaker ("possible") warnings left out, and how many of each there are. */
export function strongPondWarnings(layer: any): { layer: any; strong: number; weaker: number } {
  const all: any[] = layer?.features || [];
  const kept = all.filter((f) => f.properties?.tier !== 'possible'); // a layer made before tiers existed stays whole
  return { layer: layer && { ...layer, features: kept }, strong: kept.length, weaker: all.length - kept.length };
}

/** A point well inside the shape, for labels and coordinates. The middle of a curved shape's box can lie outside it. */
export function featureInsidePoint(feature: any): { lat: number; lng: number } | null {
  const geom = feature?.geometry;
  const box = featureBboxCenter(feature);
  if (!box || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return box && { lat: box.lat, lng: box.lng };
  const rings: number[][][] = geom.type === 'Polygon' ? geom.coordinates : geom.coordinates.flat();
  const squash = Math.cos((box.lat * Math.PI) / 180); // a degree of longitude is shorter than one of latitude
  const edges: number[][] = [];
  let south = Infinity;
  let north = -Infinity;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i += 1) edges.push([ring[i - 1][0] * squash, ring[i - 1][1], ring[i][0] * squash, ring[i][1]]);
    for (const [, lat] of ring) {
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  // Cut the shape along 40 lines; of the middles of the parts inside it, take the one farthest from any edge.
  let best: { lat: number; lng: number } | null = null;
  let bestGap = -1;
  for (let row = 0; row < 40; row += 1) {
    const y = south + ((row + 0.5) / 40) * (north - south);
    const cuts = edges
      .filter(([, y1, , y2]) => y1 > y !== y2 > y)
      .map(([x1, y1, x2, y2]) => x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
      .sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i += 2) {
      const x = (cuts[i - 1] + cuts[i]) / 2;
      let gap = Infinity;
      for (const [x1, y1, x2, y2] of edges) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
        gap = Math.min(gap, (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2);
        if (gap <= bestGap) break;
      }
      if (gap > bestGap) {
        bestGap = gap;
        best = { lat: y, lng: x / squash };
      }
    }
  }
  return best || { lat: box.lat, lng: box.lng };
}

export function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Latin digits to Bangla digits. */
export function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
}

/** Date of a comparison's newer picture, for sorting. The short list has `after_datetime`, the full record `after.datetime`. */
export function pictureDate(a: { after?: { datetime?: string }; after_datetime?: string | null; created_at: string }): string {
  return String(a.after?.datetime || a.after_datetime || a.created_at);
}
