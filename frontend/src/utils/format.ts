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

export function formatHectares(val?: number | null): string {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return `${n.toLocaleString(undefined, { maximumFractionDigits: n >= 10 ? 1 : 2 })} ha`;
}

export function formatAreaMetric(metric?: AreaMetric | null): string {
  if (!metric || metric.area_hectares == null) return '—';
  const ha = Number(metric.area_hectares);
  const m2 = Number(metric.area_m2 ?? ha * 10000);
  const dec = Number(metric.area_decimal_estimate ?? m2 / 40.47);
  const katha = Number(metric.area_katha_estimate ?? m2 / 66.9);
  return `${ha.toLocaleString(undefined, { maximumFractionDigits: 3 })} ha · ${dec.toLocaleString(undefined, {
    maximumFractionDigits: 1,
  })} dec · ${katha.toLocaleString(undefined, { maximumFractionDigits: 1 })} katha`;
}

export function escapeHTML(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
  );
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
