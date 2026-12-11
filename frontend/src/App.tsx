import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Languages, Printer } from 'lucide-react';
import { api } from './api/client';
import { CommunityPanel } from './components/community/CommunityPanel';
import { HydrologyPanel } from './components/hydrology/HydrologyPanel';
import { GuidedTourOverlay } from './components/layout/GuidedTourOverlay';
import { Sidebar } from './components/layout/Sidebar';
import type { BangladeshMapHandle, MapDrawMode } from './components/map/BangladeshMap';
import { HotspotQueueTable } from './components/map/HotspotQueueTable';
import { InspectorPanel, type ScanAnywhereTarget } from './components/map/InspectorPanel';
import { MapStage } from './components/map/MapStage';
import { EvidenceModal } from './components/reports/EvidenceModal';
import { ExecutiveBriefModal } from './components/reports/ExecutiveBriefModal';
import { GovOpsPanel } from './components/ops/GovOpsPanel';
import { SatelliteMLPanel } from './components/review/SatelliteMLPanel';
import type {
  AnalysisSummary,
  LayerKey,
  MapViewMode,
  MLPredictionResponse,
  ModuleId,
  NavTab,
  ObservationItem,
  RegionItem,
} from './types/canalwatch';
import { downloadBlob } from './utils/format';
import { UI_TEXT, type UiLang } from './utils/i18n';

const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  'water-loss': true,
  'new-water': true,
  'ml-prob': true,
  'osm-waterways': true,
  'osm-wetlands': true,
  hydrorivers: false,
  hydrobasins: false,
  'real-erosion': false,
  'cegis-hotspots': false,
  'erosion-probability': false,
  'bank-risk': false,
  'canal-fill-risk': true,
  'admin-boundaries': false,
  detail: false,
  'high-vv': false,
  aoi: true,
  microzones: false,
};

