import { fromMercator, fromUtm, toMercator, toUtm, type Bounds, type UtmGrid } from '../compare/projection.ts';

/** A piece of the map in web Mercator metres: what one print or film frame shows. Pure, tested in tests/review.test.mjs. */
export interface View {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** West, south, east and north of a place, from its outline. */
export function boundsOf(geometry: any): Bounds | null {
  const box: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const visit = (c: any): void => {
    if (typeof c?.[0] === 'number') {
      box[0] = Math.min(box[0], c[0]);
      box[1] = Math.min(box[1], c[1]);
      box[2] = Math.max(box[2], c[0]);
      box[3] = Math.max(box[3], c[1]);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  const shapes = geometry?.features ? geometry.features.map((f: any) => f.geometry) : [geometry?.geometry ?? geometry];
  shapes.forEach((shape: any) => visit(shape?.coordinates));
  return box.every(Number.isFinite) ? box : null;
}

/** The place with a little ground around it, or at least `metres` of ground from side to side. `aspect` is width by height. */
export function viewOf(place: Bounds, aspect: number, metres = 0): View {
  const [west, south] = toMercator(place[0], place[1]);
  const [east, north] = toMercator(place[2], place[3]);
  const stretch = 1 / Math.cos((((place[1] + place[3]) / 2) * Math.PI) / 180);
  const width = Math.max((east - west) * 1.06, (north - south) * 1.06 * aspect, metres * stretch);
  const [x, y] = [(west + east) / 2, (south + north) / 2];
  return { west: x - width / 2, east: x + width / 2, south: y - width / aspect / 2, north: y + width / aspect / 2 };
}

/** The middle of a view and its width on the ground, as `drawSatellite` asks for them. */
export function middleOf(view: View): { centre: [lat: number, lon: number]; metres: number } {
  const [lon, lat] = fromMercator((view.west + view.east) / 2, (view.south + view.north) / 2);
  return { centre: [lat, lon], metres: (view.east - view.west) * Math.cos((lat * Math.PI) / 180) };
}

/** Where a box of longitudes and latitudes lies in the view, in fractions from the upper left corner. */
export function boxIn(view: View, [west, south, east, north]: Bounds): { x: number; y: number; width: number; height: number } {
  const [w, s] = toMercator(west, south);
  const [e, n] = toMercator(east, north);
  const [wide, high] = [view.east - view.west, view.north - view.south];
  return { x: (w - view.west) / wide, y: (view.north - n) / high, width: (e - w) / wide, height: (n - s) / high };
}

/**
 * Canvas matrix that lays a UTM picture into the view. Over the few tens of kilometres of a print a straight mapping
 * taken at its middle is right to a few metres, far less than one dot of the small previews.
 */
export function matrixFor(grid: UtmGrid, view: View, width: number, height: number, middle: [lon: number, lat: number]): [number, number, number, number, number, number] {
  const STEP = 5_000;
  const [e, n] = toUtm(middle[0], middle[1], grid.zone);
  const at = (east: number, north: number) => {
    const [x, y] = toMercator(...fromUtm(east, north, grid.zone));
    return [((x - view.west) / (view.east - view.west)) * width, ((view.north - y) / (view.north - view.south)) * height];
  };
  const here = at(e, n);
  const right = at(e + STEP, n);
  const down = at(e, n - STEP);
  const [a, b] = [0, 1].map((k) => ((right[k] - here[k]) / STEP) * grid.dx);
  const [c, d] = [0, 1].map((k) => ((down[k] - here[k]) / STEP) * grid.dy);
  const column = (e - grid.left) / grid.dx;
  const row = (grid.top - n) / grid.dy;
  return [a, b, c, d, here[0] - a * column - c * row, here[1] - b * column - d * row];
}

/** A round length for the scale bar, at most a third of the picture: kilometres, and its share of the width. */
export function scaleBar(view: View, latitude: number): { km: number; share: number } {
  const wide = ((view.east - view.west) * Math.cos((latitude * Math.PI) / 180)) / 1000;
  const km = [50, 20, 10, 5, 2, 1, 0.5].find((k) => k <= wide / 3) ?? 0.2;
  return { km, share: km / wide };
}
