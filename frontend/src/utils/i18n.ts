import type { RegionItem } from '../types/canalwatch';

export type UiLang = 'en' | 'bn';

/** A watched place with its names in the page language; a name without known Bangla stays in English. */
export function placeInLanguage(region: RegionItem, lang: UiLang): RegionItem {
  if (lang !== 'bn') return region;
  return {
    ...region,
    label: region.label_bn || region.label,
    upazila: region.upazila_bn || region.upazila,
    district: region.district_bn || region.district,
    label_en: region.label,
    district_en: region.district,
  };
}
