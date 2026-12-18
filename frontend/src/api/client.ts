import type {
  AnalysisSummary,
  BankShiftForecastResponse,
  MLPredictionResponse,
  ModelStatusResponse,
  ObservationItem,
  RegionItem,
  SMSPreviewResponse,
  SpectralHistoryResponse,
  WaterHistoryResponse,
} from '../types/canalwatch';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    throw new Error(typeof data?.detail === 'string' ? data.detail : `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getRefreshStatus: () => fetchJson<{ jobs: Record<string, string>; age_seconds: Record<string, number | null> }>('/api/v1/refresh-status'),
  getHealth: () => fetchJson<{ status: string; version?: string; runtime_current?: boolean }>('/api/v1/health'),
  getRegions: () => fetchJson<RegionItem[]>('/api/v1/regions'),
  getBangladeshBasemap: () =>
    fetchJson<any>('/api/v1/reference/bangladesh-basemap?v=20261125-1to1', { cache: 'no-store' }),
  getPlaceLabels: () =>
    fetchJson<any>('/api/v1/basemap/place-labels'),

  getAnalyses: (regionId: string, limit = 100) =>
    fetchJson<AnalysisSummary[]>(
      `/api/v1/analyses?region_id=${encodeURIComponent(regionId)}&limit=${limit}&summary_only=true`
    ),
  getAnalysisDetail: async (analysisId: string) => {
    const raw = await fetchJson<any>(`/api/v1/analyses/${encodeURIComponent(analysisId)}`);
    return raw?.result ? { ...raw.result, ...raw, result: raw.result } : raw;
  },
  getAnalysisGeoJson: (analysisId: string) =>
    fetchJson<GeoJSON.FeatureCollection>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/geojson`),

  // Map reference layers
  getOsmWaterwaysGeoJson: (regionId: string) =>
    fetchJson<GeoJSON.FeatureCollection>(`/api/v1/reference/osm-waterways/${encodeURIComponent(regionId)}/geojson`),
  getOsmWetlandsGeoJson: (regionId: string) =>
    fetchJson<GeoJSON.FeatureCollection>(`/api/v1/reference/osm-wetlands/${encodeURIComponent(regionId)}/geojson`),
  getHydroRiversGeoJson: (regionId: string) =>
    fetchJson<GeoJSON.FeatureCollection>(`/api/v1/reference/hydrorivers/${encodeURIComponent(regionId)}/geojson`),
  getRealErosionGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/real-erosion/geojson'),
  getCegisHotspotsGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/cegis-hotspots/geojson'),
  getCegis2026GeoJson: () => fetchJson<any>('/api/v1/reference/cegis-2026/geojson'),
  getErosionProbabilityGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/erosion-probability/geojson'),
  getBankRiskGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/bank-risk/geojson'),
  getHydroBasinsGeoJson: (regionId: string) =>
    fetchJson<GeoJSON.FeatureCollection>(`/api/v1/reference/hydrobasins/${encodeURIComponent(regionId)}/geojson`),
  getAdminBoundariesGeoJson: (regionId: string) =>
    fetchJson<any>(`/api/v1/reference/admin-boundaries/${encodeURIComponent(regionId)}`),
  getMicrozonesGeoJson: (regionId: string) =>
    fetchJson<GeoJSON.FeatureCollection>(`/api/v1/regions/${encodeURIComponent(regionId)}/microzones`),
  saveMicrozones: (regionId: string, collection: any, adminToken: string) =>
    fetchJson<any>(`/api/v1/regions/${encodeURIComponent(regionId)}/microzones`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/geo+json',
        'X-API-Admin-Token': adminToken,
      },
      body: JSON.stringify(collection),
    }),

  // Satellite scenes & paired-scene runner
  searchScenes: (params: { region_id: string; collection: string; start: string; end: string; max_cloud?: number }) => {
    const q = new URLSearchParams({
      region_id: params.region_id,
      collection: params.collection,
      start: params.start,
      end: params.end,
      ...(params.max_cloud != null ? { max_cloud: String(params.max_cloud) } : {}),
    });
    return fetchJson<{ scenes: Array<Record<string, any>>; notice?: string }>(`/api/v1/scenes?${q}`);
  },
  runAnalysisJob: (payload: {
    region_id: string;
    before: { collection: string; id: string };
    after: { collection: string; id: string };
    sar_before?: { collection: string; id: string };
    sar_after?: { collection: string; id: string };
    mndwi_water_threshold?: number;
  }) =>
    fetchJson<{ job_id: string; analysis_id: string; state: string; status_url: string }>('/api/v1/analyses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getJobStatus: (jobId: string) =>
    fetchJson<{ id: string; state: string; progress: number; message: string; error?: string; result_json?: any }>(
      `/api/v1/jobs/${encodeURIComponent(jobId)}`
    ),

  // PyTorch U-Net ML
  getModelStatus: () => fetchJson<ModelStatusResponse>('/api/v1/models/status'),
  runMlPredict: (analysisId: string) =>
    fetchJson<MLPredictionResponse>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/ml-predict`),

  // Spectral history
  getSpectralHistory: (regionId: string) =>
    fetchJson<SpectralHistoryResponse>(`/api/v1/reference/spectral-history/${encodeURIComponent(regionId)}`),
  startFeatureSpectralHistory: (analysisId: string, featureIndex: number) =>
    fetchJson<any>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/feature-spectral-history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feature_index: featureIndex }),
    }),

  // Hydrology & Context
  getWaterHistory: (regionId: string) =>
    fetchJson<WaterHistoryResponse>(`/api/v1/reference/water-history/${encodeURIComponent(regionId)}`),
  getSurfaceWater: (regionId: string) =>
    fetchJson<any>(`/api/v1/reference/surface-water/${encodeURIComponent(regionId)}`),
  getWeather: (regionId: string) =>
    fetchJson<any>(`/api/v1/weather/${encodeURIComponent(regionId)}`),
  getChirpsRainfall: (regionId: string, start?: string, end?: string) => {
    const params = new URLSearchParams();
    if (start && end) {
      params.set('start', start);
      params.set('end', end);
    }
    const query = params.toString();
    return fetchJson<any>(
      `/api/v1/reference/chirps-rainfall/${encodeURIComponent(regionId)}${query ? `?${query}` : ''}`
    );
  },
  startChirpsRainfallImport: (regionId: string, startDate: string, endDate: string, adminToken: string) =>
    fetchJson<{ job_id: string; state: string; status_url: string }>(
      `/api/v1/reference/chirps-rainfall/${encodeURIComponent(regionId)}/jobs`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Admin-Token': adminToken },
        body: JSON.stringify({ start_date: startDate, end_date: endDate }),
      }
    ),
  getRiverDischarge: (regionId: string) =>
    fetchJson<any>(`/api/v1/reference/river-discharge/${encodeURIComponent(regionId)}`),
  getTerrain: (regionId: string) =>
    fetchJson<any>(`/api/v1/reference/terrain/${encodeURIComponent(regionId)}`),
  getSoil: (regionId: string) =>
    fetchJson<any>(`/api/v1/reference/soil/${encodeURIComponent(regionId)}`),
  getOsmWaterwaysSummary: (regionId: string) =>
    fetchJson<any>(`/api/v1/reference/osm-waterways/${encodeURIComponent(regionId)}`),
  runOsmConnectivityScenario: (regionId: string, longitude: number, latitude: number) =>
    fetchJson<any>(`/api/v1/reference/osm-waterways/${encodeURIComponent(regionId)}/connectivity-scenario`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ longitude, latitude, max_snap_distance_m: 100 }),
    }),

  // CharLife Bank-Shift Forecaster
  runBankShiftForecast: (regionId: string, coordinates: [[number, number], [number, number]], name?: string) =>
    fetchJson<BankShiftForecastResponse>(`/api/v1/reference/bank-shift/${encodeURIComponent(regionId)}/forecast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coordinates, name: name || `${regionId} transect` }),
    }),

  // Community observations & Bangla SMS
  getObservations: (regionId: string, limit = 50) =>
    fetchJson<ObservationItem[]>(`/api/v1/observations?region_id=${encodeURIComponent(regionId)}&limit=${limit}`),
  createObservation: (regionId: string, payload: Record<string, any>) =>
    fetchJson<ObservationItem>(`/api/v1/observations?region_id=${encodeURIComponent(regionId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  uploadObservationPhoto: (observationId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetchJson<{ observation_id: string; photo_url: string; size_bytes: number }>(
      `/api/v1/observations/${encodeURIComponent(observationId)}/photo`,
      { method: 'POST', body: fd }
    );
  },
  reviewObservation: (observationId: string, status: string, adminToken: string) =>
    fetchJson<ObservationItem>(`/api/v1/observations/${encodeURIComponent(observationId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-API-Admin-Token': adminToken },
      body: JSON.stringify({ status }),
    }),
  previewSms: (payload: { region_id: string; language: 'bn' | 'en'; template_id: string; zone_code?: string }) =>
    fetchJson<SMSPreviewResponse>('/api/v1/telephony/sms/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Government Operations, RBAC Case Lifecycle & Continuous MLOps
  getOpsOverview: () => fetchJson<any>('/api/v1/ops/overview'),
  runIngestionCheck: (headers: Record<string, string>) =>
    fetchJson<any>('/api/v1/ops/ingestion-check', { method: 'POST', headers }),
  runRetrainCycle: (headers: Record<string, string>) =>
    fetchJson<any>('/api/v1/ops/retrain-cycle', { method: 'POST', headers }),
  getOpsCases: (regionId?: string) =>
    fetchJson<Array<Record<string, any>>>(
      `/api/v1/ops/cases${regionId ? `?region_id=${encodeURIComponent(regionId)}` : ''}`
    ),
  createOpsCase: (payload: Record<string, any>, headers: Record<string, string>) =>
    fetchJson<Record<string, any>>('/api/v1/ops/cases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    }),
  updateOpsCase: (caseId: string, payload: Record<string, any>, headers: Record<string, string>) =>
    fetchJson<Record<string, any>>(`/api/v1/ops/cases/${encodeURIComponent(caseId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    }),
  getAuditLogs: () => fetchJson<Array<Record<string, any>>>('/api/v1/ops/audit-logs?limit=30'),

  // #1 Click-Anywhere Nationwide Bangladesh AI Screening
  inspectAnywhere: (lat: number, lon: number, radiusKm = 2.5) =>
    fetchJson<any>(
      `/api/v1/anywhere/inspect?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&radius_km=${radiusKm}`
    ),
  launchAnywhereScan: (payload: {
    lat: number;
    lon: number;
    radius_km?: number;
    name?: string;
    module?: 'auto' | 'charlife' | 'canalwatch';
    mode?: 'fusion' | 'sar' | 'optical';
    run_unet?: boolean;
  }) =>
    fetchJson<any>('/api/v1/anywhere/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // #2 Nationwide OSM Human & Infrastructure Exposure
  getAnalysisExposure: (analysisId: string, bufferM = 150) =>
    fetchJson<any>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/exposure?buffer_m=${bufferM}`),
  getExposureBbox: (bbox: [number, number, number, number]) =>
    fetchJson<any>(
      `/api/v1/exposure/bbox?west=${bbox[0]}&south=${bbox[1]}&east=${bbox[2]}&north=${bbox[3]}`
    ),

  // #3 All-Weather Monsoon Optical + Sentinel-1 SAR Auto-Fusion
    runAutoFusionAnalysis: (payload: {
    region_id: string;
    mode: 'fusion' | 'sar' | 'optical';
    start_date?: string;
    end_date?: string;
    max_cloud?: number;
    run_unet?: boolean;
  }) =>
    fetchJson<any>('/api/v1/analyses/auto-fusion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Upgraded Prediction Suite: 14-day Flood Forecast, Canal Filling Predictor & 2D Bank Erosion
  getFloodForecast: (regionId: string) =>
    fetchJson<any>(`/api/v1/forecasts/flood/${encodeURIComponent(regionId)}`),
  getCanalFillForecast: (regionId: string) =>
    fetchJson<any>(`/api/v1/forecasts/canal-fill/${encodeURIComponent(regionId)}`),
  getPondLoss: (regionId: string) =>
    fetchJson<any>(`/api/v1/canal/pond-loss/${encodeURIComponent(regionId)}`),
  getErosion2D: (regionId: string) =>
    fetchJson<any>(`/api/v1/forecasts/erosion-2d/${encodeURIComponent(regionId)}`),
};
