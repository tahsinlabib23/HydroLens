import { bnNumbers } from '../../i18n/localise.ts';

/** The printed page shows both languages side by side, so its dates and numbers are written for each of them here. */
export interface Both {
  en: string;
  bn: string;
}

const day = (locale: string, month: 'short' | 'long', value: string) => {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Dhaka', ...options }).format(new Date(value));
  return `${part({ day: 'numeric' })} ${part({ month })} ${part({ year: 'numeric' })}`;
};

/** "5 May 2026" and "৫ মে ২০২৬", in Bangladesh time; null when there is no date. */
export function dayInBoth(value?: string | null): Both | null {
  if (!value || !Number.isFinite(new Date(value).getTime())) return null;
  return { en: day('en-GB', 'long', value), bn: day('bn-BD', 'long', value) };
}

export const digits = (text: string): string => bnNumbers(text);

const SQM_PER_DECIMAL = 40.47;
const SQM_PER_KATHA = 66.9;
const whole = (n: number) => Math.round(n).toLocaleString('en-US');

export interface PaperArea {
  hectares: string;
  local: Both;
}

/** An area in hectares, decimal and katha. Null when the check has no such number: a missing number is never written as 0. */
export function areaOnPaper(metric: any): PaperArea | null {
  const given = metric?.area_m2 ?? (metric?.area_hectares == null ? null : Number(metric.area_hectares) * 10_000);
  const m2 = Number(given);
  if (given === null || !Number.isFinite(m2)) return null;
  const ha = m2 / 10_000;
  const [decimal, katha] = [whole(m2 / SQM_PER_DECIMAL), whole(m2 / SQM_PER_KATHA)];
  return {
    hectares: ha.toLocaleString('en-US', { maximumFractionDigits: ha >= 10 ? 1 : 2 }),
    local: { en: `${decimal} decimal, ${katha} katha`, bn: digits(`${decimal} শতাংশ, ${katha} কাঠা`) },
  };
}

/** The address of this site for a reader of the paper; nothing while it runs on somebody's own computer. */
export const siteAddress = (host: string): string | null => (/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(host) ? null : host);
