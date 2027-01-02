import { errorText } from '../utils/errors';
import type { PlaceAnswer, PlaceFacts } from '../utils/placeAnswer';
import type {
  AnalysisSummary,
  BankShiftForecastResponse,
  MLPredictionResponse,
  ModelStatusResponse,
  NavTab,
  ObservationItem,
  RegionItem,
  SMSPreviewResponse,
  SpectralHistoryResponse,
  WaterHistoryResponse,
} from '../types/canalwatch';

export interface ScannedPlace {
  id: string;
  label: string;
  label_bn?: string | null;
  district: string;
  district_bn?: string | null;
  state: 'waiting' | 'listed' | 'removed';
  created_at: string;
}
type Both<T> = { en: T; bn: T };
export interface AreaBrief {
  id: string; kind: 'union' | 'upazila' | 'district' | 'place';
  name: string; name_bn: string; within: string; within_bn: string; warnings: number;
}
export interface AreaSpot {
  code: string; kind: 'bank' | 'pond'; site: string; lat: number; lon: number; directions: string;
  name_en: string; name_bn: string; why_en: string; why_bn: string; where_en: string; where_bn: string;
}
/** A union, upazila, district or watched place with its warnings (canalwatchai/controllers/areas_controller.py). */
export interface AreaPage extends Omit<AreaBrief, 'warnings'> {
  lat: number; lon: number;
  above: AreaBrief[]; below: AreaBrief[];
  banks: (NonNullable<PlaceFacts['banks']> & { change: null | { from: number; to: number; measured: number; lost_over_50m: number } }) | null;
  ponds: PlaceFacts['ponds'];
  nearest_place: null | { id: string; label: string; label_bn: string | null; km: number };
  answer: Both<PlaceAnswer>; message: Both<string>; checks: Both<string>;
  visits: { bank: AreaSpot[]; pond: AreaSpot[] };
}
export interface FieldSpot extends AreaSpot { outcomes: Array<{ id: string } & Both<string>> }
export interface FieldCheckRow { id: string; spot_code: string; checked_on: string; actor_name: string; note: string | null; outcome_en: string; outcome_bn: string }
export interface PublicSummaryDoc {
  districts: Array<{ name: string; name_bn: string; reports: number; checked: number; cases: number; working: number; resolved: number; false_alarm: number }>;
  agencies: Array<{ name: string; cases: number; working: number; resolved: number; false_alarm: number }>;
}
type Named = { id: string; name: string; name_bn: string };
export interface OpenDataDoc {
  counts: Record<'banks' | 'ponds' | 'places' | 'reports', number>; districts: Named[]; rivers: Named[]; sources: string;
  ogc_url: string; wms_url: string; rss_url: string; json_feed_url: string;
}
export type Role = 'field_inspector' | 'upazila_reviewer' | 'agency_admin';
export interface SessionUser { id: string; username: string; name: string; agency: string | null; role: Role; must_change_password: boolean }
export interface Account extends SessionUser { active: boolean; created_at: string; last_login_at: string | null }

/** The server's short code is kept in `code`; the message is ready to show. */
export class ApiError extends Error {
  /** `waitS`: how many seconds the server asks us to wait, when it says so. */
  constructor(message: string, readonly code: string, readonly status: number, readonly waitS: number | null = null) {
    super(message);
  }
}

/** What the server itself said, before translation: for recognising a known refusal. */
export const rawReason = (error: unknown): string => (error instanceof ApiError ? error.code : error instanceof Error ? error.message : String(error));

/** The request did not get through: no connection, or nothing running behind the address. */
export const isOffline = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 0 || (error.status >= 502 && error.status <= 504);

export const sendJson = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

// a report's photo can be added only with the key its sender was given
const photoKeys = new Map<string, string>();

// Two parts of the page that ask the same question at the same time share one answer.
const asking = new Map<string, Promise<unknown>>();

