import { lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Compass, Globe2, Languages, MapPin, Printer } from 'lucide-react';
import { api, type AssistantAction } from './api/client';

import { Part } from './components/layout/Part';
import { PlaceAnswerCard } from './components/layout/PlaceAnswerCard';
import { Sidebar } from './components/layout/Sidebar';
import type { BangladeshMapHandle, MapDrawMode } from './components/map/BangladeshMap';
import { HotspotQueueTable } from './components/map/HotspotQueueTable';
import { InspectorPanel, type ScanAnywhereTarget } from './components/map/InspectorPanel';

import type {
  AnalysisSummary,
  CaseDraft,
  LayerKey,
  MapViewMode,
  MLPredictionResponse,
  ModuleId,
  NavTab,
  ObservationItem,
  RegionItem,
  SearchRegionResult,
} from './types/canalwatch';
import { dhakaIsoDate, downloadBlob, pictureDate, toBnDigits } from './utils/format';
import { setUiLang } from './i18n/localise';
import { applyTextSize, savedSimple, saveSimple, savedTextSize, SIMPLE_LAYERS, SimpleView, TEXT_SIZES } from './utils/viewMode';
import { followJob, modeName } from './utils/followJob';
import { UI_TEXT, placeInLanguage, type UiLang } from './utils/i18n';
import { readAddress, writeAddress } from './utils/address';
import { prepareOffline } from './utils/offline';
import { sendWaiting, type SentReport } from './utils/outbox';

