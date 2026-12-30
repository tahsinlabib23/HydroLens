import { say } from '../../i18n/localise';
import { LANDSAT, RADAR, SENTINEL_2 } from './scenes.ts';

/** Names of satellites stay in Latin letters, as their makers write them. */
export function satelliteName(scene: { collection?: string; platform?: string }): string {
  const own = /(sentinel|landsat)-?(\w+)/i.exec(scene.platform || '');
  if (own) return `${own[1][0].toUpperCase()}${own[1].slice(1).toLowerCase()}-${own[2].toUpperCase()}`;
  return { [SENTINEL_2]: 'Sentinel-2', [LANDSAT]: 'Landsat', [RADAR]: 'Sentinel-1' }[scene.collection || ''] ?? say('Satellite', 'স্যাটেলাইট');
}