function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  if (init?.method && init.method !== 'GET') {
    // what was asked before a change was made may not answer a question asked after it
    asking.clear();
    return request<T>(url, init).finally(() => asking.clear());
  }
  const open = asking.get(url) as Promise<T> | undefined;
  if (open) return open;
  const answer: Promise<T> = request<T>(url, init).finally(() => asking.get(url) === answer && asking.delete(url));
  asking.set(url, answer);
  return answer;
}

/** Short questions that are asked again by themselves anyway: a slow answer is given up soon and not repeated here. */
const QUICK = /^\/api\/v1\/(jobs\/|refresh-status|health$|auth\/me$)/;

/** How long an answer may take. Some questions make the server ask others first, and uploads need time on a weak line. */
export function patience(url: string, method = 'GET'): number {
  if (QUICK.test(url)) return 20_000;
  if (/^\/api\/v1\/observations\/[^/]+\/photo$/.test(url)) return 600_000; // half a megabyte over 2G
  return method === 'GET' && !url.endsWith('/ml-predict') ? 90_000 : 180_000;
}

/** Waits before a question is asked again after a broken connection or a gateway without an answer. */
const AGAIN_AFTER_MS = [500, 1500];

/** Only questions are repeated. Something that changes data is sent once: the first one may have arrived. */
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const repeatable = (!init?.method || init.method === 'GET') && !QUICK.test(url) && !url.endsWith('/ml-predict');
  for (let turn = 0; ; turn += 1) {
    try {
      return await once<T>(url, init);
    } catch (error) {
      const passing = error instanceof ApiError && (error.code === 'offline' || error.status === 502 || error.status === 504);
      const wait = AGAIN_AFTER_MS[turn];
      if (!repeatable || !passing || wait === undefined || globalThis.navigator?.onLine === false) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait * (1 + Math.random() * 0.3)));
    }
  }
}

async function once<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  let text: string;
  const stop = new AbortController();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    stop.abort();
  }, patience(url, init?.method));
  try {
    res = await fetch(url, { ...init, signal: stop.signal });
    text = await res.text(); // the connection can also break while the answer is being read
  } catch {
    const code = late ? 'timeout' : 'offline';
    throw new ApiError(errorText(code), code, 0);
  } finally {
    clearTimeout(timer);
  }
  let data: any = null;
  let readable = true;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    readable = false;
    // the bare "Internal Server Error" or the web page of a proxy is no message for people
    data = res.status >= 500 || text.trimStart().startsWith('<') ? null : { detail: text };
  }
  if (!res.ok) {
    const code = typeof data?.detail === 'string' && data.detail ? data.detail : res.status === 422 ? 'bad_form' : res.status >= 500 ? 'server_error' : `Request failed (${res.status})`;
    if (code === 'login_required') window.dispatchEvent(new Event('login-ended'));
    const wait = Number(res.headers.get('Retry-After'));
    throw new ApiError(errorText(code, res.status), code, res.status, wait > 0 ? wait : null);
  }
  // a web page or cut-off text with the status 200: something between us and the server answered, or the answer broke
  if (!readable) throw new ApiError(errorText('server_error'), 'server_error', 502);
  return data as T;
}

export interface JobStatus {
  id: string;
  state: string;
  progress: number;
  message: string;
  error?: string | null;
  result_json?: any;
}

export type AssistantAction = { place_id?: string; section?: NavTab; lat?: number; lon?: number };

