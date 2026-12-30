import { localise, say } from '../../i18n/localise';
import { toBnDigits } from '../../utils/format';
import { CHECKS_ASKED_FOR, type GlobePlace } from './globePlaces.ts';

/** River and district in one line. A district the server knows only in English is left out of the Bangla line. */
export function whereText({ detail, district }: GlobePlace): string {
  const area = String(localise(district));
  const foreign = /[A-Za-z]{3}/.test(area) && say('en', 'bn') === 'bn';
  const named = !area || foreign || detail.includes(area) ? '' : say(`${area} ${area.includes(' / ') ? 'districts' : 'district'}`, `${area} জেলা`);
  return [detail, named].filter(Boolean).join(' · ');
}

export function checksText(checks: number | null): string {
  if (checks === null) return '';
  if (checks === 0) return say('No satellite check saved yet', 'এখনো কোনো স্যাটেলাইট পর্যবেক্ষণ নেই');
  // the server was asked for the newest checks only; at the limit there may be more
  const more = checks >= CHECKS_ASKED_FOR;
  const count = more ? say(`${checks} or more`, `${toBnDigits(checks)} বা তার বেশি`) : say(String(checks), `${toBnDigits(checks)}টি`);
  return say(`${count} satellite ${checks === 1 ? 'check' : 'checks'}`, `${count} স্যাটেলাইট পর্যবেক্ষণ`);
}
