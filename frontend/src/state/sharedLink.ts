import type { NavTab } from '../types/canalwatch';
import { readAddress } from '../utils/address.ts';
import { writeRoute, type StageId } from './route.ts';

/**
 * Links that people send each other look like /?place=sariakandi&lang=bn or /?tab=area&area=5.1: the server reads them
 * to make the preview card of WhatsApp and Facebook, and it cannot see what stands after a #.
 */
const SCREEN: Record<NavTab, StageId> = { overview: 'map', area: 'area', review: 'review', hydrology: 'hydrology', community: 'community', ops: 'ops' };

/** The same page as an address of this app, or null when the link names none. */
export function routeOfLink(search: string): string | null {
  const q = new URLSearchParams(search);
  if (!q.has('place') && !q.has('tab') && !q.has('area')) return null;
  const { place, tab, area } = readAddress(search);
  const stage = SCREEN[tab];
  const clean = /^[\w-]{1,80}$/.test(place) ? place : null;
  return writeRoute({ stage, place: clean, area: stage === 'area' ? area || (clean ? `place:${clean}` : null) : null });
}

/** Opens what the link names, in its language, and leaves the app's own address in its place. */
export function openSharedLink() {
  const q = new URLSearchParams(window.location.search);
  const route = routeOfLink(window.location.search);
  const lang = q.get('lang');
  if (!route && !lang) return;
  if (lang === 'en' || lang === 'bn') {
    try {
      window.localStorage.setItem('hydrolens_lang', lang);
    } catch {
      // storage is switched off: the page then opens in English
    }
  }
  for (const key of ['place', 'tab', 'area', 'lang']) q.delete(key);
  const rest = q.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${route ?? window.location.hash}`);
}
