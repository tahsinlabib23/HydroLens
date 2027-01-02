export type ModuleId = 'charlife' | 'canalwatch';
export type NavTab = 'overview' | 'area' | 'review' | 'hydrology' | 'community' | 'ops';
export type MapViewMode = 'bangladesh' | 'pilot';

export type LayerKey =
  | 'water-loss'
  | 'new-water'
  | 'ml-prob'
  | 'osm-waterways'
  | 'osm-wetlands'
  | 'real-erosion'
  | 'cegis-hotspots'
  | 'cegis-2026'
  | 'erosion-probability'
  | 'bank-risk'
  | 'canal-fill-risk'
  | 'pond-loss'
  | 'admin-boundaries'
  | 'detail'
  | 'high-vv'
  | 'aoi'
  | 'microzones'
  | 'field-reports'
  | 'flow'
  | 'places';

export interface RegionItem {
  id: string;
  label: string;
  module: ModuleId;
  upazila: string;
  district: string;
  label_bn?: string | null;
  upazila_bn?: string | null;
  district_bn?: string | null;
  /** the English name, kept when the page is in Bangla */
  district_en?: string | null;
  /** English label, kept when `label` is shown in Bangla */
  label_en?: string;
  center: [number, number];
  /** the watched box: west, south, east, north */
  bbox?: [number, number, number, number];
  map_zoom?: number;
  aoi_notice?: string;
  /** 'visitor_scan': not listed for others until an official approves it */
  aoi_source?: string;
  /** false: no stored riverbank lines, so the bank prediction tool cannot work here */
  has_bank_history?: boolean;
  /** why results at this place should not be relied on */
  caution?: string;
  caution_bn?: string;
  geometry_json: GeoJSON.FeatureCollection | GeoJSON.Feature | GeoJSON.Geometry;
}

export interface AreaMetric {
  area_hectares?: number | null;
  area_m2?: number | null;
  area_decimal_estimate?: number | null;
  area_katha_estimate?: number | null;
}

export interface AnalysisSummary {
  id: string;
  region_id: string;
  status: string;
  created_at: string;
  before?: { id?: string; collection?: string; datetime?: string };
  after?: { id?: string; collection?: string; datetime?: string };
  after_datetime?: string | null; // the short list gives only this
  metrics?: Record<string, any>;
  data_quality?: Record<string, any>;
  fusion?: Record<string, any>;
  historical_surface_water_context?: Record<string, any>;
  limitations?: string[];
  prediction?: { reason?: string };
  crop_advisory?: { reason?: string };
  legal_evidence?: { reason?: string };
}

export interface MLPredictionResponse {
  status?: string;
  model_name?: string;
  model_type?: string;
  architecture?: string;
  device?: string;
  notice?: string;
  caveat?: string;
  checkpoint?: string;
  summary?: Record<string, any>;
  geojson?: GeoJSON.FeatureCollection;
  features?: GeoJSON.Feature[];
}

export interface AblationEntry {
  version: string;
  checkpoint: string;
  loss?: string;
  val_miou?: number | null;
  test_miou?: number | null;
  test_pixel_accuracy?: number | null;
  per_class_iou?: Record<string, number>;
}

export interface ModelStatusResponse {
  models?: Array<Record<string, any>>;
  active_model?: Record<string, any>;
  pytorch_available?: boolean;
  unet_checkpoint?: string | null;
  unet_ablation?: AblationEntry[];
  notice?: string;
  [key: string]: any;
}

export interface SpectralHistoryPoint {
  period: string;
  status: string;
  acquisition_datetime?: string;
  cloud_cover_percent?: number | null;
  valid_coverage_percent?: number | null;
  mndwi_mean?: number | null;
  ndvi_mean?: number | null;
  ndbi_mean?: number | null;
  bsi_mean?: number | null;
  water_share_percent?: number | null;
}

export interface SpectralHistoryResponse {
  history?: {
    region_id?: string;
    period_start?: string;
    period_end?: string;
    months_with_50_percent_coverage?: number;
    points?: SpectralHistoryPoint[];
    notice?: string;
  };
  active_job?: { id: string; state: string; progress: number; message: string };
}