export function App() {
  const mapRef = useRef<BangladeshMapHandle>(null);

  const [apiOnline, setApiOnline] = useState(false);
  const [basemap, setBasemap] = useState<any>(null);
  const [regions, setRegions] = useState<RegionItem[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [activeModule, setActiveModule] = useState<ModuleId>('charlife');
  const [activeRegionId, setActiveRegionId] = useState<string>('sariakandi');
  const [mapViewMode, setMapViewMode] = useState<MapViewMode>('bangladesh');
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
  const [hydroRivers, setHydroRivers] = useState<GeoJSON.FeatureCollection | null>(null);
  const [hydroBasins, setHydroBasins] = useState<GeoJSON.FeatureCollection | null>(null);
  const [realErosion, setRealErosion] = useState<GeoJSON.FeatureCollection | null>(null);
  const [cegisHotspots, setCegisHotspots] = useState<GeoJSON.FeatureCollection | null>(null);
  const [erosionProb, setErosionProb] = useState<GeoJSON.FeatureCollection | null>(null);
  const [bankRisk, setBankRisk] = useState<GeoJSON.FeatureCollection | null>(null);
  const [canalFillRisk, setCanalFillRisk] = useState<GeoJSON.FeatureCollection | null>(null);
  const [adminBoundaries, setAdminBoundaries] = useState<any>(null);
  const [microzones, setMicrozones] = useState<GeoJSON.FeatureCollection | null>(null);
  const [observations, setObservations] = useState<ObservationItem[]>([]);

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
  const [lang, setLang] = useState<UiLang>('en');
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('hydrolens_guide_dismissed') === '1';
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
  const t = UI_TEXT[lang];

  const activeRegion = useMemo(
    () => regions.find((r) => r.id === activeRegionId) || regions[0] || null,
    [regions, activeRegionId]
  );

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
  const refreshPilotData = useCallback((regionId: string, preferredAnalysisId?: string) => {
    setMlResult(null);
    setMlStatusNote(null);
    setCandidateHistory(null);

    api.getOsmWaterwaysGeoJson(regionId).then(setOsmWaterways).catch(() => setOsmWaterways(null));
    api.getOsmWetlandsGeoJson(regionId).then(setOsmWetlands).catch(() => setOsmWetlands(null));
    api.getHydroRiversGeoJson(regionId).then(setHydroRivers).catch(() => setHydroRivers(null));
    api.getHydroBasinsGeoJson(regionId).then(setHydroBasins).catch(() => setHydroBasins(null));
    api.getAdminBoundariesGeoJson(regionId).then(setAdminBoundaries).catch(() => setAdminBoundaries(null));
    api.getMicrozonesGeoJson(regionId).then(setMicrozones).catch(() => setMicrozones(null));
    api.getObservations(regionId, 50).then(setObservations).catch(() => setObservations([]));

    api
      .getAnalyses(regionId, 100)
      .then((rows) => {
        setAnalyses(rows);
        if (!rows.length) {
          setSelectedAnalysisId(null);
          setSelectedAnalysisDetail(null);
          setAnalysisGeoJson(null);
          return;
        }
        const sorted = [...rows].sort((a, b) =>
          String(b.after?.datetime || b.created_at).localeCompare(String(a.after?.datetime || a.created_at))
        );
        const target = (preferredAnalysisId && rows.find((r) => r.id === preferredAnalysisId)) || sorted[0];
        setSelectedAnalysisId(target.id);
      })
      .catch(() => {
        setAnalyses([]);
        setSelectedAnalysisId(null);
      });
  }, []);

  useEffect(() => {
    if (!activeRegionId) return;
    refreshPilotData(activeRegionId);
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
    api.getAnalysisDetail(selectedAnalysisId).then(setSelectedAnalysisDetail).catch(() => {});
    api.getAnalysisGeoJson(selectedAnalysisId).then(setAnalysisGeoJson).catch(() => setAnalysisGeoJson(null));
    api.getAnalysisExposure(selectedAnalysisId, 150).then(setAnalysisExposure).catch(() => setAnalysisExposure(null));
  }, [selectedAnalysisId]);

  const handleSelectPilot = useCallback((pilot: RegionItem) => {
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
        mapRef.current?.drawScanAnywhereBox(res.bbox, [res.lat, res.lon], res.suggested_label);
      } catch (err: any) {
        setScanStatusNote(err.message || 'Location must be inside Bangladesh.');
      }
    },
    []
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

  const mlGeoJson = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!mlResult) return null;
    if (mlResult.geojson?.features) return mlResult.geojson;
    if (mlResult.features) return { type: 'FeatureCollection', features: mlResult.features };
    return null;
  }, [mlResult]);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#f3f6f3] text-[#172620]">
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

      <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-5 max-w-[1600px] mx-auto w-full">
        {/* Top Bar + 1-Click 5-Pilot Quick Switcher */}
        <header className="space-y-3 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-brand-600">
                {activeModule === 'charlife' ? t.headerCharlife : t.headerCanalwatch}
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                {t.mainTitle}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleTourStepChange(0)}
                className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 inline-flex items-center gap-1.5 shadow-sm"
              >
                <Compass className="w-3.5 h-3.5 text-emerald-400" />
                {t.guidedTour}
              </button>
              <button
                type="button"
                onClick={() => toggleGuide(false)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:border-brand-600 hover:text-brand-700"
              >
                Quick Guide
              </button>
              <button
                type="button"
                onClick={() => setBriefOpen(true)}
                className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                {t.execBrief}
              </button>
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === 'en' ? 'bn' : 'en'))}
                className="h-8 px-2.5 rounded-lg border border-emerald-900/20 bg-emerald-50 text-emerald-900 text-xs font-bold hover:bg-emerald-100 inline-flex items-center gap-1.5"
                title="Switch interface language between English and Bangla"
              >
                <Languages className="w-3.5 h-3.5" />
                {lang === 'en' ? 'বাংলা' : 'EN'}
              </button>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1.5" aria-label="Quick pilot switcher">
            <button
              type="button"
              onClick={() => {
                setActiveTab('overview');
                setMapViewMode('bangladesh');
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                mapViewMode === 'bangladesh'
                  ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-brand-600'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              {t.allBangladesh}
            </button>

            {regions.map((pilot) => {
              const active = mapViewMode === 'pilot' && activeRegionId === pilot.id;
              return (
                <button
                  key={pilot.id}
                  type="button"
                  onClick={() => {
                    handleSelectPilot(pilot);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      pilot.module === 'charlife' ? 'bg-char-500' : 'bg-canal-500'
                    }`}
                  />
                  {pilot.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Map & Overview Section (kept mounted so Canvas stays instant across tabs) */}
        <section className={activeTab === 'overview' ? 'space-y-5' : 'hidden'}>
          {!guideDismissed && (
            <div className="bg-gradient-to-r from-emerald-50/90 via-white to-cyan-50/70 border border-emerald-900/15 rounded-2xl px-4 py-3.5 shadow-sm flex flex-col gap-2.5 print:hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-900">
                  How to use HydroLens (3 quick steps)
                </div>
                <button
                  type="button"
                  onClick={() => toggleGuide(true)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-2 py-0.5 rounded hover:bg-white"
                >
                  Dismiss ×
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-white/90 border border-emerald-200/70">
                  <div className="font-bold text-emerald-900">1. Pick a site or Scan Anywhere</div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Click any pilot pill above or click <strong>Scan Anywhere</strong> to inspect any river or khal in Bangladesh.
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-white/90 border border-emerald-200/70">
                  <div className="font-bold text-slate-900">2. Read the map colors</div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    <span className="font-bold text-red-700">Red</span> = water turned into land (fill or sandbar);{' '}
                    <span className="font-bold text-cyan-700">Blue</span> = new water or riverbank cut.
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-white/90 border border-emerald-200/70">
                  <div className="font-bold text-slate-900">3. Check impact &amp; evidence</div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Review nearby buildings &amp; schools on the right, swipe Before/After imagery, or download a PDF report.
                  </p>
                </div>
              </div>
            </div>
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
            selectedAnalysis={selectedAnalysisDetail || analyses.find((a) => a.id === selectedAnalysisId) || null}
            analysisGeoJson={analysisGeoJson}
            mlGeoJson={mlGeoJson}
            mlRunning={mlRunning}
            mlStatusNote={mlStatusNote}
            osmWaterways={osmWaterways}
            osmWetlands={osmWetlands}
            hydroRivers={hydroRivers}
            hydroBasins={hydroBasins}
            realErosion={realErosion}
            cegisHotspots={cegisHotspots}
            erosionProb={erosionProb}
            bankRisk={bankRisk}
            canalFillRisk={visibleLayers['canal-fill-risk'] ? canalFillRisk : null}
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
          />
            <InspectorPanel
              region={activeRegion}
              activeModule={activeModule}
              analysis={selectedAnalysisDetail || analyses.find((a) => a.id === selectedAnalysisId) || null}
              analysisExposure={analysisExposure}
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
          <SatelliteMLPanel
            region={activeRegion}
            analysis={selectedAnalysisDetail || analyses.find((a) => a.id === selectedAnalysisId) || null}
            mlResult={mlResult}
            mlRunning={mlRunning}
            onRunMl={handleRunMlClassifier}
            onAnalysisCreated={(newId) => refreshPilotData(activeRegionId, newId)}
            candidateHistory={candidateHistory}
            candidateHistoryLoading={candidateHistoryLoading}
            onClearCandidateHistory={() => setCandidateHistory(null)}
          />
        )}

        {/* Hydrology & Bank-Shift Tab */}
        {activeTab === 'hydrology' && (
          <HydrologyPanel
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
        )}

        {/* Community, Microzones & Bangla SMS Tab */}
        {activeTab === 'community' && (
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
        )}
        {/* Government Operations, RBAC Case Lifecycle & MLOps Tab */}
        {activeTab === 'ops' && (
          <GovOpsPanel
            region={activeRegion}
            analysis={selectedAnalysisDetail || analyses.find((a) => a.id === selectedAnalysisId) || null}
          />
        )}
      </main>

      <EvidenceModal
        open={reportsOpen}
        region={activeRegion}
        analysis={selectedAnalysisDetail || analyses.find((a) => a.id === selectedAnalysisId) || null}
        onClose={() => setReportsOpen(false)}
        onExportGeoJson={handleExportGeoJson}
      />

      <ExecutiveBriefModal
        open={briefOpen}
        region={activeRegion}
        activeModule={activeModule}
        analysis={selectedAnalysisDetail || analyses.find((a) => a.id === selectedAnalysisId) || null}
        onClose={() => setBriefOpen(false)}
      />

      <GuidedTourOverlay
        stepIndex={tourStep}
        onStepChange={handleTourStepChange}
        onClose={() => setTourStep(null)}
      />
    </div>
  );
}

export default App;
