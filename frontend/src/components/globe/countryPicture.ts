/** Our own satellite picture of Bangladesh with a soft edge (tools/build_globe_assets.py), drawn in Web Mercator. */
export const COUNTRY_PICTURE = new URL('../../assets/globe/bangladesh.webp', import.meta.url).href;
/** Its corners, in degrees. */
export const COUNTRY_BOX = { west: 87.5390625, east: 93.1640625, south: 20.3034175, north: 27.0591258 };
export const mercator = (lat: number) => Math.atanh(Math.sin((lat * Math.PI) / 180));
