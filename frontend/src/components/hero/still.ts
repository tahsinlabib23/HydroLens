/**
 * The stand-in for the river scene: its own first moment, photographed by tools/build_river_still.mjs. A change of window
 * only moves and enlarges what the scene's camera sees, so a still laid by these rules covers the scene dot for dot and
 * nobody sees the one take over from the other.
 *
 * public/assets/opening-still.js does the same before the app has arrived; tests/riverStill.test.mjs compares the two.
 */
export interface Still {
  name: 'wide' | 'tablet' | 'phone';
  width: number;
  height: number;
  /** how far the picture reaches above and below its vanishing point, which is its middle (a tangent) */
  up: number;
}
const WIDE: Still = { name: 'wide', width: 2400, height: 1600, up: 0.6 };
const TABLET: Still = { name: 'tablet', width: 1440, height: 1680, up: 0.63 };
const PHONE: Still = { name: 'phone', width: 1040, height: 2080, up: 0.64 };

/** The same limits as the `media` of the <source> elements. */
export const PHONE_UP_TO = 0.62;
export const TABLET_UP_TO = 1.1;
export const stillFor = (width: number, height: number): Still => (width / height <= PHONE_UP_TO ? PHONE : width / height <= TABLET_UP_TO ? TABLET : WIDE);

/** Upright angle of view of the scene's camera, in degrees: wide enough for both banks, never so wide that it looks bent. */
export const viewAngle = (aspect: number) => Math.min(54, Math.max(40, (2 * Math.atan(0.56 / aspect) * 180) / Math.PI));
/** The horizon stays in the middle part of the screen. Parts of the height, from above. */
export const keepHorizon = (horizon: number) => Math.min(0.64, Math.max(0.3, horizon));

/** Where the still lies on a screen of this size, in CSS pixels. */
export function layStill(width: number, height: number, horizon: number) {
  const still = stillFor(width, height);
  const focal = height / 2 / Math.tan((viewAngle(width / height) * Math.PI) / 360);
  const h = 2 * still.up * focal;
  const w = (h * still.width) / still.height;
  return { width: w, height: h, left: (width - w) / 2, top: keepHorizon(horizon) * height - h / 2 };
}
