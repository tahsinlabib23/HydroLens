import { createContext, useContext } from 'react';
import type { LayerKey } from '../types/canalwatch';

/** Simple view (the default) leaves out model names, scores and GIS details. Expert view shows everything. */
export const SimpleView = createContext(true);
export const useSimple = () => useContext(SimpleView);

/** Map layers offered in simple view; the others are experimental or need technical knowledge. */
export const SIMPLE_LAYERS: LayerKey[] = [
  'water-loss', 'new-water', 'bank-risk', 'pond-loss', 'osm-waterways', 'osm-wetlands', 'cegis-2026', 'aoi', 'admin-boundaries', 'microzones',
];

const read = (key: string) => {
  try { return window.localStorage.getItem(key); } catch { return null; }
};
const write = (key: string, value: string) => {
  try { window.localStorage.setItem(key, value); } catch { /* private window: kept until the page is closed */ }
};

export const savedSimple = () => read('hydrolens_view') !== 'expert';
export const saveSimple = (simple: boolean) => write('hydrolens_view', simple ? 'simple' : 'expert');

export const TEXT_SIZES = [100, 115, 130];
export const savedTextSize = () => {
  const n = Number(read('hydrolens_text_size'));
  return TEXT_SIZES.includes(n) ? n : 100;
};
/** The whole page is sized in rem, so one number makes all text and buttons larger. */
export function applyTextSize(percent: number) {
  document.documentElement.style.fontSize = percent === 100 ? '' : `${percent}%`;
  write('hydrolens_text_size', String(percent));
}
