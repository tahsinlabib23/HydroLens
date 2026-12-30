/** Latitude and longitude typed by hand. */
export type Spot = { lat: number; lon: number };
export type SpotProblem = 'not_two_numbers' | 'outside';

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';
/** The box the server accepts: latitude first, then longitude. */
const SOUTH = 20;
const NORTH = 27;
const WEST = 88;
const EAST = 93;

/** Reads "22.3352, 91.8475", also with Bangla digits, a Bangla or Arabic comma, or only a space between. Empty text is no spot. */
export function readSpot(text: string): Spot | SpotProblem | null {
  if (!text.trim()) return null;
  const latin = text.replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d))).replace(/[،;]/g, ',').replace(/°/g, ' ');
  const pair = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(latin);
  if (!pair) return 'not_two_numbers';
  const lat = Number(pair[1]);
  const lon = Number(pair[2]);
  return lat >= SOUTH && lat <= NORTH && lon >= WEST && lon <= EAST ? { lat, lon } : 'outside';
}

export const writeSpot = ({ lat, lon }: Spot) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

/** Kilometres between two spots, good enough inside one country. */
export function kmBetween(a: Spot, b: Spot): number {
  const north = (a.lat - b.lat) * 110.57;
  const east = (a.lon - b.lon) * 111.32 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(north, east);
}
