import L from 'leaflet';
import { namedFlavor } from '@protomaps/basemaps';
import { PMTiles } from 'pmtiles';
import { LineSymbolizer, PolygonSymbolizer, exp, labelRules, leafletLayer, paintRules, type Feature, type PaintRule } from 'protomaps-leaflet';

export const STREET_MAP_URL = '/api/v1/reference/basemap/bangladesh.pmtiles';
export const RIVERS_URL = '/api/v1/reference/basemap/rivers.pmtiles';
const RIVERS_LEVELS = [9, 13]; // farther out the street map's own rivers read better; closer in, the finest tiles are enlarged

export const CHART = { land: '#0b2023', water: '#134b55', outside: '#04100f' } as const;

/** The street map in the colours of a river at night. */
const NIGHT = {
  ...namedFlavor('dark'),
  background: CHART.water,
  earth: CHART.land,
  water: CHART.water,
  park_a: '#0d2a26', park_b: '#0d2a26', wood_a: '#0d2b25', wood_b: '#0d2b25', scrub_a: '#0c2825', scrub_b: '#0c2825',
  glacier: '#12302f', sand: '#1d312c', beach: '#22362e', hospital: '#102528', industrial: '#0e2528', school: '#102729', pedestrian: '#0f272a',
  aerodrome: '#0f272a', runway: '#17363a', zoo: '#0d2a26', military: '#0f2527', buildings: '#15343a',
  tunnel_other_casing: CHART.land, tunnel_minor_casing: CHART.land, tunnel_link_casing: CHART.land, tunnel_major_casing: CHART.land, tunnel_highway_casing: CHART.land,
  minor_service_casing: CHART.land, minor_casing: CHART.land, link_casing: CHART.land, major_casing_early: CHART.land, major_casing_late: CHART.land,
  highway_casing_early: CHART.land, highway_casing_late: CHART.land,
  other: '#1b3d42', minor_service: '#1a3a3f', minor_a: '#24484d', minor_b: '#21444a', link: '#33595d', major: '#3a6266', highway: '#5a7f7e',
  railway: '#41666a', boundaries: '#5f8583',
  bridges_other_casing: CHART.land, bridges_minor_casing: CHART.land, bridges_link_casing: CHART.land, bridges_major_casing: CHART.land, bridges_highway_casing: CHART.land,
  bridges_other: '#28494e', bridges_minor: '#2a5055', bridges_link: '#3b6266', bridges_major: '#4a7376', bridges_highway: '#6b908e',
  roads_label_minor: '#8fb0ac', roads_label_minor_halo: CHART.land, roads_label_major: '#a9c4c0', roads_label_major_halo: CHART.land,
  ocean_label: '#6fb4ba', subplace_label: '#8fb0ac', subplace_label_halo: CHART.land, city_label: '#dff0ec', city_label_halo: CHART.land,
  state_label: '#7f9f9b', state_label_halo: CHART.land, country_label: '#7f9f9b', address_label: '#7f9f9b', address_label_halo: CHART.land,
};

const onTop = (rule: { dataLayer: string }) => rule.dataLayer === 'roads' || rule.dataLayer === 'buildings';
const COMMON = { url: STREET_MAP_URL, maxDataZoom: 14, noWrap: true };

/** The dark street chart: ground and roads apart, so that the rivers seen by satellite can lie between them. */
export function streetChart(lang: 'en' | 'bn'): L.Layer[] {
  const paint = paintRules(NIGHT as any);
  // place names come from our own Bangladesh list, so none are cut off at the border
  const labels = labelRules(NIGHT as any, lang).filter((rule) => rule.dataLayer !== 'places');
  return [
    leafletLayer({ ...COMMON, paintRules: paint.filter((r) => !onTop(r)), labelRules: labels.filter((r) => !onTop(r)), backgroundColor: NIGHT.background }),
    leafletLayer({ ...COMMON, paintRules: paint.filter(onTop), labelRules: labels.filter(onTop), pane: 'roads' } as any),
  ] as unknown as L.Layer[];
}

const kindIs = (...kinds: string[]) => (_: number, f?: Feature) => kinds.includes(String(f?.props.kind));
const road = (colour: string, minzoom: number, widths: number[][], ...kinds: string[]): PaintRule[] => [
  { dataLayer: 'roads', minzoom, filter: kindIs(...kinds), symbolizer: new LineSymbolizer({ color: 'rgba(4,16,15,0.55)', width: (z: number) => exp(1.6, widths)(z) + 1.8 }) },
  { dataLayer: 'roads', minzoom, filter: kindIs(...kinds), symbolizer: new LineSymbolizer({ color: colour, width: exp(1.6, widths) }) },
];

/** Thin light roads and house outlines over the satellite picture, for finding one's way close up. */
export function roadsOverPicture(): L.Layer {
  return leafletLayer({
    ...COMMON,
    pane: 'roads',
    paintRules: [
      { dataLayer: 'buildings', minzoom: 15, symbolizer: new PolygonSymbolizer({ fill: 'rgba(255,255,255,0.05)', stroke: 'rgba(255,255,255,0.34)', width: 0.8 }) },
      ...road('rgba(255,246,228,0.36)', 15, [[15, 0.7], [18, 3]], 'minor_road', 'path', 'other'),
      ...road('rgba(255,246,228,0.5)', 12, [[12, 0.8], [18, 4]], 'major_road', 'medium_road'),
      ...road('rgba(255,240,208,0.68)', 12, [[12, 1.2], [18, 5]], 'highway'),
      { dataLayer: 'roads', minzoom: 12, filter: kindIs('rail'), symbolizer: new LineSymbolizer({ color: 'rgba(255,255,255,0.5)', width: 1, dash: [6, 4] }) },
    ],
    labelRules: [],
  } as any) as unknown as L.Layer;
}

/** False where the server does not have the file. A server with an older app sends its web page for unknown addresses. */
export async function mapFileAvailable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-6' } });
    if (res.status !== 206) {
      await res.body?.cancel();
      return false;
    }
    return (await res.text()) === 'PMTiles';
  } catch {
    return false;
  }
}

/** Rivers as satellites saw them last dry season (scripts/build_river_map.py), over the chart's older rivers. */
export class RiverLayer extends L.GridLayer {
  private file = new PMTiles(RIVERS_URL);

  constructor() {
    super({ pane: 'rivers', noWrap: true, minZoom: RIVERS_LEVELS[0], maxNativeZoom: RIVERS_LEVELS[1], maxZoom: 22 });
  }

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    void this.paint(canvas, coords).then(() => done(undefined, canvas), (error) => done(error, canvas));
    return canvas;
  }

  private async paint(canvas: HTMLCanvasElement, { x, y, z }: L.Coords) {
    const tile = await this.file.getZxy(z, x, y);
    if (!tile) return; // no river here
    const picture = await createImageBitmap(new Blob([tile.data], { type: 'image/png' }));
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(picture, 0, 0, 256, 256);
    picture.close();
    // the file has the light map's land and water; the bluer of the two is water
    const pixels = ctx.getImageData(0, 0, 256, 256);
    const d = pixels.data;
    for (let i = 0; i < d.length; i += 4) {
      const water = d[i + 2] > d[i] + 14;
      [d[i], d[i + 1], d[i + 2]] = water ? [19, 75, 85] : [11, 32, 35];
    }
    ctx.putImageData(pixels, 0, 0);
  }
}
