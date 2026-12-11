import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Globe2,
  Layers,
  Minus,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  AnalysisSummary,
  LayerKey,
  MapViewMode,
  ModuleId,
  ObservationItem,
  RegionItem,
  SearchRegionResult,
} from '../../types/canalwatch';
import { dhakaIsoDate, formatHectares } from '../../utils/format';
import { UI_TEXT, type UiLang } from '../../utils/i18n';
import { BangladeshMap, type BangladeshMapHandle, type MapDrawMode } from './BangladeshMap';

interface MapStageProps {
  mapRef: React.RefObject<BangladeshMapHandle>;
  lang: UiLang;
  basemap: any;
  regions: RegionItem[];
  activeRegion: RegionItem | null;
  activeModule: ModuleId;
  mapViewMode: MapViewMode;
  visibleLayers: Record<LayerKey, boolean>;
  analyses: AnalysisSummary[];
  selectedAnalysis: AnalysisSummary | null;
  analysisGeoJson: GeoJSON.FeatureCollection | null;
  mlGeoJson: GeoJSON.FeatureCollection | null;
  mlRunning: boolean;
  mlStatusNote: string | null;
  osmWaterways: GeoJSON.FeatureCollection | null;
  osmWetlands: GeoJSON.FeatureCollection | null;
  hydroRivers: GeoJSON.FeatureCollection | null;
  hydroBasins: GeoJSON.FeatureCollection | null;
  realErosion: GeoJSON.FeatureCollection | null;
  cegisHotspots: GeoJSON.FeatureCollection | null;
  erosionProb: GeoJSON.FeatureCollection | null;
  bankRisk: GeoJSON.FeatureCollection | null;
  canalFillRisk: GeoJSON.FeatureCollection | null;
  adminBoundaries: any;
  microzones: GeoJSON.FeatureCollection | null;
  observations: ObservationItem[];
  drawMode: MapDrawMode;
  onPilotSelect: (pilot: RegionItem) => void;
  onSetMapViewMode: (mode: MapViewMode) => void;
  onToggleLayer: (key: LayerKey) => void;
  onSelectAnalysisId: (id: string) => void;
  onRunMlClassifier: () => void;
  onToggleScanAnywhere: () => void;
  onMapClick: (lngLat: [number, number]) => void;
  onCandidateHistoryClick: (analysisId: string, featureIndex: number) => void;
}

const QUICK_CHIPS: Array<{ key: LayerKey; label: string }> = [
  { key: 'water-loss', label: 'Lost Water (Red)' },
  { key: 'new-water', label: 'New Water (Blue)' },
  { key: 'ml-prob', label: 'AI Land Cover' },
  { key: 'canal-fill-risk', label: '12-mo Fill Risk' },
  { key: 'osm-waterways', label: 'Canals & Khals' },
  { key: 'hydrorivers', label: 'Major River Lines' },
  { key: 'detail', label: 'Fill vs. Plants' },
  { key: 'microzones', label: 'Watch Zones' },
];

const ALL_LAYER_LABELS: Array<{ key: LayerKey; label: string }> = [
  { key: 'water-loss', label: 'Lost Water (Red · Suspected Fill / Sandbar)' },
  { key: 'new-water', label: 'New Water / Bank Cut (Blue)' },
  { key: 'ml-prob', label: 'AI Land-Cover Mask (PyTorch U-Net)' },
  { key: 'detail', label: 'Fill vs. Plants Subclasses' },
  { key: 'high-vv', label: 'Radar Built/Fill Signal (SAR)' },
  { key: 'aoi', label: 'Monitoring Area Outline' },
  { key: 'osm-waterways', label: 'Mapped Canals & Khals (OSM)' },
  { key: 'osm-wetlands', label: 'Mapped Wetlands / Haors (OSM)' },
  { key: 'hydrorivers', label: 'Coarse Major River Lines' },
  { key: 'hydrobasins', label: 'Watershed Subbasins' },
  { key: 'real-erosion', label: 'River Bank Erosion Rate 2000–2019 (REAL)' },
  { key: 'cegis-hotspots', label: 'CEGIS Predicted Erosion Hotspots (Jamuna)' },
  { key: 'erosion-probability', label: 'Erosion Probability Next Year (AI, river reaches)' },
  { key: 'bank-risk', label: 'Bank Risk Strips (>50 m retreat chance, banks and chars)' },
  { key: 'canal-fill-risk', label: '12-mo Canal Fill Risk (AI hotspots)' },
  { key: 'admin-boundaries', label: 'Upazila & Union Borders' },
  { key: 'microzones', label: 'Local Watch Zones' },
];