// the map brings a large library along, so the rest of the page does not wait for it
const MapStage = lazy(() => import('./components/map/MapStage').then(m => ({ default: m.MapStage })));
const AssistantChat = lazy(() => import('./components/layout/AssistantChat').then(m => ({ default: m.AssistantChat })));
const GuidedTourOverlay = lazy(() => import('./components/layout/GuidedTourOverlay').then(m => ({ default: m.GuidedTourOverlay })));
const PrivacyDialog = lazy(() => import('./components/layout/PrivacyDialog').then(m => ({ default: m.PrivacyDialog })));
const OpenDataDialog = lazy(() => import('./components/reports/OpenDataDialog').then(m => ({ default: m.OpenDataDialog })));
const EvidenceModal = lazy(() => import('./components/reports/EvidenceModal').then(m => ({ default: m.EvidenceModal })));
const ExecutiveBriefModal = lazy(() => import('./components/reports/ExecutiveBriefModal').then(m => ({ default: m.ExecutiveBriefModal })));
const GovOpsPanel = lazy(() => import('./components/ops/GovOpsPanel').then(m => ({ default: m.GovOpsPanel })));
const SatelliteMLPanel = lazy(() => import('./components/review/SatelliteMLPanel').then(m => ({ default: m.SatelliteMLPanel })));
const HydrologyPanel = lazy(() => import('./components/hydrology/HydrologyPanel').then(m => ({ default: m.HydrologyPanel })));
const AreaPanel = lazy(() => import('./components/area/AreaPanel').then(m => ({ default: m.AreaPanel })));
const CommunityPanel = lazy(() => import('./components/community/CommunityPanel').then(m => ({ default: m.CommunityPanel })));
const MY_SCANS = 'hydrolens_my_scans';
function myScans(): string[] {
  try {
    const ids = JSON.parse(window.localStorage.getItem(MY_SCANS) || '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
function rememberScan(id: string) {
  try {
    window.localStorage.setItem(MY_SCANS, JSON.stringify([...myScans().filter((x) => x !== id), id].slice(-20)));
  } catch {
    /* private window: the place is shown until the page is closed */
  }
}
const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  'water-loss': true,
  'new-water': true,
  'ml-prob': true,
  'osm-waterways': true,
  'osm-wetlands': true,
  'real-erosion': false,
  'cegis-hotspots': false,
  'cegis-2026': false,
  'erosion-probability': false,
  'bank-risk': false,
  'canal-fill-risk': true,
  'pond-loss': true,
  'admin-boundaries': false,
  detail: false,
  'high-vv': false,
  aoi: true,
  microzones: false,
};

function SectionIntro({ title, text }: { title: string; text: string }) {
  return (
    <div className="max-w-3xl">
      <h2 className="text-xl font-bold text-ink">{title}</h2>
      <p className="text-sm text-ink-soft mt-1 leading-relaxed">{text}</p>
    </div>
  );
}

export function App() {
  const mapRef = useRef<BangladeshMapHandle>(null);

  const [apiOnline, setApiOnline] = useState(navigator.onLine);
  const [opened] = useState(() => readAddress(window.location.search)); // the link this page was opened with
  const [basemap, setBasemap] = useState<any>(null);
  const [savedRegions, setRegions] = useState<RegionItem[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>(opened.tab);
  const [activeModule, setActiveModule] = useState<ModuleId>('charlife');
  const [activeRegionId, setActiveRegionId] = useState<string>('sariakandi');
  const [mapViewMode, setMapViewMode] = useState<MapViewMode>('bangladesh');
  // a searched place without saved checks: shown on the country map, kept apart from the selected place's results
  const [viewedPlace, setViewedPlace] = useState<SearchRegionResult | null>(null);
  const [chosenLayers, setVisibleLayers] = useState<Record<LayerKey, boolean>>(DEFAULT_LAYERS);
  const [simple, setSimple] = useState(savedSimple);
  const [textSize, setTextSize] = useState(savedTextSize);
  useEffect(() => {
    applyTextSize(textSize);
    window.setTimeout(() => mapRef.current?.invalidateSize(), 60);
  }, [textSize]);
  // simple view offers fewer layers, so the others must not stay on without a switch to turn them off
  const visibleLayers = useMemo(
    () => (simple
      ? (Object.fromEntries(Object.entries(chosenLayers).map(([k, on]) => [k, on && SIMPLE_LAYERS.includes(k as LayerKey)])) as Record<LayerKey, boolean>)
      : chosenLayers),
    [simple, chosenLayers]
  );

  const [analyses, setAnalyses] = useState<AnalysisSummary[]>([]);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);
  const [selectedAnalysisDetail, setSelectedAnalysisDetail] = useState<AnalysisSummary | null>(null);
  const [analysisGeoJson, setAnalysisGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);

  const [mlResult, setMlResult] = useState<MLPredictionResponse | null>(null);
  const [mlRunning, setMlRunning] = useState(false);
  const [mlStatusNote, setMlStatusNote] = useState<string | null>(null);

  // Reference overlays for active pilot
  const [osmWaterways, setOsmWaterways] = useState<GeoJSON.FeatureCollection | null>(null);
  const [osmWetlands, setOsmWetlands] = useState<GeoJSON.FeatureCollection | null>(null);
  const [realErosion, setRealErosion] = useState<GeoJSON.FeatureCollection | null>(null);
  const [cegisHotspots, setCegisHotspots] = useState<GeoJSON.FeatureCollection | null>(null);
  const [cegis2026, setCegis2026] = useState<any>(null);
  const [erosionProb, setErosionProb] = useState<GeoJSON.FeatureCollection | null>(null);
  const [bankRisk, setBankRisk] = useState<GeoJSON.FeatureCollection | null>(null);
  const [canalFillRisk, setCanalFillRisk] = useState<GeoJSON.FeatureCollection | null>(null);
  const [pondLoss, setPondLoss] = useState<any>(null);
  const [adminBoundaries, setAdminBoundaries] = useState<any>(null);
  const [microzones, setMicrozones] = useState<GeoJSON.FeatureCollection | null>(null);
  const [observations, setObservations] = useState<ObservationItem[]>([]);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [openDataOpen, setOpenDataOpen] = useState(false);
  const [areaId, setAreaId] = useState(opened.area);
  const [caseDraft, setCaseDraft] = useState<CaseDraft | null>(null);
  const [sentNow, setSentNow] = useState<SentReport[]>([]); // waiting reports that have just gone out

  // Candidate polygon spectral history
  const [candidateHistory, setCandidateHistory] = useState<any>(null);
  const [candidateHistoryLoading, setCandidateHistoryLoading] = useState(false);
  const [candidateHistoryError, setCandidateHistoryError] = useState<string | null>(null);

  // Interactive drawing & Nationwide Click-Anywhere Scan state
  const [drawMode, setDrawMode] = useState<MapDrawMode>('none');
  const [transectCoords, setTransectCoords] = useState<Array<[number, number]>>([]);
  const [osmScenarioCoord, setOsmScenarioCoord] = useState<[number, number] | null>(null);
  const [microzoneVertices, setMicrozoneVertices] = useState<Array<[number, number]>>([]);
  const [scanTarget, setScanTarget] = useState<ScanAnywhereTarget | null>(null);
  const [scanRadiusKm, setScanRadiusKm] = useState<number>(2.5);
  const [scanMode, setScanMode] = useState<'fusion' | 'sar' | 'optical'>('fusion');
  const [scanRunning, setScanRunning] = useState(false);
  const [scanStatusNote, setScanStatusNote] = useState<string | null>(null);
  const [analysisExposure, setAnalysisExposure] = useState<any>(null);

  // Modals, language & guided showcase tour
  const [reportsOpen, setReportsOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [lang, setLang] = useState<UiLang>(() => {
    const asked = new URLSearchParams(window.location.search).get('lang'); // in a shared link
    if (asked === 'bn' || asked === 'en') return asked;
    try {
      return window.localStorage.getItem('hydrolens_lang') === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('hydrolens_lang', lang);
    } catch {}
    document.documentElement.lang = lang;
  }, [lang]);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem('hydrolens_guide_dismissed');
      // phones start with the guide folded away so the search and map are near the top ("How to use" opens it)
      return stored === '1' || (stored === null && window.innerWidth < 640);
    } catch {
      return false;
    }
  });
  const toggleGuide = useCallback((dismiss: boolean) => {
    setGuideDismissed(dismiss);
    try {
      if (dismiss) window.localStorage.setItem('hydrolens_guide_dismissed', '1');
      else window.localStorage.removeItem('hydrolens_guide_dismissed');
    } catch {}
  }, []);
  setUiLang(lang); // before anything below is drawn
  const t = UI_TEXT[lang];
  const bnMode = lang === 'bn';
  const tt = (en: string, bn: string) => (bnMode ? bn : en);

  const regions = useMemo(() => savedRegions.map((r) => placeInLanguage(r, lang)), [savedRegions, lang]);
  const activeRegion = useMemo(
    () => regions.find((r) => r.id === activeRegionId) || regions[0] || null,
    [regions, activeRegionId]
  );

  const [freshness, setFreshness] = useState<Awaited<ReturnType<typeof api.getRefreshStatus>> | null>(null);
  useEffect(() => {
    const update = () => api.getRefreshStatus()
      .then(async (now) => {
        setFreshness(now);
        setApiOnline(true);
        const sent = await sendWaiting();
        if (sent.length) {
          setSentNow((prev) => [...prev, ...sent]);
          api.getObservations(activeRegionRef.current, 50).then(setObservations).catch(() => {});
        }
      })
      .catch(() => { setFreshness(null); setApiOnline(false); });
    update();
    const timer = window.setInterval(update, 60000);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const jobLabels: Record<string, string> = {
    running: 'চলছে', interrupted: 'অসমাপ্ত', failed: 'ব্যর্থ', finished: 'সম্পন্ন', unknown: 'অজানা',
  };

  function age(seconds: number | null) {
    if (seconds == null) return tt('unavailable', 'পাওয়া যায়নি');
    if (seconds < 60) return tt('just now', 'এইমাত্র');
    if (seconds < 3600) return Math.floor(seconds / 60) + tt('m ago', ' মিনিট আগে');
    if (seconds < 86400) return Math.floor(seconds / 3600) + tt('h ago', ' ঘণ্টা আগে');
    return Math.floor(seconds / 86400) + tt('d ago', ' দিন আগে');
  }

  // The public list, plus the places scanned in this browser that no official has approved yet
  const loadRegions = useCallback(async () => {
    const list = await api.getRegions();
    const listed = new Set(list.map((r) => r.id));
    const mine = await Promise.all(myScans().filter((id) => !listed.has(id)).map((id) => api.getRegion(id).catch(() => null)));
    const all = [...list, ...mine.filter((r): r is RegionItem => r?.aoi_source === 'visitor_scan')];
    setRegions(all);
    return all;
  }, []);

  // Bootstrap health, basemap, regions
  useEffect(() => {
    api.getBangladeshBasemap().then(setBasemap).catch(() => {});
    loadRegions().then((list) => {
      const linked = list.find((r) => r.id === opened.place);
      if (linked) handleSelectPilot(linked);
      else if (list.length && !list.some((r) => r.id === 'sariakandi')) setActiveRegionId(list[0].id);
      setPlacesReady(true);
    }).catch(() => {});
    window.setTimeout(prepareOffline, 4000); // after the page itself has loaded
  }, [loadRegions]);

  // Load pilot overlays & analyses when activeRegionId changes
  // Each place switch gets a number; answers for an older switch are ignored, so a slow reply for the
  // previous place can never overwrite the place now on screen.
  const pilotRequestSeq = useRef(0);
  const loadedRegionRef = useRef<string | null>(null);
  // A check that must be opened once its place has loaded (set by Scan Anywhere before switching place)
  const preferredAfterSwitch = useRef<string | null>(null);
  const [pilotLoading, setPilotLoading] = useState(false);
  const refreshPilotData = useCallback((regionId: string, preferredAnalysisId?: string) => {
    const seq = ++pilotRequestSeq.current;
    const current = () => seq === pilotRequestSeq.current;
    setMlResult(null);
    setMlStatusNote(null);
    setCandidateHistory(null);
    setCandidateHistoryError(null);
    // Clear the previous place's check at once, so its numbers and spots are never shown under the new place's name
    setPilotLoading(true);
    const placeChanged = loadedRegionRef.current !== regionId;
    loadedRegionRef.current = regionId;
    if (placeChanged) {
      setAnalyses([]);
      setSelectedAnalysisId(null);
      setSelectedAnalysisDetail(null);
      setAnalysisGeoJson(null);
      setAnalysisExposure(null);
    }

    const only = <T,>(set: (v: T) => void) => (v: T) => {
      if (current()) set(v);
    };
    api.getOsmWaterwaysGeoJson(regionId).then(only(setOsmWaterways)).catch(() => only(setOsmWaterways)(null));
    api.getOsmWetlandsGeoJson(regionId).then(only(setOsmWetlands)).catch(() => only(setOsmWetlands)(null));
    api.getAdminBoundariesGeoJson(regionId).then(only(setAdminBoundaries)).catch(() => only(setAdminBoundaries)(null));
    api.getMicrozonesGeoJson(regionId).then(only(setMicrozones)).catch(() => only(setMicrozones)(null));
    api.getObservations(regionId, 50).then(only(setObservations)).catch(() => only(setObservations)([]));

    api
      .getAnalyses(regionId, 100)
      .then((rows) => {
        if (!current()) return;
        setPilotLoading(false);
        setAnalyses(rows);
        if (!rows.length) {
          setSelectedAnalysisId(null);
          setSelectedAnalysisDetail(null);
          setAnalysisGeoJson(null);
          return;
        }
        const sorted = [...rows].sort((a, b) =>
          pictureDate(b).localeCompare(pictureDate(a))
        );
        const target = (preferredAnalysisId && rows.find((r) => r.id === preferredAnalysisId)) || sorted[0];
        setSelectedAnalysisId(target.id);
      })
      .catch(() => {
        if (!current()) return;
        setPilotLoading(false);
        setAnalyses([]);
        setSelectedAnalysisId(null);
      });
  }, []);

  useEffect(() => {
    if (!activeRegionId) return;
    const preferred = preferredAfterSwitch.current;
    preferredAfterSwitch.current = null;
    refreshPilotData(activeRegionId, preferred || undefined);
  }, [activeRegionId, refreshPilotData]);

  // Nationwide REAL erosion-rate layer: fetched once, the first time it is switched on
  useEffect(() => {
    if (!visibleLayers['real-erosion'] || realErosion) return;
    api.getRealErosionGeoJson().then(setRealErosion).catch(() => setRealErosion(null));
  }, [visibleLayers, realErosion]);

  useEffect(() => {
    if (!visibleLayers['cegis-hotspots'] || cegisHotspots) return;
    api.getCegisHotspotsGeoJson().then(setCegisHotspots).catch(() => setCegisHotspots(null));
  }, [visibleLayers, cegisHotspots]);

  useEffect(() => {
    if (!visibleLayers['cegis-2026'] || cegis2026) return;
    api.getCegis2026GeoJson().then(setCegis2026).catch(() => setCegis2026(null));
  }, [visibleLayers, cegis2026]);

  useEffect(() => {
    if (!visibleLayers['erosion-probability'] || erosionProb) return;
    api.getErosionProbabilityGeoJson().then(setErosionProb).catch(() => setErosionProb(null));
  }, [visibleLayers, erosionProb]);

  useEffect(() => {
    if (!visibleLayers['bank-risk'] || bankRisk) return;
    api.getBankRiskGeoJson().then(setBankRisk).catch(() => setBankRisk(null));
  }, [visibleLayers, bankRisk]);

  useEffect(() => {
    if (!activeRegionId || activeModule !== 'canalwatch' || !visibleLayers['canal-fill-risk']) {
      setCanalFillRisk(null);
      return;
    }
    let cancelled = false;
    api
      .getCanalFillForecast(activeRegionId)
      .then((d) => {
        if (!cancelled) setCanalFillRisk(d?.forward_risk_hotspots_geojson ?? null);
      })
      .catch(() => {
        if (!cancelled) setCanalFillRisk(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRegionId, activeModule, visibleLayers]);

  useEffect(() => {
    if (!activeRegionId || activeModule !== 'canalwatch' || !visibleLayers['pond-loss']) {
      setPondLoss(null);
      return;
    }
    let cancelled = false;
    api
      .getPondLoss(activeRegionId)
      .then((d) => {
        if (!cancelled) setPondLoss(d ?? null);
      })
      .catch(() => {
        if (!cancelled) setPondLoss(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRegionId, activeModule, visibleLayers]);

  // Load full analysis detail + GeoJSON + OSM Exposure when selectedAnalysisId changes
  useEffect(() => {
    if (!selectedAnalysisId) {
      setSelectedAnalysisDetail(null);
      setAnalysisGeoJson(null);
      setAnalysisExposure(null);
      return;
    }
    setMlResult(null);
    setMlStatusNote(null);
    // Ignore replies that arrive after another check was chosen. (A place change already cleared the old
    // place's data; between checks of the same place the previous layer stays until the new one arrives.)
    setMlRunning(false);
    let cancelled = false;
    const id = selectedAnalysisId;
    api.getAnalysisDetail(id).then((d) => !cancelled && setSelectedAnalysisDetail(d)).catch(() => {});
    api
      .getAnalysisGeoJson(id)
      .then((g) => !cancelled && setAnalysisGeoJson(g))
      .catch(() => !cancelled && setAnalysisGeoJson(null));
    api
      .getAnalysisExposure(id, 150)
      .then((e) => !cancelled && setAnalysisExposure(e))
      .catch(() => !cancelled && setAnalysisExposure(null));
    return () => {
      cancelled = true;
    };
  }, [selectedAnalysisId]);

  const currentAnalysis =
    (selectedAnalysisDetail?.id === selectedAnalysisId ? selectedAnalysisDetail : null) ||
    analyses.find((a) => a.id === selectedAnalysisId) ||
    null;

  const observedAt = Date.parse(currentAnalysis?.after?.datetime || '');
  const isNewestCheck = !currentAnalysis || !analyses.some((a) => pictureDate(a) > pictureDate(currentAnalysis));
  // what is on screen now, for replies that arrive later
  const shownAnalysisRef = useRef(selectedAnalysisId);
  shownAnalysisRef.current = selectedAnalysisId;
  const activeRegionRef = useRef(activeRegionId);
  activeRegionRef.current = activeRegionId;

  /** Lines, points and zones drawn on the map belong to the place they were drawn in. */
  const clearDrawings = useCallback(() => {
    setDrawMode('none');
    setTransectCoords([]);
    setOsmScenarioCoord(null);
    setMicrozoneVertices([]);
    mapRef.current?.drawTransectPoints([]);
    mapRef.current?.drawOsmScenario(null);
    mapRef.current?.drawMicrozoneVertices([]);
  }, []);
  useEffect(clearDrawings, [activeRegionId, activeModule, clearDrawings]);
  const placeOptions = useMemo(() => {
    const seen: Record<string, number> = {};
    return [...regions]
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((region) => {
        seen[region.label] = (seen[region.label] || 0) + 1;
        const n = seen[region.label];
        return { region, label: n > 1 ? tt(`${region.label} (scan ${n})`, `${region.label} (স্ক্যান ${toBnDigits(n)})`) : region.label };
      });
  }, [regions, lang]);

  const handleSelectPilot = useCallback((pilot: RegionItem) => {
    setViewedPlace(null);
    setActiveModule(pilot.module || 'charlife');
    setActiveRegionId(pilot.id);
    setMapViewMode('pilot');
    clearDrawings();
  }, [clearDrawings]);

  // The address says which place and section are open, so a link or the Back button shows the same page again.
  const [placesReady, setPlacesReady] = useState(false);
  const addressSeen = useRef(false);
  const shownPlace = mapViewMode === 'pilot' ? activeRegionId : '';
  useEffect(() => {
    if (!placesReady) return; // the place of the opened link is not chosen yet
    const next = writeAddress(window.location.search, { place: shownPlace, tab: activeTab, area: areaId });
    if (next !== window.location.search) {
      window.history[addressSeen.current ? 'pushState' : 'replaceState'](null, '', window.location.pathname + next + window.location.hash);
    }
    addressSeen.current = true;
  }, [placesReady, shownPlace, activeTab, areaId]);
  const placeName = mapViewMode === 'pilot' ? activeRegion?.label : '';
  useEffect(() => {
    const section = { overview: '', area: t.navArea, review: t.navReview, hydrology: t.navHydrology, community: t.navCommunity, ops: t.navOps }[activeTab];
    document.title = [placeName, section, 'HydroLens'].filter(Boolean).join(' · ') + (placeName || section ? '' : ` · ${t.mainTitle}`);
  }, [placeName, activeTab, t]);
  useEffect(() => {
    const goBack = () => {
      const page = readAddress(window.location.search);
      setActiveTab(page.tab);
      setAreaId(page.area);
      const place = regions.find((r) => r.id === page.place);
      if (place) handleSelectPilot(place);
      else setMapViewMode('bangladesh');
      if (page.tab === 'overview') window.setTimeout(() => mapRef.current?.invalidateSize(), 60);
    };
    window.addEventListener('popstate', goBack);
    return () => window.removeEventListener('popstate', goBack);
  }, [regions, handleSelectPilot]);

  const handleSelectModule = useCallback(
    (mod: ModuleId) => {
      setActiveModule(mod);
      // flagship pilot per mode first (it has the most screenings), then any region of that mode
      const preferred = mod === 'charlife' ? 'sariakandi' : 'ramchandrapur';
      const first = regions.find((r) => r.id === preferred && r.module === mod) || regions.find((r) => r.module === mod);
      if (first) {
        setActiveRegionId(first.id);
        setMapViewMode('pilot');
      }
    },
    [regions]
  );

  const handleToggleLayer = useCallback((key: LayerKey) => {
    setVisibleLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleRunMlClassifier = useCallback(async () => {
    if (!selectedAnalysisId) return;
    const shown = () => shownAnalysisRef.current === selectedAnalysisId;
    setMlRunning(true);
    setMlStatusNote('Running live 12-channel PyTorch U-Net inference…');
    try {
      const res = await api.runMlPredict(selectedAnalysisId);
      if (!shown()) return;
      setMlResult(res);
      setVisibleLayers((prev) => ({ ...prev, 'ml-prob': true }));
      const count = res.geojson?.features?.length ?? res.features?.length ?? 0;
      setMlStatusNote(
        `PyTorch U-Net complete · ${res.model_type || res.architecture || 'U-Net'} · ${count} predicted polygon(s) overlaid.`
      );
    } catch (err: any) {
      if (shown()) setMlStatusNote(err.message || 'ML inference failed.');
    } finally {
      if (shown()) setMlRunning(false);
    }
  }, [selectedAnalysisId]);

  const handleExportGeoJson = useCallback(() => {
    if (!analysisGeoJson || !selectedAnalysisId) return;
    downloadBlob(
      `hydrolens-${activeRegionId}-${selectedAnalysisId}.geojson`,
      JSON.stringify(analysisGeoJson, null, 2),
      'application/geo+json'
    );
  }, [analysisGeoJson, activeRegionId, selectedAnalysisId]);

  const inspectSeq = useRef(0); // only the last spot asked about may open
  const handleInspectAnywhere = useCallback(
    async (lat: number, lon: number, radiusKm: number) => {
      const seq = ++inspectSeq.current;
      setScanStatusNote('Resolving ADM3 upazila, 1:1 OSM waterways & exposure…');
      try {
        const res = await api.inspectAnywhere(lat, lon, radiusKm);
        if (seq !== inspectSeq.current) return;
        setScanTarget(res);
        setScanStatusNote(null);
        mapRef.current?.drawScanAnywhereBox(res.bbox, [res.lat, res.lon], (bnMode && res.suggested_label_bn) || res.suggested_label);
      } catch (err: any) {
        if (seq === inspectSeq.current) setScanStatusNote(err.message || 'Location must be inside Bangladesh.');
      }
    },
    [bnMode]
  );

  const handleToggleScanAnywhere = useCallback(() => {
    inspectSeq.current += 1;
    if (!scanRunning) setScanStatusNote(null);
    setDrawMode((prev) => {
      if (prev === 'scan-anywhere') {
        return 'none';
      }
      setActiveTab('overview');
      return 'scan-anywhere';
    });
  }, [scanRunning]);

  const handleChangeScanRadius = useCallback(
    (km: number) => {
      setScanRadiusKm(km);
      if (scanTarget) {
        handleInspectAnywhere(scanTarget.lat, scanTarget.lon, km);
      }
    },
    [scanTarget, handleInspectAnywhere]
  );

  const handleLaunchAnywhereScan = useCallback(async () => {
    if (!scanTarget) return;
    setScanRunning(true);
    setScanStatusNote(`Searching live Sentinel-2 & Sentinel-1 SAR scenes for ${(lang === 'bn' && scanTarget.suggested_label_bn) || scanTarget.suggested_label}…`);
    try {
      const launched = await api.launchAnywhereScan({
        lat: scanTarget.lat,
        lon: scanTarget.lon,
        radius_km: scanRadiusKm,
        mode: scanMode,
        run_unet: true,
      });
      const newRegion: RegionItem | undefined = launched.region && (await api.getRegion(launched.region.id).catch(() => launched.region));
      if (newRegion) {
        rememberScan(newRegion.id);
        setRegions((prev) => (prev.some((r) => r.id === newRegion.id) ? prev : [...prev, newRegion]));
      }
      setScanStatusNote(`Comparing ${modeName(launched.resolved_mode || scanMode)}…`);
      const st = await followJob(launched.job_id, setScanStatusNote);
      const aid = st.result_json?.analysis_id || launched.analysis_id;
      const rid = newRegion?.id || st.result_json?.region_id;
      setDrawMode('none');
      mapRef.current?.drawScanAnywhereBox(null);
      setScanTarget(null);
      setScanStatusNote(null);
      if (rid) {
        if (newRegion) setActiveModule(newRegion.module || 'canalwatch');
        // If the place changes, the place-change effect reloads it; it must still open this new check
        preferredAfterSwitch.current = aid || null;
        setActiveRegionId(rid);
        setMapViewMode('pilot');
        refreshPilotData(rid, aid);
      }
    } catch (err: any) {
      setScanStatusNote(err.message || 'Could not run nationwide scan.');
    } finally {
      setScanRunning(false);
    }
  }, [scanTarget, scanRadiusKm, scanMode, refreshPilotData, lang]);

  const handleMapClick = useCallback(
    (lngLat: [number, number]) => {
      if (drawMode === 'scan-anywhere') {
        handleInspectAnywhere(lngLat[1], lngLat[0], scanRadiusKm);
      } else if (drawMode === 'bank-transect') {
        setTransectCoords((prev) => {
          const next = prev.length >= 2 ? [lngLat] : [...prev, lngLat];
          mapRef.current?.drawTransectPoints(next);
          if (next.length === 2) setDrawMode('none');
          return next;
        });
      } else if (drawMode === 'osm-scenario') {
        setOsmScenarioCoord(lngLat);
        mapRef.current?.drawOsmScenario(lngLat);
        setDrawMode('none');
      } else if (drawMode === 'microzone') {
        setMicrozoneVertices((prev) => {
          const next = [...prev, lngLat];
          mapRef.current?.drawMicrozoneVertices(next);
          return next;
        });
      }
    },
    [drawMode, scanRadiusKm, handleInspectAnywhere]
  );

  const historySeq = useRef(0); // only the last spot asked about may show its chart
  const handleCandidateHistoryClick = useCallback(async (analysisId: string, featureIndex: number) => {
    const seq = ++historySeq.current;
    const current = () => seq === historySeq.current && shownAnalysisRef.current === analysisId;
    setActiveTab('review');
    setCandidateHistory(null);
    setCandidateHistoryError(null);
    setCandidateHistoryLoading(true);
    try {
      const queued = await api.startFeatureSpectralHistory(analysisId, featureIndex);
      const history = queued.state === 'complete' && queued.result
        ? queued.result
        : (await followJob(queued.job_id, () => {})).result_json;
      if (current()) setCandidateHistory(history);
    } catch (err: any) {
      if (current()) setCandidateHistoryError(err.message || 'Could not load the history of this spot.');
    } finally {
      if (seq === historySeq.current) setCandidateHistoryLoading(false);
    }
  }, []);

  const handleTourStepChange = useCallback(
    (step: number) => {
      setTourStep(step);
      if (step === 0) {
        setActiveTab('overview');
        setMapViewMode('bangladesh');
      } else if (step === 1) {
        setActiveTab('overview');
        setActiveModule('charlife');
        setActiveRegionId('sariakandi');
        setMapViewMode('pilot');
      } else if (step === 2) {
        setActiveTab('overview');
        setActiveModule('canalwatch');
        setActiveRegionId('chaktai');
        setMapViewMode('pilot');
      } else if (step === 3) {
        setActiveTab('review');
      } else if (step === 4) {
        setActiveTab('community');
      }
    },
    []
  );

  const handleAssistantAction = useCallback(
    (action: AssistantAction) => {
      const place = regions.find((r) => r.id === action.place_id);
      if (place) handleSelectPilot(place);
      setActiveTab(action.section || 'overview');
      const { lat, lon } = action;
      if (lat !== undefined && lon !== undefined) {
        // a river stretch without a page of its own: show it on the country map
        setMapViewMode('bangladesh');
        setVisibleLayers((prev) => ({ ...prev, 'bank-risk': true }));
        window.setTimeout(() => mapRef.current?.flyToPoint(lat, lon, 10.5), 500);
      }
      if (!action.section || action.section === 'overview') window.setTimeout(() => mapRef.current?.invalidateSize(), 60);
    },
    [regions, handleSelectPilot]
  );

  const mlGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!mlResult) return null;
    if (mlResult.geojson?.features) return mlResult.geojson;
    if (mlResult.features) return { type: 'FeatureCollection', features: mlResult.features };
    return null;
  }, [mlResult]);

  // the same place with its English names: the answer card and its picture choose the language themselves
  const answerRegion = savedRegions.find((r) => r.id === activeRegion?.id) || null;
  const answerTab = activeTab === 'overview' ? mapViewMode === 'pilot' : activeTab === 'review' || activeTab === 'hydrology';
  const nearChanges = analysisExposure?.hotspot_corridor;
  const answerCheck = currentAnalysis && {
    before: currentAnalysis.before?.datetime ? dhakaIsoDate(currentAnalysis.before.datetime) : undefined,
    after: currentAnalysis.after?.datetime ? dhakaIsoDate(currentAnalysis.after.datetime) : undefined,
    waterToLandHa: currentAnalysis.metrics?.water_to_land_change?.area_hectares,
    landToWaterHa: currentAnalysis.metrics?.new_water_extent?.area_hectares,
    peopleNearChanges: nearChanges?.available && !nearChanges.fallback_to_aoi && nearChanges.estimated_residents ? nearChanges.estimated_residents : null,
  };

  const helpButtons = (
            <>
              <button
                type="button"
                onClick={() => handleTourStepChange(0)}
                className="h-10 px-4 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-slate-800 inline-flex items-center gap-2 shadow-sm"
              >
                <Compass className="w-4 h-4" aria-hidden="true" />
                {t.guidedTour}
              </button>
              <button
                type="button"
                onClick={() => toggleGuide(false)}
                className="h-10 px-3.5 rounded-xl border border-surface-line bg-white text-ink-soft text-sm font-semibold hover:border-brand-600 hover:text-brand-700"
              >
                {t.help}
              </button>
              <button
                type="button"
                onClick={() => setBriefOpen(true)}
                className="h-10 px-3.5 rounded-xl border border-surface-line bg-white text-ink-soft text-sm font-semibold hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-2"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                {t.execBrief}
              </button>
            </>
  );

  return (
    <SimpleView.Provider value={simple}>
    <div className="min-h-dvh flex flex-col lg:flex-row bg-surface-sunk text-ink">
      <a href="#main" className="skip-link">
        {t.skipToMain}
      </a>
      <Sidebar
        activeTab={activeTab}
        activeModule={activeModule}
        apiOnline={apiOnline}
        lang={lang}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'overview') window.setTimeout(() => mapRef.current?.invalidateSize(), 60);
        }}
        onSelectModule={handleSelectModule}
        onOpenReports={() => setReportsOpen(true)}
        simple={simple}
      />

      <main
        id="main"
        tabIndex={-1}
        lang={lang}
        className="flex-1 min-w-0 p-4 pb-24 sm:p-6 sm:pb-24 space-y-5 max-w-[1600px] mx-auto w-full focus:outline-none"
      >
        <header className="space-y-4 print:hidden">
          <div className="flex flex-col xl:flex-row items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0 max-w-3xl">
              <p className="hidden sm:block text-sm font-semibold text-brand-700">
                {activeModule === 'charlife' ? t.headerCharlife : t.headerCanalwatch}
              </p>
              <h1 className="text-xl sm:text-3xl xl:text-[1.75rem] xl:leading-9 font-extrabold tracking-tight text-balance text-ink mt-0.5">{t.mainTitle}</h1>
              <p className="hidden sm:block text-sm text-ink-soft mt-1.5 leading-relaxed">
                {activeModule === 'charlife' ? t.subtitleCharlife : t.subtitleCanalwatch}
              </p>
            </div>
            <div className="flex flex-col-reverse xl:items-end gap-2 w-full xl:w-auto xl:shrink-0">
            <div className="hidden sm:flex flex-wrap items-center gap-2">{helpButtons}</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === 'en' ? 'bn' : 'en'))}
                className="h-11 px-2.5 sm:px-3.5 rounded-xl border border-emerald-900/20 bg-emerald-50 text-emerald-900 text-sm font-semibold hover:bg-emerald-100 inline-flex items-center gap-2"
                lang={lang === 'en' ? 'bn' : 'en'}
              >
                <Languages className="w-4 h-4" aria-hidden="true" />
                {lang === 'en' ? 'বাংলা' : 'English'}
                <span className="sr-only" lang={lang}>{` (${t.languageToggle})`}</span>
              </button>
              <div role="group" aria-label={tt('Text size', 'লেখার আকার')} className="inline-flex rounded-xl border border-surface-line bg-white overflow-hidden">
                <button
                  type="button"
                  disabled={textSize === TEXT_SIZES[0]}
                  onClick={() => setTextSize(TEXT_SIZES[TEXT_SIZES.indexOf(textSize) - 1])}
                  aria-label={tt('Smaller text', 'লেখা ছোট করুন')}
                  className="h-11 w-10 sm:w-11 text-sm font-bold text-ink hover:bg-brand-50 disabled:opacity-40 border-r border-surface-line"
                >
                  {tt('A−', 'অ−')}
                </button>
                <button
                  type="button"
                  disabled={textSize === TEXT_SIZES[TEXT_SIZES.length - 1]}
                  onClick={() => setTextSize(TEXT_SIZES[TEXT_SIZES.indexOf(textSize) + 1])}
                  aria-label={tt('Larger text', 'লেখা বড় করুন')}
                  className="h-11 w-11 sm:w-12 text-lg font-bold text-ink hover:bg-brand-50 disabled:opacity-40"
                >
                  {tt('A+', 'অ+')}
                </button>
              </div>
              <div role="group" aria-label={tt('How much detail', 'কতটা বিস্তারিত')} className="inline-flex rounded-xl border border-surface-line bg-white overflow-hidden">
                {([[true, 'Simple', 'সহজ'], [false, 'Expert', 'বিশেষজ্ঞ']] as const).map(([value, en, b]) => (
                  <button
                    key={en}
                    type="button"
                    aria-pressed={simple === value}
                    onClick={() => { setSimple(value); saveSimple(value); }}
                    className={`h-11 px-2.5 sm:px-3.5 text-sm font-semibold ${simple === value ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-brand-50'}`}
                  >
                    {tt(en, b)}
                  </button>
                ))}
              </div>
            </div>
            </div>
          </div>

          {/* Place picker: one compact control instead of a wall of buttons */}
          <div className="flex flex-wrap items-center gap-2 p-2 rounded-2xl bg-white border border-surface-line shadow-sm">
            <button
              type="button"
              aria-pressed={mapViewMode === 'bangladesh'}
              onClick={() => {
                setActiveTab('overview');
                setMapViewMode('bangladesh');
              }}
              className={`h-10 px-4 rounded-xl text-sm font-semibold border transition-colors inline-flex items-center gap-2 ${
                mapViewMode === 'bangladesh'
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-white text-ink-soft border-surface-line hover:border-brand-600'
              }`}
            >
              <Globe2 className="w-4 h-4" aria-hidden="true" />
              {t.allBangladesh}
            </button>
            <label htmlFor="place-picker" className="text-sm font-semibold text-ink-soft pl-2">
              {t.placeLabel}
            </label>
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <MapPin className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <select
                id="place-picker"
                value={mapViewMode === 'pilot' ? activeRegionId : ''}
                onChange={(e) => {
                  const pilot = regions.find((r) => r.id === e.target.value);
                  if (pilot) {
                    // stay in the current section (e.g. a half-written citizen report)
                    handleSelectPilot(pilot);
                  }
                }}
                className="w-full h-10 pl-9 pr-8 rounded-xl border border-surface-line bg-surface-sunk text-sm font-semibold text-ink hover:border-brand-600 appearance-none"
              >
                <option value="" disabled>
                  {t.placePick}
                </option>
                {(['charlife', 'canalwatch'] as const).map((mod) => (
                  <optgroup key={mod} label={mod === 'charlife' ? t.placeGroupCharlife : t.placeGroupCanalwatch}>
                    {placeOptions
                      .filter((o) => (o.region.module || 'charlife') === mod)
                      .map((o) => (
                        <option key={o.region.id} value={o.region.id}>
                          {o.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-ink-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            </div>
          </div>
          {mapViewMode === 'pilot' && activeRegion?.aoi_source === 'visitor_scan' && (
            <p className="text-xs font-semibold text-amber-900">
              {tt('You scanned this place. Only this browser shows it until an official approves it.',
                'এই জায়গাটি আপনি স্ক্যান করেছেন। কর্মকর্তা অনুমোদন না করা পর্যন্ত শুধু এই ব্রাউজারে দেখা যাবে।')}
            </p>
          )}
          {mapViewMode === 'pilot' && Number.isFinite(observedAt) && (
            <p className="text-xs text-slate-700">
              {isNewestCheck ? tt('Latest satellite image for this place', 'এই এলাকার সর্বশেষ স্যাটেলাইট ছবি') : tt('Satellite image of the older check you chose', 'আপনার বাছাই করা পুরোনো পর্যবেক্ষণের ছবি')}: {age(Math.max(0, (Date.now() - observedAt) / 1000))}
            </p>
          )}
          {!simple && freshness && <details className="text-xs text-slate-600">
            <summary className="cursor-pointer font-semibold text-slate-700 w-fit">
              {tt('Data status', 'তথ্যের অবস্থা')}
              {Object.values(freshness.jobs).some((st) => ['failed', 'interrupted'].includes(st as string))
                ? tt(' · an update did not finish', ' · একটি হালনাগাদ শেষ হয়নি') : ''}
            </summary>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <strong>{tt('Files updated', 'ফাইল হালনাগাদ')}</strong>
            <span className={(freshness.age_seconds.scorecard ?? Infinity) > 172800 ? 'text-amber-800 font-bold' : ''}>
              {tt('Forecast scorecard', 'পূর্বাভাস মূল্যায়ন')} {age(freshness.age_seconds.scorecard)}
            </span>
            <span>{tt('Bank map', 'তীরের মানচিত্র')} {age(freshness.age_seconds.banks)}</span>
            <span>{tt('Erosion map', 'ভাঙনের মানচিত্র')} {age(freshness.age_seconds.erosion)}</span>
            {Object.entries(freshness.jobs).map(([job, state]) => (
              <span key={job} className={['failed', 'interrupted'].includes(state) ? 'text-red-700 font-bold' : ''}>
                {job === 'daily' ? tt('Daily', 'দৈনিক') : tt('Weekly', 'সাপ্তাহিক')} · {tt(state, jobLabels[state] || state)}
              </span>
            ))}
            </div>
          </details>}
        </header>

        {sentNow.length > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-950">
            <span className="flex-1">
              {tt('The report that was waiting has been sent. Code:', 'অপেক্ষায় থাকা রিপোর্ট পাঠানো হয়েছে। কোড:')} <code className="select-all font-bold">{sentNow.map((s) => s.code).join(', ')}</code>
              {sentNow.some((s) => s.photoRefused) && ` ${tt('A photo could not be used.', 'একটি ছবি নেওয়া যায়নি।')}`}
            </span>
            <button type="button" onClick={() => setSentNow([])} className="min-h-[44px] px-3 font-semibold underline">{tt('Close', 'বন্ধ করুন')}</button>
          </div>
        )}

        {answerTab && answerRegion && (
          <PlaceAnswerCard
            lang={lang}
            region={answerRegion}
            check={answerCheck}
            checkLoading={pilotLoading || (!!selectedAnalysisId && !currentAnalysis)}
            onShowWorst={(lat, lon) => {
              setActiveTab('overview');
              setMapViewMode('pilot');
              setVisibleLayers((prev) => ({ ...prev, 'bank-risk': true }));
              window.setTimeout(() => {
                mapRef.current?.invalidateSize();
                mapRef.current?.flyToPoint(lat, lon, 14);
                document.getElementById('place-map')?.scrollIntoView({ block: 'center' });
              }, 500); // after the map has moved to the place itself
            }}
          />
        )}

        {/* On phones these wait below the answer, so the answer is near the top */}
        <div className="flex sm:hidden flex-wrap items-center gap-2 print:hidden">{helpButtons}</div>

        {/* Map & Overview Section (kept mounted so Canvas stays instant across tabs) */}
        <section className={activeTab === 'overview' ? 'space-y-5' : 'hidden'}>
          {!guideDismissed && (
            <section
              aria-labelledby="guide-heading"
              className="bg-white border border-surface-line rounded-2xl p-4 sm:p-5 shadow-sm print:hidden"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 id="guide-heading" className="text-base font-bold text-ink">
                  {tt('How to use HydroLens in 3 steps', '৩ ধাপে হাইড্রোলেন্স ব্যবহার করুন')}
                </h2>
                <button
                  type="button"
                  onClick={() => toggleGuide(true)}
                  className="h-9 px-3 -mt-1 rounded-lg text-sm font-semibold text-ink-muted hover:text-ink hover:bg-surface-sunk"
                >
                  {tt('Hide', 'লুকান')}
                </button>
              </div>
              <ol className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
                <li className="p-3.5 rounded-xl bg-surface-sunk">
                  <div className="text-sm font-bold text-ink">{tt('1. Choose a place', '১. একটি এলাকা বাছুন')}</div>
                  <p className="text-sm text-ink-soft mt-1 leading-relaxed">
                    {bnMode ? (
                      <>উপরের <strong>এলাকা</strong> তালিকা থেকে বাছুন, অথবা মানচিত্রে <strong>যেকোনো জায়গা দেখুন</strong> চেপে যেকোনো নদী বা খাল দেখুন।</>
                    ) : (
                      <>Pick one from the <strong>Place</strong> list above, or press <strong>Scan Anywhere</strong> on the map to check any river or canal.</>
                    )}
                  </p>
                </li>
                <li className="p-3.5 rounded-xl bg-surface-sunk">
                  <div className="text-sm font-bold text-ink">{tt('2. Read the colours', '২. রং বুঝুন')}</div>
                  <p className="text-sm text-ink-soft mt-1 leading-relaxed">
                    <span className="inline-block w-3 h-3 rounded-sm bg-red-600 align-middle mr-1" aria-hidden="true" />
                    <strong className="text-red-800">{tt('Red', 'লাল')}</strong>: {tt('water became land (filled, or a new sandbar).', 'পানি থেকে মাটি হয়েছে (ভরাট বা নতুন চর)।')}{' '}
                    <span className="inline-block w-3 h-3 rounded-sm bg-cyan-600 align-middle mr-1" aria-hidden="true" />
                    <strong className="text-cyan-800">{tt('Blue', 'নীল')}</strong>: {tt('land became water (riverbank or sandbar washed away, or flooding).', 'মাটি থেকে পানি হয়েছে (তীর বা চর ভাঙন, বা জলাবদ্ধতা)।')}
                  </p>
                </li>
                <li className="p-3.5 rounded-xl bg-surface-sunk">
                  <div className="text-sm font-bold text-ink">{tt('3. See who is affected', '৩. কারা ক্ষতিগ্রস্ত দেখুন')}</div>
                  <p className="text-sm text-ink-soft mt-1 leading-relaxed">
                    {tt(
                      'The panel beside the map counts nearby homes and schools. Compare before and after photos, or print a summary.',
                      'মানচিত্রের পাশের অংশে আশেপাশের বাড়ি ও স্কুল গোনা হয়। আগে ও পরের ছবি তুলনা করুন, অথবা সারাংশ প্রিন্ট করুন।'
                    )}
                  </p>
                </li>
              </ol>
              <p className="mt-3 text-xs text-ink-muted">
                {tt('Satellite results are early warnings. Please check on the ground before acting.', 'স্যাটেলাইটের ফল প্রাথমিক সতর্কতা। ব্যবস্থা নেওয়ার আগে মাঠে যাচাই করুন।')}
              </p>
            </section>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-5">
            <Part loading={<div role="status" className="min-h-[420px] rounded-2xl border border-surface-line bg-white grid place-items-center text-sm">{tt('Loading the map…', 'মানচিত্র লোড হচ্ছে…')}</div>}>
            <MapStage
              mapRef={mapRef}
              lang={lang}
              basemap={basemap}
            regions={regions}
            activeRegion={activeRegion}
            activeModule={activeModule}
            mapViewMode={mapViewMode}
            visibleLayers={visibleLayers}
            analyses={analyses}
            selectedAnalysis={currentAnalysis}
            analysisGeoJson={analysisGeoJson}
            mlGeoJson={mlGeoJson}
            mlRunning={mlRunning}
            mlStatusNote={mlStatusNote}
            osmWaterways={osmWaterways}
            osmWetlands={osmWetlands}
            realErosion={realErosion}
            cegisHotspots={cegisHotspots}
            cegis2026={cegis2026}
            erosionProb={erosionProb}
            bankRisk={bankRisk}
            canalFillRisk={visibleLayers['canal-fill-risk'] ? canalFillRisk : null}
            pondLoss={visibleLayers['pond-loss'] ? pondLoss : null}
            adminBoundaries={adminBoundaries}
            microzones={microzones}
            observations={observations}
            drawMode={drawMode}
            onPilotSelect={handleSelectPilot}
            onSetMapViewMode={setMapViewMode}
            onToggleLayer={handleToggleLayer}
            onSelectAnalysisId={setSelectedAnalysisId}
            onRunMlClassifier={handleRunMlClassifier}
            onToggleScanAnywhere={handleToggleScanAnywhere}
            onMapClick={handleMapClick}
            onCandidateHistoryClick={handleCandidateHistoryClick}
            viewedPlace={viewedPlace}
            onViewPlace={(item) => {
              setViewedPlace(item);
              if (item) setMapViewMode('bangladesh');
            }}
            onOpenNearestPilot={(id) => {
              const pilot = regions.find((r) => r.id === id);
              if (pilot) {
                setViewedPlace(null);
                handleSelectPilot(pilot);
              }
            }}
          />
            </Part>
            <InspectorPanel
              lang={lang}
              loading={mapViewMode === 'pilot' && (pilotLoading || (!!selectedAnalysisId && !currentAnalysis))}
              region={mapViewMode === 'pilot' ? activeRegion : null}
              activeModule={activeModule}
              analysis={mapViewMode === 'pilot' ? currentAnalysis : null}
              newestCheck={isNewestCheck}
              analysisExposure={mapViewMode === 'pilot' ? analysisExposure : null}
              scanTarget={scanTarget}
              scanRadiusKm={scanRadiusKm}
              scanMode={scanMode}
              scanRunning={scanRunning}
              scanStatusNote={scanStatusNote}
              mlRunning={mlRunning}
              onChangeScanRadius={handleChangeScanRadius}
              onChangeScanMode={setScanMode}
              onLaunchAnywhereScan={handleLaunchAnywhereScan}
              onClearScanTarget={() => {
                inspectSeq.current += 1;
                setScanTarget(null);
                setScanStatusNote(null);
                setDrawMode('none');
                mapRef.current?.drawScanAnywhereBox(null);
              }}
              onRunMl={handleRunMlClassifier}
              onOpenReports={() => setReportsOpen(true)}
              onExportGeoJson={handleExportGeoJson}
            />
          </div>

          {mapViewMode === 'pilot' && (
            <HotspotQueueTable
              geojson={analysisGeoJson}
              analysisId={selectedAnalysisId}
              activeModule={activeModule}
              lang={lang}
              onZoomToCandidate={(lat, lng) => {
                setMapViewMode('pilot');
                mapRef.current?.flyToPoint(lat, lng, 15.2);
                document.getElementById('place-map')?.scrollIntoView({ block: 'center' });
              }}
              onPlotSpectral={handleCandidateHistoryClick}
            />
          )}
        </section>

        {activeTab === 'area' && (
          <SectionIntro title={tt('Is my area at risk?', 'আমার এলাকা কি ঝুঁকিতে?')} text={tt('Find your union and see the answer, the spots to check first, and files to print or share.', 'আপনার ইউনিয়ন খুঁজে উত্তর দেখুন, আগে কোথায় দেখতে হবে জানুন, আর ছাপানো বা পাঠানোর ফাইল নিন।')} />
        )}
        {activeTab === 'area' && (
          <Part>
            <AreaPanel
              lang={lang}
              areaId={areaId}
              onAreaChange={setAreaId}
              onOpenPlace={(id) => {
                const place = regions.find((r) => r.id === id);
                if (place) {
                  handleSelectPilot(place);
                  setActiveTab('overview');
                }
              }}
              onShowSpot={(s) => {
                const place = regions.find((r) => r.id === s.site);
                if (place) handleSelectPilot(place);
                else {
                  setViewedPlace(null);
                  setMapViewMode('bangladesh');
                }
                setActiveTab('overview');
                setVisibleLayers((prev) => ({ ...prev, [s.kind === 'bank' ? 'bank-risk' : 'pond-loss']: true }));
                window.setTimeout(() => {
                  mapRef.current?.invalidateSize();
                  mapRef.current?.flyToPoint(s.lat, s.lon, 14);
                  document.getElementById('place-map')?.scrollIntoView({ block: 'center' });
                }, 500);
              }}
            />
          </Part>
        )}

        {/* Satellite & PyTorch ML Tab */}
        {activeTab === 'review' && (
          <SectionIntro title={tt('Before and after satellite images', 'আগে ও পরের স্যাটেলাইট ছবি')} text={tt('Slide between two dates to see what changed. Red means water became land; blue means land became water.', 'দুই তারিখের মধ্যে স্লাইড করে দেখুন কী বদলেছে। লাল মানে পানি থেকে মাটি; নীল মানে মাটি থেকে পানি।')} />
        )}
        {activeTab === 'review' && (
          <Part>
          <SatelliteMLPanel
            key={activeRegionId}
            lang={lang}
            region={activeRegion}
            analysis={currentAnalysis}
            mlResult={mlResult}
            mlRunning={mlRunning}
            onRunMl={handleRunMlClassifier}
            onAnalysisCreated={(newId, regionId) => {
              if (activeRegionRef.current === regionId) refreshPilotData(regionId, newId);
            }}
            candidateHistory={candidateHistory}
            candidateHistoryLoading={candidateHistoryLoading}
            candidateHistoryError={candidateHistoryError}
            onClearCandidateHistory={() => setCandidateHistory(null)}
          />
        </Part>
        )}

        {/* Hydrology & Bank-Shift Tab */}
        {activeTab === 'hydrology' && (
          <SectionIntro title={tt('Riverbanks, canals and rain', 'নদীতীর, খাল ও বৃষ্টি')} text={tt('Where riverbanks or canals are changing, and rain so far. HydroLens does not forecast floods: for river levels and flood warnings, use the official FFWC links below.', 'কোথায় নদীতীর বা খাল বদলাচ্ছে, আর এ পর্যন্ত কত বৃষ্টি হয়েছে। HydroLens বন্যার পূর্বাভাস দেয় না: নদীর পানির উচ্চতা ও বন্যা সতর্কবার্তার জন্য নিচের সরকারি FFWC লিংক দেখুন।')} />
        )}
        {activeTab === 'hydrology' && (
          <Part>
          <HydrologyPanel
            lang={lang}
            region={activeRegion}
            activeModule={activeModule}
            transectCoords={transectCoords}
            osmScenarioCoord={osmScenarioCoord}
            onStartDrawTransect={() => {
              setTransectCoords([]);
              mapRef.current?.drawTransectPoints([]);
              setDrawMode('bank-transect');
              setMapViewMode('pilot');
              setActiveTab('overview');
            }}
            onClearTransect={() => {
              setTransectCoords([]);
              mapRef.current?.drawTransectPoints([]);
              setDrawMode('none');
            }}
            onForecastReady={(horizons) => {
              mapRef.current?.drawTransectPoints(transectCoords, horizons);
            }}
            onStartDrawOsmScenario={() => {
              setOsmScenarioCoord(null);
              mapRef.current?.drawOsmScenario(null);
              setDrawMode('osm-scenario');
              setMapViewMode('pilot');
              setActiveTab('overview');
            }}
            onClearOsmScenario={() => {
              setOsmScenarioCoord(null);
              mapRef.current?.drawOsmScenario(null);
              setDrawMode('none');
            }}
            onOsmScenarioResult={(result) => {
              mapRef.current?.drawOsmScenario(osmScenarioCoord, result);
            }}
          />
        </Part>
        )}

        {/* Community, Microzones & Bangla SMS Tab */}
        {activeTab === 'community' && (
          <SectionIntro title={tt('Reports from people on the ground', 'মাঠ থেকে মানুষের রিপোর্ট')} text={tt('Seen a canal being filled or a bank collapsing? Take a photo, mark the place and send it. Officials can check satellite alerts against your reports.', 'খাল ভরাট বা তীর ভাঙতে দেখেছেন? ছবি তুলুন, জায়গা চিহ্নিত করে পাঠান। কর্মকর্তারা আপনার রিপোর্টের সাথে স্যাটেলাইট সতর্কতা মিলিয়ে দেখতে পারেন।')} />
        )}
        {activeTab === 'community' && (
          <Part>
          <CommunityPanel
            region={activeRegion}
            microzoneVertices={microzoneVertices}
            onStartDrawMicrozone={() => {
              setMicrozoneVertices([]);
              mapRef.current?.drawMicrozoneVertices([]);
              setDrawMode('microzone');
              setMapViewMode('pilot');
              setActiveTab('overview');
            }}
            onClearMicrozoneDraw={() => {
              setMicrozoneVertices([]);
              mapRef.current?.drawMicrozoneVertices([]);
              setDrawMode('none');
            }}
            onMicrozonesSaved={() => {
              api.getMicrozonesGeoJson(activeRegionId).then(setMicrozones).catch(() => {});
              setVisibleLayers((prev) => ({ ...prev, microzones: true }));
            }}
            onObservationsChanged={() => {
              api.getObservations(activeRegionId, 50).then(setObservations).catch(() => {});
            }}
            onOpenCase={(draft) => { setCaseDraft(draft); setActiveTab('ops'); }}
          />
        </Part>
        )}
        {/* Government Operations, RBAC Case Lifecycle & MLOps Tab */}
        {activeTab === 'ops' && (
          <SectionIntro title={tt('What officials are doing', 'কর্মকর্তারা কী করছেন')} text={tt('Cases opened from satellite alerts and citizen reports, who is handling them, and what has happened so far.', 'স্যাটেলাইট সতর্কতা ও নাগরিক রিপোর্ট থেকে খোলা কেস, কে দেখছেন, আর এ পর্যন্ত কী হয়েছে।')} />
        )}
        {activeTab === 'ops' && (
          <Part>
          <GovOpsPanel
            region={activeRegion}
            analysis={currentAnalysis}
            onPlacesChanged={loadRegions}
            draft={caseDraft}
            onDraftUsed={() => setCaseDraft(null)}
          />
        </Part>
        )}
        <footer className="pt-2 text-center print:hidden">
          <button type="button" onClick={() => setPrivacyOpen(true)} className="min-h-11 px-3 text-sm text-ink-muted underline hover:text-ink">
            {tt('Privacy', 'গোপনীয়তা')}
          </button>
          <button type="button" onClick={() => setOpenDataOpen(true)} className="min-h-11 px-3 text-sm text-ink-muted underline hover:text-ink">
            {tt('Open data', 'উন্মুক্ত তথ্য')}
          </button>
        </footer>
      </main>

      <Part floating>
        {privacyOpen && <PrivacyDialog onClose={() => setPrivacyOpen(false)} />}
        {openDataOpen && <OpenDataDialog onClose={() => setOpenDataOpen(false)} />}
      </Part>

      {reportsOpen && (<Part floating>
          <EvidenceModal
        open={reportsOpen}
        region={activeRegion}
        analysis={currentAnalysis}
        onClose={() => setReportsOpen(false)}
        onExportGeoJson={handleExportGeoJson}
        onOpenData={() => { setReportsOpen(false); setOpenDataOpen(true); }}
      />
        </Part>)}

      {briefOpen && (<Part floating>
          <ExecutiveBriefModal
        open={briefOpen}
        region={activeRegion}
        activeModule={activeModule}
        analysis={currentAnalysis}
        onClose={() => setBriefOpen(false)}
      />
        </Part>)}

      <Part quiet>
      {tourStep !== null && <GuidedTourOverlay
        stepIndex={tourStep}
        onStepChange={handleTourStepChange}
        onClose={() => setTourStep(null)}
        lang={lang}
      />}
      <AssistantChat
        lang={lang}
        placeId={mapViewMode === 'pilot' ? activeRegionId : ''}
        hidden={tourStep !== null}
        onAction={handleAssistantAction}
      />
      </Part>
    </div>
    </SimpleView.Provider>
  );
    }

export default App;
