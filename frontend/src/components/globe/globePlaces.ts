import type { AnalysisSummary, ModuleId, RegionItem } from '../../types/canalwatch.ts';
import { shortNames, type ShortName } from '../../utils/placeNames.ts';

/** One watched place as the globe shows it. */
export interface GlobePlace extends ShortName {
  id: string;
  district: string;
  module: ModuleId;
  /** belongs to the module that is open */
  open: boolean;
  lat: number;
  lon: number;
  zoom: number;
  /** saved satellite checks; null while the number is not known */
  checks: number | null;
  /** the server was asked for the newest checks only, and gave as many as it can: there may be more */
  more: boolean;
}

/** The server gives at most this many saved checks at once (api.getRecentAnalyses). */
export const CHECKS_ASKED_FOR = 200;

export function globePlaces(options: Array<{ region: RegionItem; label: string }>, open: ModuleId, checks: AnalysisSummary[] | null): GlobePlace[] {
  const count = new Map<string, number>();
  for (const check of checks || []) count.set(check.region_id, (count.get(check.region_id) || 0) + 1);
  const cut = (checks?.length ?? 0) >= CHECKS_ASKED_FOR;
  const names = shortNames(options);
  const places = options
    .map(({ region }, i) => ({ region, short: names[i] }))
    .filter(({ region }) => Number.isFinite(region.center?.[0]) && Number.isFinite(region.center?.[1]))
    .map(({ region, short }): GlobePlace => {
      const module = region.module || 'charlife';
      return {
        id: region.id,
        ...short,
        district: region.district || '',
        module,
        open: module === open,
        lat: region.center[0],
        lon: region.center[1],
        zoom: region.map_zoom || 12,
        // none among the newest is not the same as none at all
        checks: checks ? count.get(region.id) || (cut ? null : 0) : null,
        more: cut,
      };
    });
  return [...places.filter((p) => p.open), ...places.filter((p) => !p.open)];
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);
