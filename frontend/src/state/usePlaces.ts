import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { ModuleId, RegionItem } from '../types/canalwatch';
import { toBnDigits } from '../utils/format';
import { placeInLanguage, type UiLang } from '../utils/i18n';
import { myScans, rememberScan } from './myScans.ts';
import { useRemote } from './useRemote';

/** The place each module opens with: it has the most saved checks. */
export const FLAGSHIP: Record<ModuleId, string> = { charlife: 'sariakandi', canalwatch: 'ramchandrapur' };

export interface PlaceOption {
  region: RegionItem;
  /** the name, with a number when several scans of one spot share it */
  label: string;
}

/** What became of a place in the address that the public list does not have (a scan that no official has approved yet). */
type Lookup = { id: string; state: 'missing' | 'error' };

/** The watched places, from the server, the places this browser scanned itself, and the one the address asks for. */
export function usePlaces(lang: UiLang, wanted: string) {
  const saved = useRemote<RegionItem[]>('places', api.getRegions);
  const [added, setAdded] = useState<RegionItem[]>([]);

  const regions = useMemo(() => {
    const list = saved.data || [];
    return [...list, ...added.filter((a) => !list.some((r) => r.id === a.id))].map((r) => placeInLanguage(r, lang));
  }, [saved.data, added, lang]);

  const placeOptions = useMemo<PlaceOption[]>(() => {
    const seen: Record<string, number> = {};
    return [...regions]
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((region) => {
        const n = (seen[region.label] = (seen[region.label] || 0) + 1);
        if (n === 1) return { region, label: region.label };
        return { region, label: lang === 'bn' ? `${region.label} (স্ক্যান ${toBnDigits(n)})` : `${region.label} (scan ${n})` };
      });
  }, [regions, lang]);

  /** `own`: this browser scanned it, so it is remembered for the next visit. */
  const addPlace = useCallback((region: RegionItem, own = true) => {
    if (own && region.aoi_source === 'visitor_scan') rememberScan(region.id);
    setAdded((list) => [...list.filter((r) => r.id !== region.id), region]);
  }, []);

  // own scans of earlier visits: the public list leaves them out until an official has approved them
  const listed = saved.data;
  useEffect(() => {
    if (!listed) return;
    let dropped = false;
    const missing = myScans().filter((id) => !listed.some((r) => r.id === id));
    void Promise.all(missing.map((id) => api.getRegion(id).catch(() => null))).then((found) => {
      if (!dropped) for (const region of found) if (region?.aoi_source === 'visitor_scan') addPlace(region);
    });
    return () => {
      dropped = true;
    };
  }, [listed, addPlace]);

  // a link to a place that is not in the list: the server may still know it
  const isHere = regions.some((r) => r.id === wanted);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!listed || isHere) return;
    let dropped = false;
    setLookup(null);
    api.getRegion(wanted).then(
      // not through addPlace: it is not this browser's own scan
      (region) => !dropped && setAdded((list) => [...list.filter((r) => r.id !== region.id), region]),
      (error: unknown) => !dropped && setLookup({ id: wanted, state: error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429 ? 'missing' : 'error' }),
    );
    return () => {
      dropped = true;
    };
  }, [listed, isHere, wanted, turn]);
  /** null: the place of the address is here, or the list is not. 'asking': the server is being asked about it. */
  const wantedPlace = !listed || isHere ? null : lookup?.id === wanted ? lookup.state : 'asking';

  return { wantedPlace, askForPlaceAgain: useCallback(() => setTurn((n) => n + 1), []), regions, placeOptions, placesState: saved.state, placesMessage: saved.message, reloadPlaces: saved.reload, addPlace };
}

/** The place to open for a module: its flagship, or else its first place. */
export function firstPlaceOf(regions: RegionItem[], module: ModuleId): RegionItem | undefined {
  return regions.find((r) => r.id === FLAGSHIP[module] && r.module === module) || regions.find((r) => (r.module || 'charlife') === module);
}
