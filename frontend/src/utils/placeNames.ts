import type { RegionItem } from '../types/canalwatch';

export interface ShortName {
  /** "Sariakandi" of "Sariakandi · Jamuna" */
  name: string;
  /** the rest of the name; empty when there is none */
  detail: string;
  /** true when the short name alone would be mistaken for another place ("Padma" twice) */
  needsDetail: boolean;
}

/** The short names of the places in a list, in the same order. */
export function shortNames(options: ReadonlyArray<{ region: RegionItem; label: string }>): ShortName[] {
  // counted by the English name: in Bangla one of two equal names may not be translated yet
  const known = options.map(({ region }) => (region.label_en ?? region.label).split(' · ')[0]);
  return options.map(({ label }, i) => {
    const [name, ...rest] = label.split(' · ');
    const detail = rest.join(' · ');
    return { name, detail, needsDetail: detail !== '' && known.indexOf(known[i]) !== known.lastIndexOf(known[i]) };
  });
}
