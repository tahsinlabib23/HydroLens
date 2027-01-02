/** Phone photos are 6 to 14 MB. Officials need to see the place, not every leaf: a smaller copy gets through a weak signal. */
export const MAX_SIDE = 1600;
export const QUALITY = 0.82;

export function fitInside(width: number, height: number, max = MAX_SIDE): [number, number] {
  const scale = Math.min(1, max / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}
