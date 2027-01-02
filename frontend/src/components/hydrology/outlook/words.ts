import { say } from '../../../i18n/localise.ts';
import { longDate } from '../../../utils/format.ts';
import { monthYear } from '../words.ts';
import type { BankHorizon } from './bankLine.ts';

/** "90 days", "1 year" as the server names them */
export const horizonName = ({ label }: Pick<BankHorizon, 'label'>) =>
  say(label, label.replace(/(\d+)\s*days?/i, '$1 দিন').replace(/(\d+)\s*years?/i, '$1 বছর').replace(/(\d+)\s*months?/i, '$1 মাস'));

/** The time a horizon is about: "December 2027", or "1 year after 2025" when only the year of the last bank is known. */
export const dueName = (h: Pick<BankHorizon, 'label' | 'due'>, lastPeriod: string) => (h.due ? monthYear(h.due, 'long') : say(`${horizonName(h)} after ${periodName(lastPeriod)}`, `${periodName(lastPeriod)}-এর ${horizonName(h)} পর`));

/** "2006", "March 2026" or a full date, whatever the server knows */
export const periodName = (period: string) => (/^\d{4}-\d{2}$/.test(period) ? monthYear(period, 'long') : /^\d{4}-\d{2}-\d{2}/.test(period) ? longDate(period) : period || say('an unknown date', 'অজানা সময়'));

export const metres = (n: number) => {
  const whole = Math.round(Math.abs(n)).toLocaleString('en-US');
  return say(`${whole} m`, `${whole} মিটার`);
};

/** The server's words for how serious something is. */
export const levelName = (level: unknown) =>
  ({
    normal: say('low', 'কম'),
    low: say('low', 'কম'),
    watch: say('medium', 'মাঝারি'),
    moderate: say('medium', 'মাঝারি'),
    warning: say('high', 'উচ্চ'),
    high: say('high', 'উচ্চ'),
    severe: say('very high', 'খুব উচ্চ'),
    critical: say('very high', 'খুব উচ্চ'),
    very_high: say('very high', 'খুব উচ্চ'),
  })[String(level ?? '').toLowerCase()] ?? String(level ?? '');

/** "1 school", "3 schools": for the English sentences only */
export const count = (n: unknown, one: string, many = `${one}s`) => `${Number(n ?? 0).toLocaleString('en-US')} ${Number(n) === 1 ? one : many}`;