export function MapStage({
  mapRef,
  lang,
  basemap,
  regions,
  activeRegion,
  activeModule,
  mapViewMode,
  visibleLayers,
  analyses,
  selectedAnalysis,
  analysisGeoJson,
  mlGeoJson,
  mlRunning,
  mlStatusNote,
  osmWaterways,
  osmWetlands,
  hydroRivers,
  hydroBasins,
  realErosion,
  cegisHotspots,
  erosionProb,
  bankRisk,
  canalFillRisk,
  adminBoundaries,
  microzones,
  observations,
  drawMode,
  onPilotSelect,
  onSetMapViewMode,
  onToggleLayer,
  onSelectAnalysisId,
  onRunMlClassifier,
  onToggleScanAnywhere,
  onMapClick,
  onCandidateHistoryClick,
}: MapStageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchRegionResult[]>([]);
  const [layersOpen, setLayersOpen] = useState(false);
  const [playing, setPlaying] = useState(false);

  const orderedAnalyses = [...analyses].sort((a, b) =>
    String(a.after?.datetime || a.created_at).localeCompare(String(b.after?.datetime || b.created_at))
  );
  const currentIdx = Math.max(
    0,
    orderedAnalyses.findIndex((a) => a.id === selectedAnalysis?.id)
  );

  useEffect(() => {
    if (!playing || orderedAnalyses.length <= 1) return;
    const timer = window.setInterval(() => {
      const nextIdx = (currentIdx + 1) % orderedAnalyses.length;
      onSelectAnalysisId(orderedAnalyses[nextIdx].id);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [playing, currentIdx, orderedAnalyses, onSelectAnalysisId]);

  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    setSearchResults(mapRef.current?.searchRegions(q, 8) || []);
  };

  const t = UI_TEXT[lang];
  const canalMode = activeModule === 'canalwatch';
  const lossHa = selectedAnalysis?.metrics?.water_to_land_change?.area_hectares;
  const gainHa = selectedAnalysis?.metrics?.new_water_extent?.area_hectares;

  return (
    <div className="bg-white border border-emerald-950/10 rounded-2xl shadow-sm overflow-hidden flex flex-col">
      {/* Map Header */}
      <div className="px-4 py-3 border-b border-emerald-950/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-7 h-7 rounded-lg bg-brand-50 text-brand-600 font-bold text-xs grid place-items-center">
            01
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900 leading-tight">
              {mapViewMode === 'bangladesh' ? 'Bangladesh Rivers & Pilot Atlas' : activeRegion?.label || 'Bangladesh'}
            </h2>
            <p className="text-xs text-slate-500">
              {mapViewMode === 'bangladesh'
                ? '544 Upazilas · 176,295 1:1 OSM rivers & canals · Click anywhere to AI scan'
                : `${activeRegion?.upazila || ''}, ${activeRegion?.district || ''} · Bangladesh`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Upazila / Pilot Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="h-8 pl-8 pr-3 w-44 sm:w-52 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 focus:outline-none"
            />
            {searchResults.length > 0 && (
              <div className="absolute right-0 top-9 z-40 w-64 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                {searchResults.map((item, idx) => (
                  <button
                    key={`${item.name}-${idx}`}
                    type="button"
                    onClick={() => {
                      mapRef.current?.focusRegionResult(item);
                      setSearchQuery(item.name);
                      setSearchResults([]);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-brand-50 border-b border-slate-100 last:border-0"
                  >
                    <div className="text-xs font-semibold text-slate-900">{item.name}</div>
                    {item.subtitle && <div className="text-[11px] text-slate-500">{item.subtitle}</div>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleScanAnywhere}
            className={`h-8 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition ${
              drawMode === 'scan-anywhere'
                ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                : 'border-emerald-600/40 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
            title="Click any river, canal, or upazila in Bangladesh to run live AI + SAR + exposure scan"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {drawMode === 'scan-anywhere' ? 'Cancel Scan' : 'Scan Anywhere'}
          </button>

          <button
            type="button"
            onClick={() => onSetMapViewMode('bangladesh')}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              mapViewMode === 'bangladesh'
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <Globe2 className="w-3.5 h-3.5" />
            {t.bangladeshBtn}
          </button>

          <button
            type="button"
            onClick={() => onSetMapViewMode('pilot')}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              mapViewMode === 'pilot'
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            {t.pilotZoomBtn}
          </button>

          <button
            type="button"
            onClick={() =>
              mapRef.current?.exportPNG(
                `hydrolens-${activeRegion?.id || 'bangladesh'}-map.png`,
                `HydroLens · ${activeRegion?.label || 'Bangladesh'}`
              )
            }
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-1.5"
            title="Download map PNG"
          >
            <Download className="w-3.5 h-3.5" />
            PNG
          </button>

          <button
            type="button"
            onClick={() => setLayersOpen((o) => !o)}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
              layersOpen
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            {t.layersBtn}
          </button>
        </div>
      </div>

      {/* Canvas Map Stage */}
      <div className="relative h-[500px] lg:h-[560px] bg-[#cfe1e4]">
        <BangladeshMap
          ref={mapRef}
          basemap={basemap}
          regions={regions}
          activeRegion={activeRegion}
          activeModule={activeModule}
          mapViewMode={mapViewMode}
          visibleLayers={visibleLayers}
          analysisId={selectedAnalysis?.id || null}
          analysisGeoJson={analysisGeoJson}
          mlGeoJson={mlGeoJson}
          osmWaterways={osmWaterways}
          osmWetlands={osmWetlands}
          hydroRivers={hydroRivers}
          hydroBasins={hydroBasins}
          realErosion={realErosion}
          cegisHotspots={cegisHotspots}
          erosionProb={erosionProb}
          bankRisk={bankRisk}
          canalFillRisk={canalFillRisk}
          adminBoundaries={adminBoundaries}
          microzones={microzones}
          observations={observations}
          drawMode={drawMode}
          onPilotSelect={onPilotSelect}
          onMapClick={onMapClick}
          onCandidateHistoryClick={onCandidateHistoryClick}
        />

        {/* Top status badge */}
        <div className="absolute top-3 left-3 z-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/95 border border-emerald-950/15 shadow-sm text-xs font-semibold text-slate-800 pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-brand-600" />
          <span>
            {mapViewMode === 'bangladesh'
              ? 'All of Bangladesh · Click any pin, or click Scan Anywhere'
              : `Viewing site · ${activeRegion?.label || ''}`}
          </span>
        </div>

        {/* Date & Area Comparison Banner (Pilot View) */}
        {mapViewMode === 'pilot' && selectedAnalysis && (
          <div className="absolute top-12 left-3 z-10 inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 max-w-[calc(100%-110px)] px-3 py-1.5 rounded-lg bg-white/95 border border-emerald-950/15 shadow-sm text-xs font-semibold pointer-events-none">
            <span className="text-slate-900">
              {dhakaIsoDate(selectedAnalysis.before?.datetime)} → {dhakaIsoDate(selectedAnalysis.after?.datetime)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-[#b93829]">
              {canalMode ? 'Suspected fill' : 'Exposed char'}: {formatHectares(lossHa)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-[#0e7490]">
              {canalMode ? 'New water' : 'New water / cut'}: {formatHectares(gainHa)}
            </span>
          </div>
        )}

        {/* Active drawing banner */}
        {drawMode !== 'none' && (
          <div
            className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full text-white text-xs font-bold shadow-md ${
              drawMode === 'scan-anywhere' ? 'bg-emerald-600' : 'bg-amber-500'
            }`}
          >
            {drawMode === 'scan-anywhere'
              ? 'Nationwide AI Scan — click any river, khal, or upazila in Bangladesh'
              : `Drawing mode active (${drawMode.replace('-', ' ')}) — click on the map`}
          </div>
        )}

        {/* Zoom Controls */}
        <div className="absolute top-3 right-3 z-10 flex flex-col bg-white/95 border border-emerald-950/15 rounded-lg shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            className="w-8 h-8 grid place-items-center text-slate-700 hover:bg-brand-50 hover:text-brand-700 border-b border-slate-100"
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            className="w-8 h-8 grid place-items-center text-slate-700 hover:bg-brand-50 hover:text-brand-700 border-b border-slate-100"
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => (mapViewMode === 'bangladesh' ? mapRef.current?.fitBangladesh(true) : mapRef.current?.focusPilot())}
            className="w-8 h-8 grid place-items-center text-slate-700 hover:bg-brand-50 hover:text-brand-700"
            aria-label="Recenter map"
          >
            <Crosshair className="w-4 h-4" />
          </button>
        </div>

        {/* Layers Popover */}
        {layersOpen && (
          <div className="absolute top-12 right-3 z-30 w-68 max-h-[75%] overflow-y-auto p-3.5 rounded-xl bg-white border border-slate-200 shadow-xl">
            <div className="text-xs font-bold text-slate-900 mb-2">Visible map layers</div>
            <div className="space-y-1.5">
              {ALL_LAYER_LABELS.map((item) => (
                <label key={item.key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(visibleLayers[item.key])}
                    onChange={() => onToggleLayer(item.key)}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
            {visibleLayers['real-erosion'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">Bank erosion rate, 2000–2019 (mean per ~10 km reach)</div>
                {[['#2c7bb6', '< 5 m/yr'], ['#fdae61', '5–15 m/yr'], ['#f46d43', '15–30 m/yr'], ['#a50026', '> 30 m/yr']].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-5 h-1.5 rounded" style={{ background: c }} />
                    <span>{t}</span>
                  </div>
                ))}
                <div>
                  {realErosion ? `${realErosion.features.length} reaches across Bangladesh. ` : 'Layer not available. '}
                  Landsat screening layer, not a forecast. Source: REAL, Langhorst &amp; Pavelsky 2022 (CC BY 4.0).
                </div>
              </div>
            )}
            {visibleLayers['erosion-probability'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">Chance this land is river by next post-monsoon</div>
                {[['#fed976', '20–40%'], ['#fd8d3c', '40–60%'], ['#bd0026', 'over 60%']].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-4 h-3 rounded-sm" style={{ background: c, opacity: 0.8 }} />
                    <span>{t}</span>
                  </div>
                ))}
                <div>
                  {erosionProb ? `${erosionProb.features.length} areas across ${Object.keys((erosionProb as any).metadata?.sites || {}).length || 'several'} river reaches (chars included). ` : 'Layer not available. '}
                  2D U-Net on four years of satellite water masks. On reaches it never saw it ranked next-year erosion at AUC 0.91–0.92
                  (simple baselines 0.80–0.85). Shows where erosion is likely, not the exact bank line; misses sudden new channels.
                </div>
              </div>
            )}
            {visibleLayers['bank-risk'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">Chance each bank retreats more than 50 m by next post-monsoon</div>
                {[['#16a34a', 'under 10%'], ['#facc15', '10–22%'], ['#f97316', '22–40%'], ['#dc2626', '40% or more']].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-5 h-1.5 rounded-sm" style={{ background: c }} />
                    <span>{t}</span>
                  </div>
                ))}
                <div>
                  {bankRisk ? `${bankRisk.features.length} bank segments (250 m) across ${Object.keys((bankRisk as any).metadata?.sites || {}).length} reaches. ` : 'Layer not available. '}
                  Combines the 2D U-Net, recent retreats and how much each bank usually moves. On held-out reaches: AUC 0.82,
                  calibrated from 2% to 55% (base rate 21%). Banks that have stopped moving (protected or stable) are
                  no longer flagged for erosion they had years ago. Solid lines are outer banks (braided ones included), dashed lines
                  are char edges; the Teesta's score is weaker (AUC 0.70). Click a segment for its 1-year band and the
                  buildings inside it.
                </div>
              </div>
            )}
            {visibleLayers['canal-fill-risk'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">12-month persistent canal-water loss risk</div>
                {[['#f59e0b', '18–30% (Moderate)'], ['#ea580c', '30–45% (High)'], ['#dc2626', '≥ 45% (Very High)']].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-4 h-3 rounded-sm" style={{ background: c, opacity: 0.8 }} />
                    <span>{t}</span>
                  </div>
                ))}
                <div>
                  {canalFillRisk?.features?.length
                    ? `${canalFillRisk.features.length} hotspot stretch(es) inside the 80 m OSM canal corridor.`
                    : 'Shown on canal-module sites with paired Sentinel-2 scans.'}
                </div>
              </div>
            )}
            {visibleLayers['cegis-hotspots'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <div className="flex items-center gap-2 font-bold text-slate-700">
                  <span className="inline-block w-4 h-3 rounded-sm border-2 border-dashed" style={{ borderColor: '#7b2cbf', background: 'rgba(123,44,191,0.12)' }} />
                  CEGIS predicted erosion hotspots
                </div>
                <div>
                  {cegisHotspots ? `${cegisHotspots.features.length} areas on the Jamuna. ` : 'Layer not available. '}
                  Areas CEGIS predicted for severe erosion (2018/2019 prediction for BWDB), via Freihardt &amp; Frey 2023 (CC BY 4.0).
                  A reference, not a HydroLens forecast.
                </div>
              </div>
            )}
            {visibleLayers['osm-wetlands'] && (
              <p className="mt-2.5 text-[11px] leading-relaxed text-slate-600">
                {osmWetlands
                  ? osmWetlands.features.length > 0
                    ? `${osmWetlands.features.length} contributor-mapped wetland polygon(s) loaded for this pilot; reference only, not an official boundary.`
                    : 'No mapped wetland polygons in this pilot window. This does not prove wetlands are absent.'
                  : 'OSM wetland reference is unavailable for this pilot window.'}
              </p>
            )}
            <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">
              OSM, HydroRIVERS, and ADM3/ADM4 layers are contextual references, not legal parcel boundaries.
            </p>
          </div>
        )}

        {/* Dynamic Live Legend */}
        <div className="absolute left-3 bottom-14 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-lg bg-white/95 border border-emerald-950/15 shadow-sm text-[11px] font-semibold text-slate-700 pointer-events-none">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block w-3 h-1 rounded bg-[#2c7e96]" />
            {t.rivers}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block w-3 h-[3px] rounded bg-[#188ea3]" />
            {t.canals}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block w-3 h-2.5 rounded-sm bg-[#69b8bf] border border-[#267885]" />
            {t.wetland}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block w-3 h-2.5 rounded-sm bg-[#eb5a46]/60 border border-[#c93e2e]" />
            {canalMode ? t.suspectedFill : t.exposedChar}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block w-3 h-2.5 rounded-sm bg-[#22b8cf]/50 border border-[#0e7490]" />
            {canalMode ? t.newWaterExtent : t.newWaterCut}
          </span>
        </div>
      </div>

      {/* Saved-Analysis Timeline & Quick Layer Chips */}
      <div className="px-4 py-3 bg-slate-50/90 border-t border-emerald-950/10 space-y-2.5">
        {orderedAnalyses.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentIdx <= 0}
                onClick={() => onSelectAnalysisId(orderedAnalyses[Math.max(0, currentIdx - 1)].id)}
                className="h-7 w-7 grid place-items-center rounded-md border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                title="Older saved review"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={orderedAnalyses.length <= 1}
                onClick={() => setPlaying((p) => !p)}
                className="h-7 px-2.5 rounded-md border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1 disabled:opacity-40"
              >
                {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                disabled={currentIdx >= orderedAnalyses.length - 1}
                onClick={() =>
                  onSelectAnalysisId(orderedAnalyses[Math.min(orderedAnalyses.length - 1, currentIdx + 1)].id)
                }
                className="h-7 w-7 grid place-items-center rounded-md border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
                title="Newer saved review"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-w-[200px]">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-slate-800">
                  Saved review: {dhakaIsoDate(selectedAnalysis?.before?.datetime)} →{' '}
                  {dhakaIsoDate(selectedAnalysis?.after?.datetime)}
                </span>
                <span className="text-slate-500 tabular-nums">
                  {currentIdx + 1} / {orderedAnalyses.length}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, orderedAnalyses.length - 1)}
                value={currentIdx}
                onChange={(e) => {
                  const target = orderedAnalyses[Number(e.target.value)];
                  if (target) onSelectAnalysisId(target.id);
                }}
                className="w-full accent-brand-600 h-1.5 bg-slate-200 rounded-lg cursor-pointer"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_CHIPS.map((chip) => {
            const active = Boolean(visibleLayers[chip.key]);
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => onToggleLayer(chip.key)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                  active
                    ? 'bg-brand-600 text-white border-brand-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {chip.label}
              </button>
            );
          })}

          <button
            type="button"
            disabled={!selectedAnalysis || mlRunning}
            onClick={onRunMlClassifier}
            className="ml-auto px-3 py-1 rounded-full text-xs font-semibold bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {mlRunning ? t.runningMl : t.runMl}
          </button>
        </div>

        {mlStatusNote && (
          <div className="text-xs px-3 py-1.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-900">
            {mlStatusNote}
          </div>
        )}
      </div>
    </div>
  );
}
