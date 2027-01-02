// The address of each screen: #/map/sariakandi. The server has only one page, so the screen lives after the #.

export type StageId = 'hero' | 'globe' | 'map' | 'area' | 'compare' | 'review' | 'hydrology' | 'community' | 'ops';

export interface Route {
  stage: StageId;
  /** the place in the address, or null when the screen is about no place in particular */
  place: string | null;
  /** the union, upazila, district or watched place of the area screen, by the server's id: "5.1.2" or "place:sariakandi" */
  area?: string | null;
}

const STAGES: StageId[] = ['hero', 'globe', 'map', 'area', 'compare', 'review', 'hydrology', 'community', 'ops'];

/** Screens that show one place; the others leave it out of the address. */
export const ABOUT_A_PLACE: ReadonlySet<StageId> = new Set(['map', 'compare', 'review', 'hydrology', 'community', 'ops']);

export function readRoute(hash: string): Route {
  const [stage, place] = hash.replace(/^#\/?/, '').split(/[/?]/);
  const known = STAGES.find((s) => s === stage) || 'hero';
  let name: string | null = null;
  try {
    name = place ? decodeURIComponent(place) : null;
  } catch {
    // a damaged address: open the screen without a place
  }
  if (known === 'area') return { stage: known, place: null, area: name && /^[\w:.-]{1,80}$/.test(name) ? name : null };
  if (!ABOUT_A_PLACE.has(known)) name = null;
  return { stage: known, place: name && /^[\w-]{1,80}$/.test(name) ? name : null };
}

export function writeRoute({ stage, place, area }: Route): string {
  if (stage === 'hero') return '#/';
  if (stage === 'area') return area ? `#/area/${encodeURIComponent(area).replaceAll('%3A', ':')}` : '#/area';
  return place && ABOUT_A_PLACE.has(stage) ? `#/${stage}/${encodeURIComponent(place)}` : `#/${stage}`;
}
