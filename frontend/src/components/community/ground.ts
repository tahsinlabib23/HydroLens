import type { LngLat } from '../../state/useMapDrawing.ts';

const EQUATOR_M = 40_075_016.686;
const rad = (degrees: number) => (degrees * Math.PI) / 180;
const north = (lat: number) => Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2)) / (2 * Math.PI);

/** A picture of the ground: its middle and how many metres it is wide. */
export interface View {
  centre: [lat: number, lon: number];
  metres: number;
}

/** Where a point lies on such a picture, in parts of its width and height. Same map projection as drawSatellite. */
export function placeOnPicture({ centre: [lat, lon], metres }: View, heightByWidth: number, [x, y]: LngLat): [across: number, down: number] {
  const world = EQUATOR_M * Math.cos(rad(lat));
  return [0.5 + (((x - lon) / 360) * world) / metres, 0.5 + ((north(lat) - north(y)) * world) / metres / heightByWidth];
}

/** The picture that shows a whole box and a little around it. */
export function viewOfBox([west, south, east, top]: [number, number, number, number], heightByWidth: number, room = 1.12): View {
  const centre: [number, number] = [(south + top) / 2, (west + east) / 2];
  const world = EQUATOR_M * Math.cos(rad(centre[0]));
  const wide = ((east - west) / 360) * world;
  const high = (north(top) - north(south)) * world;
  return { centre, metres: Math.max(wide, high / heightByWidth) * room };
}

/** One point for a report: itself, or the middle of the outline it was drawn with. */
export function pointOf(geometry?: GeoJSON.Geometry | null): LngLat | null {
  if (!geometry) return null;
  if (geometry.type === 'Point') return [geometry.coordinates[0], geometry.coordinates[1]];
  const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.type === 'MultiPolygon' ? geometry.coordinates[0]?.[0] : null;
  if (!ring?.length) return null;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** The outer lines of an area. */
export function ringsOf(geometry?: GeoJSON.Geometry | null): LngLat[][] {
  if (geometry?.type === 'Polygon') return [geometry.coordinates[0] as LngLat[]];
  if (geometry?.type === 'MultiPolygon') return geometry.coordinates.map((part) => part[0] as LngLat[]);
  return [];
}

/** A round length for a scale bar, at most `most` metres. */
export function roundLength(most: number): number {
  const power = 10 ** Math.floor(Math.log10(most));
  return ([5, 2, 1].find((n) => n * power <= most) || 1) * power;
}
