// Numbers said with everyday things: "about 7 in 10", "about half a football field".
import { toBnDigits } from './format.ts';

type Lang = 'en' | 'bn';
const FIELD_M = 100; // length of a football field
const FIELD_HA = 0.7; // its area

/** 57 (%) -> "about 6 in 10". Bangla: "১০টির মধ্যে প্রায় ৬টি". */
export function inTen(pct: number | null | undefined, lang: Lang = 'en'): string {
  if (pct == null || !Number.isFinite(Number(pct))) return lang === 'bn' ? 'জানা নেই' : 'not known';
  const n = Math.round(Number(pct) / 10);
  if (n < 1) return lang === 'bn' ? '১০টির মধ্যে ১টিরও কম' : 'fewer than 1 in 10';
  if (n > 9) return lang === 'bn' ? '১০টির মধ্যে ৯টিরও বেশি' : 'more than 9 in 10';
  return lang === 'bn' ? `১০টির মধ্যে প্রায় ${toBnDigits(n)}টি` : `about ${n} in 10`;
}

const roundish = (n: number) => {
  if (n < 10) return Math.round(n);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1); // two figures: 1,057 -> 1,100
  return Math.round(n / step) * step;
};

function fields(ratio: number, lang: Lang, kind: 'long' | 'area'): string {
  const bn = lang === 'bn';
  if (ratio < 0.125) return bn ? 'একটি ফুটবল মাঠের খুব ছোট একটি অংশ' : 'a small corner of a football field';
  if (ratio < 0.375) return bn ? 'একটি ফুটবল মাঠের প্রায় চার ভাগের এক ভাগ' : 'about a quarter of a football field';
  if (ratio < 0.625) return bn ? 'প্রায় অর্ধেক ফুটবল মাঠ' : 'about half a football field';
  if (ratio < 0.875) return bn ? 'একটি ফুটবল মাঠের প্রায় চার ভাগের তিন ভাগ' : 'about three quarters of a football field';
  if (ratio < 1.5) return bn ? 'প্রায় একটি ফুটবল মাঠ' : 'about one football field';
  const n = roundish(ratio);
  const text = n.toLocaleString('en-US');
  const end = kind === 'long' ? [' end to end', ' পরপর রাখলে যতটা লম্বা'] : ['', ''];
  return bn ? `প্রায় ${toBnDigits(text)}টি ফুটবল মাঠ${end[1]}` : `about ${text} football fields${end[0]}`;
}

/** 50 (m) -> "about half a football field"; under 12 m in steps. */
export function lengthLike(metres: number | null | undefined, lang: Lang = 'en'): string {
  if (metres == null || !Number.isFinite(Number(metres))) return '';
  const m = Math.abs(Number(metres));
  if (m < 12) {
    const steps = Math.max(1, Math.round(m / 0.7));
    return lang === 'bn' ? `প্রায় ${toBnDigits(steps)} কদম` : `about ${steps} step${steps === 1 ? '' : 's'}`;
  }
  return fields(m / FIELD_M, lang, 'long');
}

/** 739.7 (ha) -> "about 1,100 football fields". Nothing for zero or unknown. */
export function areaLike(hectares: number | null | undefined, lang: Lang = 'en'): string {
  if (hectares == null || !Number.isFinite(Number(hectares)) || Number(hectares) <= 0) return '';
  return fields(Number(hectares) / FIELD_HA, lang, 'area');
}
