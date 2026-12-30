import { placeOnPicture } from '../../community/ground.ts';
import { featureBboxCenter, liveFeatureRole } from '../../../utils/format.ts';

/** A picture of the ground: its middle, how many metres it is wide, and its size in pixels. */
export interface Frame {
  lat: number;
  lon: number;
  metres: number;
  width: number;
  height: number;
}

const KIND: Record<string, 'loss' | 'gain'> = { possible_water_to_land_change: 'loss', possible_new_water_extent: 'gain' };
/** Where a point of the earth lies in the picture, in pixels. */
export function placeIn(frame: Frame, lon: number, lat: number): [x: number, y: number] {
  const [across, down] = placeOnPicture({ centre: [frame.lat, frame.lon], metres: frame.metres }, frame.height / frame.width, [lon, lat]);
  return [across * frame.width, down * frame.height];
}

/** The marked spots of a satellite check that reach into the picture, one path for each direction of change. */
export function marksIn(frame: Frame, shapes: GeoJSON.FeatureCollection | null): { loss: string; gain: string } {
  const paths = { loss: '', gain: '' };
  for (const feature of shapes?.features ?? []) {
    const kind = KIND[String((feature.properties as any)?.class)];
    const geometry = feature.geometry as any;
    if (!kind || liveFeatureRole(feature) !== 'candidate_parent' || !featureBboxCenter(feature)) continue;
    const parts: number[][][][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    for (const part of parts) {
      const rings = part.map((ring) => ring.map(([lon, lat]) => placeIn(frame, lon, lat)));
      const xs = rings[0].map(([x]) => x);
      const ys = rings[0].map(([, y]) => y);
      if (Math.max(...xs) < 0 || Math.min(...xs) > frame.width || Math.max(...ys) < 0 || Math.min(...ys) > frame.height) continue;
      paths[kind] += rings.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`).join('');
    }
  }
  return paths;
}

/** A round length for the scale of the picture, at most a third of its width. */
export function scaleOf(frame: Frame): { metres: number; pixels: number } {
  const metres = [5000, 2000, 1000, 500, 200, 100, 50].find((m) => m <= frame.metres / 3) ?? 20;
  return { metres, pixels: (metres / frame.metres) * frame.width };
}
