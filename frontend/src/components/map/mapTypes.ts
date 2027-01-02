import type { LayerKey } from '../../types/canalwatch';

/** The ground the map is drawn on: the satellite picture, or the dark street chart when the server has a street map. */
export type MapGround = 'satellite' | 'chart';

/** Something the user can do about what they pressed. */
export type FeatureAction =
  | { do: 'compare' }
  | { do: 'history'; analysisId: string; index: number }
  | { do: 'zoom' }
  | { do: 'report' }
  | { do: 'open-place'; regionId: string };

/** What was pressed on the map, in words, made from the backend's own properties (see featureCards.ts). */
export interface FeatureCard {
  tone: 'loss' | 'gain' | 'ai' | 'water' | 'wetland' | 'risk' | 'report' | 'place' | 'zone';
  /** the mark this very shape has on the map, where the layer has more than one */
  mark?: Pick<LegendRow, 'colour' | 'mark'>;
  title: string;
  /** One or two plain sentences: what was seen, and between which dates. */
  text?: string;
  facts: Array<[label: string, value: string]>;
  /** How far this can be trusted. Always there for satellite, AI and forecast results. */
  caution?: string;
  source?: string;
  photo?: { url: string; alt: string };
  link?: { href: string; label: string };
  actions: FeatureAction[];
}

export interface MapPick {
  /** Stays the same while the same thing is picked: layer and number of the shape. */
  key: string;
  layer: LayerKey | 'waterway';
  at: [lng: number, lat: number];
  card: FeatureCard;
}

export interface MapStatus {
  engine: 'leaflet' | 'classic' | 'none';
  hasSatellite: boolean;
  hasStreets: boolean;
  /** the first picture is on screen */
  ready: boolean;
  /** the river of the later picture of the open check is drawn */
  riverSeen: boolean;
}

/** Pixels at each edge that are covered by panels: the map keeps what it shows clear of them. */
export interface MapInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** One row of a legend: the mark exactly as it is drawn on the map. */
export interface LegendRow {
  colour: string;
  /** how the area or line is filled, so that colour is never the only difference */
  mark: 'fill' | 'hatch' | 'waves' | 'outline' | 'dashed' | 'line' | 'broken-line' | 'dot' | 'ring' | 'pin' | 'stripes';
  label: string;
}

/** What the layer panel, the legend and the map say about one layer. Built by layerCatalog.ts. */
export interface LayerInfo {
  key: LayerKey;
  name: string;
  /** 'change': what the satellite check found. 'water': rivers, canals, wetlands. 'risk': forecasts and yearly rates. 'people': reports and watch zones. 'lines': borders and frames. */
  group: 'change' | 'water' | 'risk' | 'people' | 'lines';
  /** the modules in which the layer is offered; the other module does not list it */
  modules: ReadonlyArray<'charlife' | 'canalwatch'>;
  legend: LegendRow[];
  /** what it shows, in one or two plain sentences */
  about: string;
  /** what it cannot tell, or how sure it is */
  limits?: string;
  source?: string;
}
