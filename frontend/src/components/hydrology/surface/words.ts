import { say } from '../../../i18n/localise.ts';
import type { Waterway } from './waterways.ts';

const KIND: Record<string, [one: string, many: string, bn: string]> = {
  river: ['river', 'rivers', 'নদী'],
  canal: ['canal', 'canals', 'খাল'],
  derelict_canal: ['old canal', 'old canals', 'পুরোনো খাল'],
  stream: ['stream', 'streams', 'ছড়া'],
  tidal_channel: ['tidal channel', 'tidal channels', 'জোয়ার-ভাটার খাল'],
  drain: ['drain', 'drains', 'নালা'],
  ditch: ['ditch', 'ditches', 'নালা'],
  fairway: ['shipping channel', 'shipping channels', 'নৌপথ'],
};
const kind = (key: string) => KIND[key] ?? ['waterway', 'waterways', 'জলপথ'];

export const kindName = (key: string) => {
  const [one, , bn] = kind(key);
  return say(one.charAt(0).toUpperCase() + one.slice(1), bn);
};
/** "36 canals" */
export const kindCount = (key: string, n: number) => {
  const [one, many, bn] = kind(key);
  return say(`${n} ${n === 1 ? one : many}`, `${n}টি ${bn}`);
};

const isBangla = (text: string) => /[ঀ-৿]/.test(text);
/** The name in the language of the page where the map has it. */
export const nameOf = ({ name, nameEn }: Pick<Waterway, 'name' | 'nameEn'>) => say(isBangla(name) && nameEn ? nameEn : name, isBangla(name) || !nameEn ? name : nameEn);

export const kilometres = (metres: number) => {
  const km = metres / 1000;
  return km >= 10 || Number.isInteger(km) ? km.toFixed(0) : km >= 1 ? km.toFixed(1) : km.toFixed(2);
};
/** "350 m" or "3.1 km" */
export const distance = (metres: number) => (metres < 1000 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : `${kilometres(metres)} km`);

/** "Jamuna River" says already that it is a river. */
export const saysItsKind = (w: Pick<Waterway, 'name' | 'nameEn'>) => /river|khal|canal|নদী|খাল/i.test(nameOf(w));
