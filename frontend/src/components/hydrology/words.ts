import { localise, say } from '../../i18n/localise.ts';
import { bdDateTime, longDate } from '../../utils/format.ts';

/** The page is rebuilt when the language changes, so the formatter is made at the moment it is needed. */
const inUtc = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(say('en-GB', 'bn-BD'), { timeZone: 'UTC', ...options }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));

/** "Wednesday" or "Wed" for a date without a time. */
export function weekday(date: string, length: 'long' | 'short' = 'long'): string {
  const name = inUtc(date, { weekday: length });
  // the "short" Thursday of the browser is as long as the full name
  return length === 'short' && name.startsWith('বৃহ') ? 'বৃহঃ' : name;
}
/** "30 Dec" */
export const dayMonth = (date: string) => `${inUtc(date, { day: 'numeric' })} ${inUtc(date, { month: say('short', 'long') as 'short' | 'long' })}`;

/** Numbers and units for text that is drawn by hand and so not translated by the page itself. */
export const inWords = (text: string) => String(localise(text));

/** "29 Dec 2026, 23:44", Bangladesh time */
export const longTime = (iso: string) => `${longDate(iso)}, ${bdDateTime(iso).slice(11)}`;

/** Rain in millimetres: whole numbers from 10 on, one decimal below that. */
export const rainAmount = (mm: number) => (mm >= 10 ? mm.toFixed(0) : mm.toFixed(1));

/** "3 pm" is easier to read than 15:00, and in Bangla the hour goes with the time of day. */
export function clock(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const twelve = h % 12 || 12;
  const part = h < 4 ? 'রাত' : h < 6 ? 'ভোর' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকেল' : h < 20 ? 'সন্ধ্যা' : 'রাত';
  return say(h === 0 ? 'midnight' : h === 12 ? 'noon' : `${twelve} ${h < 12 ? 'am' : 'pm'}`, `${part} ${inWords(String(twelve))}টা`);
}

/** "Mar" for "2026-03", as a label beside a chart */
export const monthName = (period: string) => inUtc(`${period.slice(0, 7)}-01`, { month: say('short', 'long') as 'short' | 'long' });

/** "Jul 2022" for "2022-07" */
export const monthYear = (period: string, length: 'short' | 'long' = 'short') => inUtc(`${period}-01`, { month: say(length, 'long') as 'short' | 'long', year: 'numeric' });
