import { BN, BN_ONLY } from './bangla.ts';

/**
 * Bangla mode for text written in English in the components.
 *
 * Every text child and label attribute of an HTML element passes through localise() when it is drawn
 * (see jsx-runtime.ts), so a component can simply say "Open Case": the Bangla is in bangla.ts. Text that a component
 * already gives in Bangla only has its digits and units changed. In English mode nothing is touched.
 * A file can opt out with a first line: @jsxImportSource react (the printed summary does, it shows both languages).
 */
let bangla = false;

export function setUiLang(lang: 'en' | 'bn') {
  bangla = lang === 'bn';
}

/** English or Bangla, by the page language. For places where the order of words differs too much for bangla.ts. */
export const say = (en: string, bn: string) => (bangla ? bn : en);

const UNITS: Record<string, string> = {
  ha: 'হেক্টর', 'ha/yr': 'হেক্টর/বছর', km: 'কিমি', m: 'মি', mm: 'মিমি', 'mm/day': 'মিমি/দিন', 'mm/d': 'মিমি/দিন', 'm/yr': 'মি/বছর', dec: 'শতাংশ',
  katha: 'কাঠা', 'g/kg': 'গ্রাম/কেজি', 'm²': 'বর্গমিটার',
};
const UNIT_RE = /(\d)(\s?)(ha\/yr|mm\/day|mm\/d|m\/yr|g\/kg|katha|dec|ha|km|mm|m²|m)(?![A-Za-z²/])/g;

/** Digits and units only. A number that belongs to a Latin name (Sentinel-2, C-04) stays as it is. */
export function bnNumbers(text: string): string {
  const rest = text.replace(UNIT_RE, '');
  // A name, code or paragraph that is still in English is left whole, not given Bangla digits
  if (!/[\u0980-\u09ff]/.test(text) && /[A-Za-z]{3,}|CC BY/.test(rest)) return text;
  return text
    .replace(/^(ha|km|mm|m)(?![A-Za-z²/])/, (u) => UNITS[u]) // its number is in the text node before
    .replace(/°\s?N\b/g, '° উ')
    .replace(/°\s?E\b/g, '° পূ')
    .replace(UNIT_RE, (_, d, __, unit) => `${d} ${UNITS[unit]}`)
    .replace(/CC BY [\d.]+|[A-Za-z][\w-]*(?:\.\d+)*|\d/g, (m) => (/^\d$/.test(m) ? '০১২৩৪৫৬৭৮৯'[Number(m)] : m));
}

const exact = new Map<string, string>();
const patterns: Array<{ re: RegExp; bn: string }> = [];
for (const [en, bn] of Object.entries(BN)) {
  if (!en.includes('{0}')) exact.set(en, bn);
  else {
    const re = en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)');
    patterns.push({ re: new RegExp(`^${re}$`, 's'), bn });
  }
}
// "বাংলা · English" pairs: Bangla mode keeps the Bangla part
for (const pair of BN_ONLY) exact.set(pair, pair.slice(0, pair.search(/[\s·(/।]*[A-Za-z]/)).trim() + (/।\s*[·A-Z]/.test(pair) ? '।' : ''));

const seen = new Map<string, string>();

export function toBangla(text: string): string {
  if (!/[A-Za-z0-9]/.test(text)) return text;
  const known = seen.get(text);
  if (known !== undefined) return known;
  const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  let out = exact.get(body);
  if (out === undefined && /[A-Za-z]/.test(body)) {
    for (const { re, bn } of patterns) {
      const m = re.exec(body);
      if (m) {
        out = bn.replace(/\{(\d)\}/g, (_, i) => toBangla(m[Number(i) + 1]));
        break;
      }
    }
  }
  out = before + bnNumbers(out ?? body) + after;
  if (seen.size > 5000) seen.clear();
  seen.set(text, out);
  return out;
}

/** Text in the page language. The JSX runtime calls this; charts and map boxes call it themselves. */
export function localise<T>(value: T): T | string {
  if (!bangla) return value;
  if (typeof value === 'string') return toBangla(value);
  if (typeof value === 'number') return bnNumbers(String(value));
  return value;
}

const ATTRIBUTES = ['aria-label', 'placeholder', 'title', 'alt', 'label'];
const AS_IS = new Set(['code', 'pre', 'style', 'script', 'textarea']);

const FRAGMENT = Symbol.for('react.fragment');

export function localiseProps(type: unknown, props: any): any {
  if (!bangla || !props || (type !== FRAGMENT && (typeof type !== 'string' || AS_IS.has(type)))) return props;
  let out = props;
  const set = (key: string, value: unknown) => {
    if (value === props[key]) return;
    if (out === props) out = { ...props };
    out[key] = value;
  };
  for (const key of ATTRIBUTES) if (typeof props[key] === 'string') set(key, toBangla(props[key]));
  const c = props.children;
  if (typeof c === 'string' || typeof c === 'number') set('children', localise(c));
  else if (Array.isArray(c) && c.some((x) => typeof x === 'string' || typeof x === 'number')) set('children', c.map(localise));
  return out;
}
