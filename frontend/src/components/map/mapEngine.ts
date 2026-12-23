// Which map the app uses:
//   'leaflet'  Leaflet with our own Bangladesh street map file (leafletMap.ts)
//   'classic'  the earlier self-drawn map (/bangladesh-map.js), kept unchanged so we can go back to it
// To go back for good, change DEFAULT_MAP_ENGINE and rebuild. To compare, open the site with ?map=classic or ?map=leaflet.
export type MapEngine = 'leaflet' | 'classic';

export const DEFAULT_MAP_ENGINE: MapEngine = 'leaflet';

export function chosenMapEngine(search: string): MapEngine {
  const asked = new URLSearchParams(search).get('map');
  return asked === 'classic' || asked === 'leaflet' ? asked : DEFAULT_MAP_ENGINE;
}
