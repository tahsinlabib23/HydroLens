/**
 * The camera of the globe, as plain numbers. The globe has radius 1 and its middle at the origin; north is +y and
 * longitude 0 is +z. The camera always looks at a spot on the ground, from the south, with north at the top.
 */
export type Vec3 = [number, number, number];

export interface View {
  lat: number;
  lon: number;
  /** distance from the camera to the spot it looks at; the globe has radius 1 */
  range: number;
  /** degrees away from looking straight down */
  tilt: number;
  /** where that spot lies on the screen, in pixels from the middle; down is positive */
  shiftX: number;
  shiftY: number;
  /** pixels per unit at distance 1 (how strong the lens is) */
  focal: number;
}

export interface Eye {
  at: Vec3;
  right: Vec3;
  up: Vec3;
  ahead: Vec3;
  /** at·at − 1, worked out here because the graphics card would lose too many digits close to the ground */
  gap: number;
}

const RAD = Math.PI / 180;
export const EARTH_METRES = 6_371_000;

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function direction(lat: number, lon: number): Vec3 {
  const c = Math.cos(lat * RAD);
  return [c * Math.sin(lon * RAD), Math.sin(lat * RAD), c * Math.cos(lon * RAD)];
}

export function eyeOf({ lat, lon, range, tilt }: View): Eye {
  const out = direction(lat, lon);
  const north: Vec3 = [-Math.sin(lat * RAD) * Math.sin(lon * RAD), Math.cos(lat * RAD), -Math.sin(lat * RAD) * Math.cos(lon * RAD)];
  const c = Math.cos(tilt * RAD);
  const s = Math.sin(tilt * RAD);
  const sum = (a: number, b: number): Vec3 => [a * out[0] + b * north[0], a * out[1] + b * north[1], a * out[2] + b * north[2]];
  return {
    at: sum(1 + range * c, -range * s),
    right: [Math.cos(lon * RAD), 0, -Math.sin(lon * RAD)],
    up: sum(s, c),
    ahead: sum(-c, s),
    gap: range * range + 2 * range * c,
  };
}

export interface OnScreen {
  x: number;
  y: number;
  /** above 0 when it is on our side of the globe; near 0 at the horizon */
  facing: number;
}

/** Where a spot (or a point `height` above it) appears on a screen of w × h pixels. */
export function toScreen(view: View, eye: Eye, w: number, h: number, spot: Vec3, height = 0): OnScreen {
  const k = 1 + height;
  const from: Vec3 = [spot[0] * k - eye.at[0], spot[1] * k - eye.at[1], spot[2] * k - eye.at[2]];
  const depth = Math.max(dot(from, eye.ahead), 1e-6);
  return {
    x: w / 2 + view.shiftX + (dot(from, eye.right) / depth) * view.focal,
    y: h / 2 + view.shiftY - (dot(from, eye.up) / depth) * view.focal,
    facing: dot(spot, eye.at) - 1,
  };
}

const HOME = { lat: 23.95, lon: 90.2, range: 0.4, tilt: 48 };
/** The southern tip of the country and the coast, which stay above the buttons. */
const SOUTH_END = direction(20.75, 91.5);

/**
 * The view the globe rests in: Bangladesh between the words above and the buttons below, the Himalaya behind it and
 * the edge of the globe just under the words. `top` and `bottom` are the free part of the screen, in pixels.
 */
export function homeView(w: number, h: number, top: number, bottom: number): View {
  const plain: View = { ...HOME, shiftX: 0, shiftY: 0, focal: 1 };
  const eye = eyeOf(plain);
  // measured with a lens of strength 1, from the point the camera looks at
  const horizon = Math.tan(Math.asin(1 / Math.sqrt(1 + eye.gap)) - Math.acos(-dot(eye.at, eye.ahead) / Math.sqrt(1 + eye.gap)));
  const south = toScreen(plain, eye, 0, 0, SOUTH_END).y;
  // on a narrow screen the country fills the width before it fills the height
  const focal = Math.max(420, Math.min((bottom - top) / (horizon + south), w * 3.1));
  return { ...plain, shiftY: bottom - south * focal - h / 2, focal };
}

/** Where the opening movement starts: far enough away to see the whole globe. */
export function farView(home: View): View {
  return { ...home, lat: home.lat - 9, lon: home.lon - 34, range: 2.4, tilt: 26 };
}

/** Straight above a place, as wide as the map shows it (map zoom levels count 256-pixel tiles). */
export function mapView(home: View, lat: number, lon: number, zoom: number): View {
  const metresPerPixel = (156_543.034 * Math.cos(lat * RAD)) / 2 ** zoom;
  return { lat, lon, range: (metresPerPixel * home.focal) / EARTH_METRES, tilt: 0, shiftX: 0, shiftY: 0, focal: home.focal };
}

/** A view between two others. Coming closer, the target stays on the screen all the way instead of sliding out of it. */
export function between(from: View, to: View, t: number): View {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const range = from.range * (to.range / from.range) ** t;
  const end = (to.range / from.range) ** 1.3;
  const left = from.range > to.range * 1.01 ? ((range / from.range) ** 1.3 - end) / (1 - end) : 1 - t;
  return {
    range,
    lat: mix(to.lat, from.lat, left),
    lon: mix(to.lon, from.lon, left),
    tilt: mix(from.tilt, to.tilt, t),
    shiftX: mix(from.shiftX, to.shiftX, t),
    shiftY: mix(from.shiftY, to.shiftY, t),
    focal: mix(from.focal, to.focal, t),
  };
}

/** The easing curve cubic-bezier(x1, y1, x2, y2), as in CSS. */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  const curve = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (x: number) => {
    if (x <= 0 || x >= 1) return Math.min(1, Math.max(0, x));
    let low = 0;
    let high = 1;
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (curve(x1, x2, middle) < x) low = middle;
      else high = middle;
    }
    return curve(y1, y2, (low + high) / 2);
  };
}
