/** Bangla digits as 0-9, so that a number typed in either script can be read. */
export const latinDigits = (text: string) => text.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));

const NUMBER = /^[+-]?\d+(?:\.\d+)?$/;

/** A spot in Bangladesh, latitude first, or null when the two texts are not one. */
export function spotInBangladesh(lat: string, lng: string): [number, number] | null {
  const [a, b] = [lat, lng].map((t) => latinDigits(t).trim());
  if (!NUMBER.test(a) || !NUMBER.test(b)) return null;
  const spot: [number, number] = [Number(a), Number(b)];
  return spot[0] >= 20 && spot[0] <= 27 && spot[1] >= 88 && spot[1] <= 93 ? spot : null;
}

/** "22.3352, 91.8475" in either script, as two texts. */
export function splitSpot(text: string): [string, string] | null {
  const m = latinDigits(text).match(/^\s*([+-]?\d+(?:\.\d+)?)\s*[,\s]\s*([+-]?\d+(?:\.\d+)?)\s*$/);
  return m ? [m[1], m[2]] : null;
}
