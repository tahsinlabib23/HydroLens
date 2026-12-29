import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Compass, Globe2, Languages, MapPin, Printer } from 'lucide-react';
import { api, type AssistantAction } from './api/client';

import { GuidedTourOverlay } from './components/layout/GuidedTourOverlay';
import { AssistantChat } from './components/layout/AssistantChat';
import { PrivacyDialog } from './components/layout/PrivacyDialog';
import { Sidebar } from './components/layout/Sidebar';
import type { BangladeshMapHandle, MapDrawMode } from './components/map/BangladeshMap';
import { HotspotQueueTable } from './components/map/HotspotQueueTable';
import { InspectorPanel, type ScanAnywhereTarget } from './components/map/InspectorPanel';
import { MapStage } from './components/map/MapStage';

import type {
  AnalysisSummary,
  LayerKey,
  MapViewMode,
  MLPredictionResponse,
  ModuleId,
  NavTab,
  ObservationItem,
  RegionItem,
  SearchRegionResult,
} from './types/canalwatch';
import { downloadBlob, pictureDate, toBnDigits } from './utils/format';
import { setUiLang } from './i18n/localise';
import { UI_TEXT, placeInLanguage, type UiLang } from './utils/i18n';

const EvidenceModal = lazy(() => import('./components/reports/EvidenceModal').then(m => ({ default: m.EvidenceModal })));
const ExecutiveBriefModal = lazy(() => import('./components/reports/ExecutiveBriefModal').then(m => ({ default: m.ExecutiveBriefModal })));
const GovOpsPanel = lazy(() => import('./components/ops/GovOpsPanel').then(m => ({ default: m.GovOpsPanel })));
const SatelliteMLPanel = lazy(() => import('./components/review/SatelliteMLPanel').then(m => ({ default: m.SatelliteMLPanel })));
const HydrologyPanel = lazy(() => import('./components/hydrology/HydrologyPanel').then(m => ({ default: m.HydrologyPanel })));
const CommunityPanel = lazy(() => import('./components/community/CommunityPanel').then(m => ({ default: m.CommunityPanel })));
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

  const [apiOnline, setApiOnline] = useState(false);
  const [basemap, setBasemap] = useState<any>(null);
  const [savedRegions, setRegions] = useState<RegionItem[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [activeModule, setActiveModule] = useState<ModuleId>('charlife');
  const [activeRegionId, setActiveRegionId] = useState<string>('sariakandi');
  const [mapViewMode, setMapViewMode] = useState<MapViewMode>('bangladesh');
  // a searched place without saved checks: shown on the country map, kept apart from the selected place's results
  const [viewedPlace, setViewedPlace] = useState<SearchRegionResult | null>(null);
  const [visibleLayers, setVisibleLayers] = useState<Record<LayerKey, boolean>>(DEFAULT_LAYERS);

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

  // Candidate polygon spectral history
  const [candidateHistory, setCandidateHistory] = useState<any>(null);
  const [candidateHistoryLoading, setCandidateHistoryLoading] = useState(false);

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
    const update = () => api.getRefreshStatus().then(setFreshness).catch(() => setFreshness(null));
    update();
    const timer = window.setInterval(update, 60000);
    return () => window.clearInterval(timer);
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

  // Bootstrap health, basemap, regions
  useEffect(() => {
    api
      .getHealth()
      .then(() => setApiOnline(true))
      .catch(() => setApiOnline(false));
    api.getBangladeshBasemap().then(setBasemap).catch(() => {});
    api
      .getRegions()
      .then((list) => {
        setRegions(list);
        if (list.length && !list.some((r) => r.id === 'sariakandi')) {
          setActiveRegionId(list[0].id);
        }
      })
      .catch(() => {});
  }, []);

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
    setDrawMode('none');
    setTransectCoords([]);
    setOsmScenarioCoord(null);
    setMicrozoneVertices([]);
  }, []);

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
    setMlRunning(true);
    setMlStatusNote('Running live 12-channel PyTorch U-Net inference…');
    try {
      const res = await api.runMlPredict(selectedAnalysisId);
      setMlResult(res);
      setVisibleLayers((prev) => ({ ...prev, 'ml-prob': true }));
      const count = res.geojson?.features?.length ?? res.features?.length ?? 0;
      setMlStatusNote(
        `PyTorch U-Net complete · ${res.model_type || res.architecture || 'U-Net'} · ${count} predicted polygon(s) overlaid.`
      );
    } catch (err: any) {
      setMlStatusNote(err.message || 'ML inference failed.');
    } finally {
      setMlRunning(false);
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

  const handleInspectAnywhere = useCallback(
    async (lat: number, lon: number, radiusKm: number) => {
      setScanStatusNote('Resolving ADM3 upazila, 1:1 OSM waterways & exposure…');
      try {
        const res = await api.inspectAnywhere(lat, lon, radiusKm);
        setScanTarget(res);
        setScanStatusNote(null);
        mapRef.current?.drawScanAnywhereBox(res.bbox, [res.lat, res.lon], (bnMode && res.suggested_label_bn) || res.suggested_label);
      } catch (err: any) {
        setScanStatusNote(err.message || 'Location must be inside Bangladesh.');
      }
    },
    [bnMode]
  );

  const handleToggleScanAnywhere = useCallback(() => {
    setDrawMode((prev) => {
      if (prev === 'scan-anywhere') {
        return 'none';
      }
      setActiveTab('overview');
      return 'scan-anywhere';
    });
  }, []);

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
    setScanStatusNote(`Searching live Sentinel-2 & Sentinel-1 SAR scenes for ${scanTarget.suggested_label}…`);
    try {
      const launched = await api.launchAnywhereScan({
        lat: scanTarget.lat,
        lon: scanTarget.lon,
        radius_km: scanRadiusKm,
        mode: scanMode,
        run_unet: true,
      });
      const newRegion: RegionItem | undefined = launched.region;
      if (newRegion) {
        setRegions((prev) => (prev.some((r) => r.id === newRegion.id) ? prev : [...prev, newRegion]));
      }
      setScanStatusNote(`Running ${String(launched.resolved_mode || scanMode).replaceAll('_', ' ')} screening…`);
      for (let i = 0; i < 180; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const st = await api.getJobStatus(launched.job_id);
        setScanStatusNote(`${st.progress ?? 0}% · ${st.message || 'Processing satellite bands…'}`);
        if (st.state === 'complete') {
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
          return;
        }
        if (st.state === 'failed') {
          throw new Error(st.error || st.message || 'Nationwide scan failed.');
        }
      }
    } catch (err: any) {
      setScanStatusNote(err.message || 'Could not run nationwide scan.');
    } finally {
      setScanRunning(false);
    }
  }, [scanTarget, scanRadiusKm, scanMode, refreshPilotData]);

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

  const handleCandidateHistoryClick = useCallback(async (analysisId: string, featureIndex: number) => {
    setActiveTab('review');
    setCandidateHistoryLoading(true);
    try {
      const queued = await api.startFeatureSpectralHistory(analysisId, featureIndex);
      if (queued.state === 'complete' && queued.result) {
        setCandidateHistory(queued.result);
        return;
      }
      if (queued.job_id) {
        for (let i = 0; i < 120; i++) {
          await new Promise((r) => setTimeout(r, 1200));
          const st = await api.getJobStatus(queued.job_id);
          if (st.state === 'complete') {
            setCandidateHistory(st.result_json);
            return;
          }
          if (st.state === 'failed') break;
        }
      }
    } catch {
      // handled silently
    } finally {
      setCandidateHistoryLoading(false);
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

  return (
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
            <div className="flex flex-wrap xl:flex-nowrap xl:shrink-0 xl:whitespace-nowrap items-center gap-2">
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
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === 'en' ? 'bn' : 'en'))}
                className="order-first sm:order-none h-10 px-3.5 rounded-xl border border-emerald-900/20 bg-emerald-50 text-emerald-900 text-sm font-semibold hover:bg-emerald-100 inline-flex items-center gap-2"
                lang={lang === 'en' ? 'bn' : 'en'}
              >
                <Languages className="w-4 h-4" aria-hidden="true" />
                {lang === 'en' ? 'বাংলা' : 'English'}
                <span className="sr-only" lang={lang}>{` (${t.languageToggle})`}</span>
              </button>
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
          {mapViewMode === 'pilot' && Number.isFinite(observedAt) && (
            <p className="text-xs text-slate-700">
              {tt('Latest satellite image for this place', 'এই এলাকার সর্বশেষ স্যাটেলাইট ছবি')}: {age(Math.max(0, (Date.now() - observedAt) / 1000))}
            </p>
          )}
          {freshness && <details className="text-xs text-slate-600">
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
            <InspectorPanel
              lang={lang}
              loading={mapViewMode === 'pilot' && (pilotLoading || (!!selectedAnalysisId && !currentAnalysis))}
              region={mapViewMode === 'pilot' ? activeRegion : null}
              activeModule={activeModule}
              analysis={mapViewMode === 'pilot' ? currentAnalysis : null}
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
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onPlotSpectral={handleCandidateHistoryClick}
            />
          )}
        </section>

        {/* Satellite & PyTorch ML Tab */}
        {activeTab === 'review' && (
          <SectionIntro title={tt('Before and after satellite images', 'আগে ও পরের স্যাটেলাইট ছবি')} text={tt('Slide between two dates to see what changed. Red means water became land; blue means land became water. The AI tools below give a second opinion.', 'দুই তারিখের মধ্যে স্লাইড করে দেখুন কী বদলেছে। লাল মানে পানি থেকে মাটি; নীল মানে মাটি থেকে পানি। নিচের এআই টুল দ্বিতীয় মত দেয়।')} />
        )}
        {activeTab === 'review' && (
          <Suspense fallback={<div role="status">{tt("Loading…", "লোড হচ্ছে…")}</div>}>
          <SatelliteMLPanel
            lang={lang}
            region={activeRegion}
            analysis={currentAnalysis}
            mlResult={mlResult}
            mlRunning={mlRunning}
            onRunMl={handleRunMlClassifier}
            onAnalysisCreated={(newId) => refreshPilotData(activeRegionId, newId)}
            candidateHistory={candidateHistory}
            candidateHistoryLoading={candidateHistoryLoading}
            onClearCandidateHistory={() => setCandidateHistory(null)}
          />
        </Suspense>
        )}

        {/* Hydrology & Bank-Shift Tab */}
        {activeTab === 'hydrology' && (
          <SectionIntro title={tt('Riverbanks, canals and rain', 'নদীতীর, খাল ও বৃষ্টি')} text={tt('Where riverbanks or canals are changing, and rain so far. HydroLens does not forecast floods: for river levels and flood warnings, use the official FFWC links below.', 'কোথায় নদীতীর বা খাল বদলাচ্ছে, আর এ পর্যন্ত কত বৃষ্টি হয়েছে। HydroLens বন্যার পূর্বাভাস দেয় না: নদীর পানির উচ্চতা ও বন্যা সতর্কবার্তার জন্য নিচের সরকারি FFWC লিংক দেখুন।')} />
        )}
        {activeTab === 'hydrology' && (
          <Suspense fallback={<div role="status">{tt("Loading…", "লোড হচ্ছে…")}</div>}>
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
        </Suspense>
        )}

        {/* Community, Microzones & Bangla SMS Tab */}
        {activeTab === 'community' && (
          <SectionIntro title={tt('Reports from people on the ground', 'মাঠ থেকে মানুষের রিপোর্ট')} text={tt('Seen a canal being filled or a bank collapsing? Take a photo, mark the place and send it. Officials can check satellite alerts against your reports.', 'খাল ভরাট বা তীর ভাঙতে দেখেছেন? ছবি তুলুন, জায়গা চিহ্নিত করে পাঠান। কর্মকর্তারা আপনার রিপোর্টের সাথে স্যাটেলাইট সতর্কতা মিলিয়ে দেখতে পারেন।')} />
        )}
        {activeTab === 'community' && (
          <Suspense fallback={<div role="status">{tt("Loading…", "লোড হচ্ছে…")}</div>}>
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
          />
        </Suspense>
        )}
        {/* Government Operations, RBAC Case Lifecycle & MLOps Tab */}
        {activeTab === 'ops' && (
          <SectionIntro title={tt('What officials are doing', 'কর্মকর্তারা কী করছেন')} text={tt('Cases opened from satellite alerts and citizen reports, who is handling them, and what has happened so far.', 'স্যাটেলাইট সতর্কতা ও নাগরিক রিপোর্ট থেকে খোলা কেস, কে দেখছেন, আর এ পর্যন্ত কী হয়েছে।')} />
        )}
        {activeTab === 'ops' && (
          <Suspense fallback={<div role="status">{tt("Loading…", "লোড হচ্ছে…")}</div>}>
          <GovOpsPanel
            region={activeRegion}
            analysis={currentAnalysis}
          />
        </Suspense>
        )}
        <footer className="pt-2 text-center print:hidden">
          <button type="button" onClick={() => setPrivacyOpen(true)} className="min-h-11 px-3 text-sm text-ink-muted underline hover:text-ink">
            {tt('Privacy', 'গোপনীয়তা')}
          </button>
        </footer>
      </main>

      {privacyOpen && <PrivacyDialog onClose={() => setPrivacyOpen(false)} />}

      {reportsOpen && (<Suspense fallback={<div role="status">{tt("Loading…", "লোড হচ্ছে…")}</div>}>
          <EvidenceModal
        open={reportsOpen}
        region={activeRegion}
        analysis={currentAnalysis}
        onClose={() => setReportsOpen(false)}
        onExportGeoJson={handleExportGeoJson}
      />
        </Suspense>)}

      {briefOpen && (<Suspense fallback={<div role="status">{tt("Loading…", "লোড হচ্ছে…")}</div>}>
          <ExecutiveBriefModal
        open={briefOpen}
        region={activeRegion}
        activeModule={activeModule}
        analysis={currentAnalysis}
        onClose={() => setBriefOpen(false)}
      />
        </Suspense>)}

      <GuidedTourOverlay
        stepIndex={tourStep}
        onStepChange={handleTourStepChange}
        onClose={() => setTourStep(null)}
        lang={lang}
      />
      <AssistantChat
        lang={lang}
        placeId={mapViewMode === 'pilot' ? activeRegionId : ''}
        hidden={tourStep !== null}
        onAction={handleAssistantAction}
      />
    </div>
  );
    }

export default App;
