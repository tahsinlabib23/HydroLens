import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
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

/** The watched places, from the server, and the places this browser scanned itself. */
export function usePlaces(lang: UiLang) {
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

  const addPlace = useCallback((region: RegionItem) => {
    if (region.aoi_source === 'visitor_scan') rememberScan(region.id);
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

  return { regions, placeOptions, placesState: saved.state, placesMessage: saved.message, reloadPlaces: saved.reload, addPlace };
}

/** The place to open for a module: its flagship, or else its first place. */
export function firstPlaceOf(regions: RegionItem[], module: ModuleId): RegionItem | undefined {
  return regions.find((r) => r.id === FLAGSHIP[module] && r.module === module) || regions.find((r) => (r.module || 'charlife') === module);
}