export const api = {
  getOpenData: () => fetchJson<OpenDataDoc>('/api/v1/open-data'),
  getPublicSummary: () => fetchJson<PublicSummaryDoc>('/api/v1/public-summary'),
  getReportProgress: (code: string) =>
    fetchJson<{ category: string; sent_on: string; progress: string }>(`/api/v1/observations/progress?code=${encodeURIComponent(code)}`),
  searchAreas: (q: string) => fetchJson<AreaBrief[]>(`/api/v1/areas/search?q=${encodeURIComponent(q)}`),
  getAreaDistricts: () => fetchJson<AreaBrief[]>('/api/v1/areas/districts'),
  getArea: (id: string) => fetchJson<AreaPage>(`/api/v1/areas/${encodeURIComponent(id)}`),
  getAreaAt: (lat: number, lon: number) => fetchJson<AreaPage>('/api/v1/areas/at', sendJson('POST', { lat, lon })),
  getFieldScore: () => fetchJson<{ text: Both<string> }>('/api/v1/field-checks/score'),
  getFieldChecks: () => fetchJson<FieldCheckRow[]>('/api/v1/ops/field-checks'),
  getFieldSpot: (code: string) => fetchJson<FieldSpot>(`/api/v1/ops/field-checks/spot/${encodeURIComponent(code)}`),
  addFieldCheck: (body: { code: string; outcome: string; checked_on: string; note: string | null }) =>
    fetchJson<FieldCheckRow>('/api/v1/ops/field-checks', sendJson('POST', body)),
  getScannedPlaces: () => fetchJson<ScannedPlace[]>('/api/v1/ops/scanned-places'),
  setPlaceListed: (id: string, listed: boolean) => fetchJson<{ id: string }>(`/api/v1/ops/scanned-places/${encodeURIComponent(id)}`, sendJson('PATCH', { listed })),
  getSuggestedPair: ({ max_cloud, ...params }: { region_id: string; collection: string; start: string; end: string; max_cloud?: number }) =>
    fetchJson<{ before: Record<string, any> | null; after: Record<string, any> | null }>(`/api/v1/scenes/suggested-pair?${new URLSearchParams({ ...params, ...(max_cloud === undefined ? {} : { max_cloud: String(max_cloud) }) })}`),
  me: () => fetchJson<{ user: SessionUser | null }>('/api/v1/auth/me'),
  login: (username: string, password: string) =>
    fetchJson<{ user: SessionUser }>('/api/v1/auth/login', sendJson('POST', { username, password })),
  logout: () => fetchJson<{ user: null }>('/api/v1/auth/logout', sendJson('POST')),
  changePassword: (current_password: string, new_password: string) =>
    fetchJson<{ user: SessionUser }>('/api/v1/auth/password', sendJson('POST', { current_password, new_password })),
  getAccounts: () => fetchJson<Account[]>('/api/v1/auth/accounts'),
  addAccount: (body: { username: string; name: string; agency: string; role: Role }) =>
    fetchJson<{ account: Account; temporary_password: string }>('/api/v1/auth/accounts', sendJson('POST', body)),
  changeAccount: (id: string, body: { role?: Role; active?: boolean }) =>
    fetchJson<Account>(`/api/v1/auth/accounts/${encodeURIComponent(id)}`, sendJson('PATCH', body)),
  resetPassword: (id: string) =>
    fetchJson<{ temporary_password: string }>(`/api/v1/auth/accounts/${encodeURIComponent(id)}/reset-password`, sendJson('POST')),
  askAssistant: (body: { message: string; history: Array<{ role: 'user' | 'model'; text: string }>; lang: 'en' | 'bn'; place_id: string }) =>
    fetchJson<{ answer: string; action: AssistantAction | null; sources: string[] }>('/api/v1/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  /** Whether this server has the assistant switched on. */
  getAssistantStatus: () => fetchJson<{ enabled: boolean }>('/api/v1/assistant/status'),
  getRefreshStatus: () => fetchJson<{ jobs: Record<string, string>; age_seconds: Record<string, number | null> }>('/api/v1/refresh-status'),
  getHealth: () => fetchJson<{ status: string; version?: string; runtime_current?: boolean; privacy_contact?: string | null; report_keep_months?: number }>('/api/v1/health'),
  getRegions: () => fetchJson<RegionItem[]>('/api/v1/regions'),
  getRegion: (id: string) => fetchJson<RegionItem>(`/api/v1/regions/${encodeURIComponent(id)}`),
  getBangladeshBasemap: () =>
    fetchJson<any>('/api/v1/reference/bangladesh-basemap?v=20261226-osm', { cache: 'no-store' }),
  getPlaceLabels: () =>
    fetchJson<any>('/api/v1/basemap/place-labels'),

  getAnalyses: (regionId: string, limit = 100) =>
    fetchJson<AnalysisSummary[]>(
      `/api/v1/analyses?region_id=${encodeURIComponent(regionId)}&limit=${limit}&summary_only=true`
    ),
  /** Saved checks of every place, newest first (the globe shows how many each place has). */
  getRecentAnalyses: (limit = 200) => fetchJson<AnalysisSummary[]>(`/api/v1/analyses?limit=${limit}&summary_only=true`),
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
  getRealErosionGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/real-erosion/geojson'),
  getCegisHotspotsGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/cegis-hotspots/geojson'),
  getCegis2026GeoJson: () => fetchJson<any>('/api/v1/reference/cegis-2026/geojson'),
  getErosionProbabilityGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/erosion-probability/geojson'),
  getBankRiskGeoJson: () => fetchJson<GeoJSON.FeatureCollection>('/api/v1/reference/bank-risk/geojson'),
  getAdminBoundariesGeoJson: (regionId: string) =>
    fetchJson<any>(`/api/v1/reference/admin-boundaries/${encodeURIComponent(regionId)}`),
  getMicrozonesGeoJson: (regionId: string) =>
    fetchJson<GeoJSON.FeatureCollection>(`/api/v1/regions/${encodeURIComponent(regionId)}/microzones`),
  saveMicrozones: (regionId: string, collection: any) =>
    fetchJson<any>(`/api/v1/regions/${encodeURIComponent(regionId)}/microzones`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/geo+json' },
      body: JSON.stringify(collection),
    }),

  // Satellite scenes & paired-scene runner
  searchScenes: (params: { region_id: string; collection: string; start: string; end: string; max_cloud?: number; limit?: number }) => {
    const q = new URLSearchParams({
      region_id: params.region_id,
      collection: params.collection,
      start: params.start,
      end: params.end,
      ...(params.max_cloud != null ? { max_cloud: String(params.max_cloud) } : {}),
      ...(params.limit != null ? { limit: String(params.limit) } : {}),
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
  getJobStatus: (jobId: string) => fetchJson<JobStatus>(`/api/v1/jobs/${encodeURIComponent(jobId)}`),

  // PyTorch U-Net ML
  getModelStatus: () => fetchJson<ModelStatusResponse>('/api/v1/models/status'),
  runMlPredict: (analysisId: string) =>
    fetchJson<MLPredictionResponse>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/ml-predict`),

  // Spectral history
  getSpectralHistory: (regionId: string) =>
    fetchJson<SpectralHistoryResponse>(`/api/v1/reference/spectral-history/${encodeURIComponent(regionId)}`),
  /** The two years of a whole place. The histories of single spots are read from the same pictures, so this comes first. */
  startSpectralHistory: (regionId: string) =>
    fetchJson<{ job_id: string; state: string }>(`/api/v1/reference/spectral-history/${encodeURIComponent(regionId)}/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ months: 24 }),
    }),
  startFeatureSpectralHistory: (analysisId: string, featureIndex: number) =>
    fetchJson<any>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/feature-spectral-history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feature_index: featureIndex }),
    }),

  // Hydrology & Context
  getWaterHistory: (regionId: string) =>
    fetchJson<WaterHistoryResponse>(`/api/v1/reference/water-history/${encodeURIComponent(regionId)}`),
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
  /** NASA IMERG daily satellite rain; `status` says when no days are installed on this server. */
  getSatelliteRainfall: (regionId: string) => fetchJson<any>(`/api/v1/reference/satellite-rainfall/${encodeURIComponent(regionId)}`),
  /** Government rain gauges near the place (slow: the server asks BAMIS). */
  getRainGauges: (regionId: string) => fetchJson<any>(`/api/v1/reference/rainfall-observations/${encodeURIComponent(regionId)}`),
  /** How often each spot held water, 1984–2024. */
  getSurfaceWater: (regionId: string) => fetchJson<any>(`/api/v1/reference/surface-water/${encodeURIComponent(regionId)}`),
  /** How long land has gone without water, by month and by year. */
  getWaterPersistence: (regionId: string) => fetchJson<any>(`/api/v1/reference/water-persistence/${encodeURIComponent(regionId)}`),
  getNisar: (regionId: string) => fetchJson<any>(`/api/v1/reference/nisar/${encodeURIComponent(regionId)}`),
  getProviders: () => fetchJson<Record<string, any>>('/api/v1/providers'),
  getForecastScorecard: () => fetchJson<any>('/api/v1/forecast-log/scorecard'),
  startChirpsRainfallImport: (regionId: string, startDate: string, endDate: string) =>
    fetchJson<{ job_id: string; state: string; status_url: string }>(
      `/api/v1/reference/chirps-rainfall/${encodeURIComponent(regionId)}/jobs`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ start_date: startDate, end_date: endDate }),
      }
    ),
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

  /** Tape and level measurements made in the field (added by officials with the CSV template). */
  getMeasurements: (regionId: string) => fetchJson<Array<Record<string, any>>>(`/api/v1/measurements?region_id=${encodeURIComponent(regionId)}`),
  /** Field records an official has filled into the template (GeoJSON). The server checks every one of them. */
  importMeasurements: (regionId: string, collection: unknown) =>
    fetchJson<{ imported_count: number }>(`/api/v1/measurements?region_id=${encodeURIComponent(regionId)}`, sendJson('POST', collection)),
  importFieldLabels: (regionId: string, collection: unknown) =>
    fetchJson<{ imported_count: number }>(`/api/v1/observations/field-labels?region_id=${encodeURIComponent(regionId)}`, sendJson('POST', collection)),
  reviewMeasurement: (measurementId: string, status: string) =>
    fetchJson<Record<string, any>>(`/api/v1/measurements/${encodeURIComponent(measurementId)}/review`, sendJson('PATCH', { status })),
  /** How the satellite check compares with places people have visited. */
  getAnalysisValidation: (analysisId: string) => fetchJson<any>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/validation`),

  // Community observations & Bangla SMS
  getObservations: (regionId: string, limit = 50) =>
    fetchJson<ObservationItem[]>(`/api/v1/observations?region_id=${encodeURIComponent(regionId)}&limit=${limit}`),
  createObservation: async (regionId: string, payload: Record<string, any>) => {
    const saved = await fetchJson<ObservationItem & { photo_key: string }>(
      `/api/v1/observations?region_id=${encodeURIComponent(regionId)}`, sendJson('POST', payload));
    photoKeys.set(saved.id, saved.photo_key);
    return saved;
  },
  /** `key`: the secret the report was sent with, for a report that was stored before this page was opened. */
  uploadObservationPhoto: (observationId: string, file: File, key?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    return fetchJson<{ observation_id: string; photo_url: string; size_bytes: number }>(
      `/api/v1/observations/${encodeURIComponent(observationId)}/photo`,
      { method: 'POST', body: fd, headers: { 'X-Photo-Key': photoKeys.get(observationId) || key || '' } }
    );
  },
  reviewObservation: (observationId: string, status: string) =>
    fetchJson<ObservationItem>(`/api/v1/observations/${encodeURIComponent(observationId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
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
  runIngestionCheck: () =>
    fetchJson<any>('/api/v1/ops/ingestion-check', { method: 'POST' }),
  runRetrainCycle: () =>
    fetchJson<any>('/api/v1/ops/retrain-cycle', { method: 'POST' }),
  /** The cases changed last come first. The server gives at most 200. */
  getOpsCases: (regionId?: string, limit = 50) =>
    fetchJson<Array<Record<string, any>>>(
      `/api/v1/ops/cases?limit=${limit}${regionId ? `&region_id=${encodeURIComponent(regionId)}` : ''}`
    ),
  getOpsCase: (caseId: string) => fetchJson<Record<string, any>>(`/api/v1/ops/cases/${encodeURIComponent(caseId)}`),
  createOpsCase: (payload: Record<string, any>) =>
    fetchJson<Record<string, any>>('/api/v1/ops/cases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateOpsCase: (caseId: string, payload: Record<string, any>) =>
    fetchJson<Record<string, any>>(`/api/v1/ops/cases/${encodeURIComponent(caseId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  /** What officials did, newest first. The server gives at most 200 lines. */
  getAuditLogs: (limit = 30) => fetchJson<Array<Record<string, any>>>(`/api/v1/ops/audit-logs?limit=${limit}`),
  /** Regular updates, map files, model files and the last backup of the server (upazila reviewers and above). */
  getServiceHealth: () => fetchJson<Record<string, any>>('/api/v1/health/ops'),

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
  /** Files the browser opens or downloads by itself. */
  fileUrl: {
    analysisReport: (analysisId: string) => `/api/v1/analyses/${encodeURIComponent(analysisId)}/report.pdf`,
    analysisRaster: (analysisId: string) => `/api/v1/analyses/${encodeURIComponent(analysisId)}/raster`,
    reviewBundle: (analysisId: string) => `/api/v1/analyses/${encodeURIComponent(analysisId)}/review-bundle.zip`,
    caseDossier: (caseId: string) => `/api/v1/ops/cases/${encodeURIComponent(caseId)}/dossier.pdf`,
    /** Heights of the place, 30 m per cell (GeoTIFF). */
    terrainRaster: (regionId: string) => `/api/v1/reference/terrain/${encodeURIComponent(regionId)}/raster`,
    measurementTemplate: (regionId: string) => `/api/v1/measurements/template/${encodeURIComponent(regionId)}`,
    microzoneTemplate: (regionId: string) => `/api/v1/regions/${encodeURIComponent(regionId)}/microzones/template`,
    fieldLabelTemplate: (regionId: string) => `/api/v1/observations/field-label-template/${encodeURIComponent(regionId)}`,
    scenePreview: (collection: string, sceneId: string) => `/api/v1/scenes/${encodeURIComponent(collection)}/${encodeURIComponent(sceneId)}/preview`,
    radarPreview: (sceneId: string, regionId: string) =>
      `/api/v1/scenes/sentinel-1-rtc/${encodeURIComponent(sceneId)}/sar-preview?region_id=${encodeURIComponent(regionId)}`,
    observedWater: (analysisId: string) => `/api/v1/analyses/${encodeURIComponent(analysisId)}/observed-water.png`,
    observationPhoto: (observationId: string) => `/api/v1/observations/${encodeURIComponent(observationId)}/photo`,
  },
  getAnalysisExposure: (analysisId: string, bufferM = 150) =>
    fetchJson<any>(`/api/v1/analyses/${encodeURIComponent(analysisId)}/exposure?buffer_m=${bufferM}`),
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

  // Prediction suite: canal filling predictor and 2D bank erosion
  getCanalFillForecast: (regionId: string) =>
    fetchJson<any>(`/api/v1/forecasts/canal-fill/${encodeURIComponent(regionId)}`),
  getPlaceSummary: (regionId: string) => fetchJson<PlaceFacts>(`/api/v1/places/${encodeURIComponent(regionId)}/summary`),
  getPondLoss: (regionId: string) =>
    fetchJson<any>(`/api/v1/canal/pond-loss/${encodeURIComponent(regionId)}`),
  getErosion2D: (regionId: string) =>
    fetchJson<any>(`/api/v1/forecasts/erosion-2d/${encodeURIComponent(regionId)}`),
};