export interface WaterHistoryResponse {
  status?: string;
  annual_history?: Array<{
    period: string;
    water_area_ha?: number | null;
    water_share_of_observed_percent?: number | null;
    observed_coverage_percent?: number | null;
    observed_area_ha?: number | null;
    seasonal_water_area_ha?: number | null;
    permanent_water_area_ha?: number | null;
  }>;
  monthly_history?: Array<{
    period: string;
    water_area_ha?: number | null;
    water_share_of_observed_percent?: number | null;
    observed_coverage_percent?: number | null;
    observed_area_ha?: number | null;
  }>;
  annual_available_count?: number;
  annual_expected_count?: number;
  monthly_available_count?: number;
  monthly_expected_count?: number;
  annual_water_area_trend?: Record<string, unknown> | null;
  notice?: string;
  scope?: string;
  [key: string]: any;
}

export interface BankShiftForecastResponse {
  status?: string;
  region_id?: string;
  model?: string;
  horizons?: Array<{
    horizon_label: string;
    days: number;
    predicted_shift_m: number;
    lower_m: number;
    upper_m: number;
    predicted_coordinate_wgs84?: [number, number];
  }>;
  backtest?: Record<string, any>;
  historical_series?: Array<{ year: number; shoreline_position_m: number }>;
  notice?: string;
  [key: string]: any;
}

export interface ObservationItem {
  id: string;
  region_id: string;
  reporter?: string;
  category: string;
  note: string | null; // null for visitors until an official has checked the report
  status: string;
  source: string;
  observed_at?: string;
  created_at: string;
  accuracy_m?: number | null;
  microzone_code?: string | null;
  microzone_label?: string | null;
  photo_path?: string | null;
  geometry_json?: GeoJSON.Geometry | null;
  /** what became of it: see utils/reportProgress.ts */
  progress?: string;
}

/** A case form filled in from a checked citizen report. */

export interface SMSPreviewResponse {
  provider?: string;
  region_id?: string;
  language?: string;
  template?: string;
  body?: string;
  message?: string;
  character_count?: number;
  segments?: number;
  estimated_segments?: number;
  encoding?: string;
  notice?: string;
}

export interface SearchRegionResult {
  name: string;
  subtitle?: string;
  kind?: string;
  center?: [number, number];
  bounds?: [number, number, number, number];
  id?: string;
  pilot?: RegionItem;
  nearestPilot?: { id: string; label: string; km: number } | null;
}

// Global handle exposed by /bangladesh-map.js
export interface CanalWatchDrawGroup {
  clearLayers(): void;
  addMarker(lat: number, lng: number, style?: Record<string, any>, tooltip?: string, popup?: string): void;
  addPolyline(latlngs: Array<[number, number]>, style?: Record<string, any>, tooltip?: string, popup?: string): void;
  addPolygon(latlngs: Array<[number, number]>, style?: Record<string, any>, tooltip?: string, popup?: string): void;
  addRectangle(bounds: [[number, number], [number, number]], style?: Record<string, any>, tooltip?: string, popup?: string): void;
  addBadge(lat: number, lng: number, text: string, style?: Record<string, any>, tooltip?: string, popup?: string): void;
}

export interface CanalWatchMapInstance {
  setBasemap(data: any): void;
  setPlaceLabels(data: any): void;
  setLanguage(lang: 'en' | 'bn'): void;
  setPilots(pilots: RegionItem[], activeId: string): void;
  setLayer(name: string, geojson: any, options?: Record<string, any>): void;
  removeLayer(name: string): void;
  setLayerVisible(name: string, visible: boolean): void;
  createDrawGroup(name: string, zIndex?: number): CanalWatchDrawGroup;
  fitBangladesh(animate?: boolean): void;
  setView(center: [number, number], zoom: number): void;
  zoomIn(): void;
  zoomOut(): void;
  invalidateSize(): void;
  closePopup(): void;
  exportPNG(filename: string, title?: string): void;
  searchRegions(query: string, limit?: number): SearchRegionResult[];
  focusRegionResult(item: SearchRegionResult): void;
  on(event: string, handler: (evt: { latlng: { lat: number; lng: number } }) => void): void;
  off(event: string, handler: (evt: { latlng: { lat: number; lng: number } }) => void): void;
  setDoubleClickZoom(enabled: boolean): void;
  pickCenter?(): { lat: number; lng: number };
  /** Leaflet map only */
  setObservedWater?(url: string | null): void;
  getContainer(): HTMLElement;
}

declare global {
  interface Window {
    CanalWatchMap?: new (
      containerId: string | HTMLElement,
      options?: {
        center?: [number, number];
        zoom?: number;
        onPilotSelect?: (pilot: RegionItem) => void;
      }
    ) => CanalWatchMapInstance;
  }
}
