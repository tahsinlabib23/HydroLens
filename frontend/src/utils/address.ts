import type { NavTab } from '../types/canalwatch';

/** What the address of a page says: /?place=sariakandi&tab=review, or /?tab=area&area=5.1. The map engine has its own ?map=. */
export interface PageAddress { place: string; tab: NavTab; area: string }

const TABS: NavTab[] = ['overview', 'area', 'review', 'hydrology', 'community', 'ops'];

export function readAddress(search: string): PageAddress {
  const q = new URLSearchParams(search);
  const tab = q.get('tab') as NavTab;
  const area = q.get('area') || '';
  return { place: q.get('place') || '', tab: TABS.includes(tab) ? tab : area ? 'area' : 'overview', area };
}

/** Only what differs from the front page; other parts of the address stay, except the language of an opened link. */
export function writeAddress(search: string, page: PageAddress): string {
  const q = new URLSearchParams(search);
  q.delete('lang');
  const set = (key: string, value: string) => (value ? q.set(key, value) : q.delete(key));
  set('place', page.place);
  set('tab', page.tab === 'overview' ? '' : page.tab);
  set('area', page.tab === 'area' ? page.area : '');
  const text = q.toString();
  return text ? `?${text}` : '';
}
