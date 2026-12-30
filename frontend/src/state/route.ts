// The address of each screen: #/map/sariakandi. The server has only one page, so the screen lives after the #.

export type StageId = 'hero' | 'globe' | 'map' | 'compare' | 'review' | 'hydrology' | 'community' | 'ops';

export interface Route {
  stage: StageId;
  /** the place in the address, or null when the screen is about no place in particular */
  place: string | null;
}

const STAGES: StageId[] = ['hero', 'globe', 'map', 'compare', 'review', 'hydrology', 'community', 'ops'];

/** Screens that show one place; the others leave it out of the address. */
export const ABOUT_A_PLACE: ReadonlySet<StageId> = new Set(['map', 'compare', 'review', 'hydrology', 'community', 'ops']);

export function readRoute(hash: string): Route {
  const [stage, place] = hash.replace(/^#\/?/, '').split(/[/?]/);
  const known = STAGES.find((s) => s === stage) || 'hero';
  let name: string | null = null;
  try {
    name = place && ABOUT_A_PLACE.has(known) ? decodeURIComponent(place) : null;
  } catch {
    // a damaged address: open the screen without a place
  }
  return { stage: known, place: name && /^[\w-]{1,80}$/.test(name) ? name : null };
}

export function writeRoute({ stage, place }: Route): string {
  if (stage === 'hero') return '#/';
  return place && ABOUT_A_PLACE.has(stage) ? `#/${stage}/${encodeURIComponent(place)}` : `#/${stage}`;
}
