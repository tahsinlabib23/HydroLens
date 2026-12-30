import { featureBboxCenter, featureInsidePoint, liveFeatureRole } from '../../../utils/format.ts';

export type SpotKind = 'loss' | 'gain';

export interface Spot {
  /** number of the shape in the check's own list: the server knows the spot by it */
  index: number;
  kind: SpotKind;
  areaM2: number | null;
  lat: number;
  lng: number;
  /** width of the ground that shows the whole spot with some land around it */
  metres: number;
  feature: GeoJSON.Feature;
}

const KIND_OF: Record<string, SpotKind> = { possible_water_to_land_change: 'loss', possible_new_water_extent: 'gain' };
/** Enough ground around a small spot to recognise the bank, a road or a field. */
const LEAST_METRES = 420;

const number = (value: unknown): number | null => (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);

const areaOf = (p: any): number | null => number(p.area_m2) ?? (number(p.area_hectares) === null ? null : Number(p.area_hectares) * 10_000);

function widthOf(feature: GeoJSON.Feature, lat: number): number {
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  const visit = (c: any): void => {
    if (typeof c?.[0] === 'number') {
      west = Math.min(west, c[0]);
      east = Math.max(east, c[0]);
      south = Math.min(south, c[1]);
      north = Math.max(north, c[1]);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  visit((feature.geometry as any)?.coordinates);
  const across = (east - west) * 111_320 * Math.cos((lat * Math.PI) / 180);
  return Math.max(LEAST_METRES, 1.7 * Math.max(across, (north - south) * 110_570) || 0);
}

/** The marked spots of a check, sorted by size. Only whole spots count: their parts (plants, bare ground) are left out. */
export function spotsOf(shapes: GeoJSON.FeatureCollection | null, kind: SpotKind | 'all', largestFirst = true): Spot[] {
  const found = (shapes?.features || []).flatMap((feature, index) => {
    const of = KIND_OF[String((feature.properties as any)?.class)];
    if (!of || liveFeatureRole(feature) !== 'candidate_parent' || (kind !== 'all' && kind !== of)) return [];
    const box = featureBboxCenter(feature);
    if (!box) return [];
    const areaM2 = areaOf(feature.properties);
    return [{ index, kind: of, areaM2, feature, lat: box.lat, lng: box.lng, size: areaM2 ?? box.bboxAreaDeg2 * 1.1e10 }];
  });
  found.sort((a, b) => (largestFirst ? b.size - a.size : a.size - b.size));
  return found.map(({ size: _, ...spot }) => ({ ...spot, metres: widthOf(spot.feature, spot.lat) }));
}

/** The point to fly to lies inside the shape. It takes some counting, so it is worked out only for the rows on screen. */
export const insideOf = (spot: Spot) => featureInsidePoint(spot.feature) || { lat: spot.lat, lng: spot.lng };

/** The outline of a spot in a picture `metres` wide with the spot's middle at (50, 50), as an SVG path. */
export function outlineOf(spot: Spot, metres: number): string {
  const geometry = spot.feature.geometry as any;
  const shapes: number[][][][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  const east = (111_320 * Math.cos((spot.lat * Math.PI) / 180) * 100) / metres;
  const north = (110_570 * 100) / metres;
  return shapes
    .flat()
    .map((ring) => `M${ring.map(([lng, lat]) => `${(50 + (lng - spot.lng) * east).toFixed(1)} ${(50 - (lat - spot.lat) * north).toFixed(1)}`).join('L')}Z`)
    .join('');
}
