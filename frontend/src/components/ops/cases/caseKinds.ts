import { say } from '../../../i18n/localise.ts';
import { REPORT_KINDS } from '../../community/reportKinds.ts';

/** What a new case can be about: a satellite mark, or what a field report says. The server stores the short code. */
const FROM_MARKS: ReadonlyArray<readonly [id: string, en: string, bn: string]> = [
  ['water_to_land', 'Water became land', 'পানি থেকে মাটি'],
  ['land_to_water', 'Land became water', 'মাটি থেকে পানি'],
];
const OTHER = ['other', 'Something else', 'অন্য কিছু'] as const;

/** Field reports also say that all is well; that is no reason for a case. */
const WELL = 'open_water';

export const kindChoices = (): Array<{ id: string; name: string }> => [
  ...FROM_MARKS.map(([id, en, bn]) => ({ id, name: say(en, bn) })),
  ...REPORT_KINDS.filter((kind) => kind.id !== WELL).map((kind) => ({ id: kind.id as string, name: say(...kind.name) })),
  { id: OTHER[0], name: say(OTHER[1], OTHER[2]) },
];

/**
 * What was seen, in words. Null when the case does not say: older cases all carry the server's own default
 * ("suspected_fill"), also those on riverbanks, so that code means nothing.
 */
export const kindOfCase = (category: string): string | null => (category === OTHER[0] ? null : (kindChoices().find((kind) => kind.id === category)?.name ?? null));
