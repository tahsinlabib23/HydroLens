import { useEffect, useMemo, useState } from 'react';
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
import { dhakaIsoDate, formatHectares, pictureDate, strongPondWarnings, toBnDigits } from '../../utils/format';
import { chosenMapEngine } from './mapEngine.ts';
import { inTen } from '../../utils/everyday';
import { SIMPLE_LAYERS, useSimple } from '../../utils/viewMode';
import { peopleRange } from './peopleRange.ts';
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
  realErosion: GeoJSON.FeatureCollection | null;
  cegisHotspots: GeoJSON.FeatureCollection | null;
  cegis2026: any;
  erosionProb: GeoJSON.FeatureCollection | null;
  bankRisk: GeoJSON.FeatureCollection | null;
  canalFillRisk: GeoJSON.FeatureCollection | null;
  pondLoss: any;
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
  viewedPlace?: SearchRegionResult | null;
  onViewPlace?: (item: SearchRegionResult | null) => void;
  onOpenNearestPilot?: (pilotId: string) => void;
}

const QUICK_CHIPS: Array<{ key: LayerKey; label: string; bn: string }> = [
  { key: 'water-loss', label: 'Water lost (red)', bn: 'হারানো পানি (লাল)' },
  { key: 'new-water', label: 'New water (blue)', bn: 'নতুন পানি (নীল)' },
  { key: 'ml-prob', label: 'AI land map', bn: 'এআই ভূমি মানচিত্র' },
  { key: 'canal-fill-risk', label: 'Canals may shrink (12 mo, experimental)', bn: 'খাল সরু হওয়ার ঝুঁকি (১২ মাস, পরীক্ষামূলক)' },
  { key: 'pond-loss', label: 'Ponds that lost water', bn: 'পানি হারানো পুকুর' },
  { key: 'osm-waterways', label: 'Canals', bn: 'খাল' },
  { key: 'detail', label: 'Filled or plants', bn: 'ভরাট না গাছপালা' },
  { key: 'microzones', label: 'Watch zones', bn: 'নজরদারি এলাকা' },
];

const ALL_LAYER_LABELS: Array<{ key: LayerKey; label: string; bn: string }> = [
  { key: 'water-loss', label: 'Red: water that became land (fill or sandbar)', bn: 'লাল: পানি থেকে মাটি (ভরাট বা চর)' },
  { key: 'new-water', label: 'Blue: land that became water (bank or sandbar)', bn: 'নীল: মাটি থেকে পানি (তীর বা চর)' },
  { key: 'ml-prob', label: 'AI land-cover map', bn: 'এআই ভূমি-আচ্ছাদন মানচিত্র' },
  { key: 'detail', label: 'Filled vs. choked by plants', bn: 'ভরাট নাকি গাছপালায় আটকানো' },
  { key: 'high-vv', label: 'Radar sign of new building or fill', bn: 'রাডারে নতুন স্থাপনা বা ভরাটের চিহ্ন' },
  { key: 'aoi', label: 'Outline of the watched area', bn: 'নজরদারি এলাকার সীমারেখা' },
  { key: 'osm-waterways', label: 'Mapped canals and khals', bn: 'মানচিত্রে থাকা খাল' },
  { key: 'osm-wetlands', label: 'Mapped wetlands and haors', bn: 'মানচিত্রে থাকা জলাভূমি ও হাওর' },
  { key: 'real-erosion', label: 'Past riverbank erosion, 2000–2019 (measured)', bn: 'আগের নদীভাঙন, ২০০০–২০১৯ (মাপা)' },
  { key: 'cegis-hotspots', label: 'Erosion hotspots predicted by CEGIS (Jamuna)', bn: 'সিইজিআইএস-এর ভাঙন-প্রবণ এলাকা (যমুনা)' },
  { key: 'cegis-2026', label: 'CEGIS 2026 erosion forecast (official, by upazila)', bn: 'সিইজিআইএস ২০২৬ ভাঙন পূর্বাভাস (সরকারি, উপজেলা অনুযায়ী)' },
  { key: 'erosion-probability', label: 'Chance of erosion next year (AI)', bn: 'আগামী বছর ভাঙনের সম্ভাবনা (এআই)' },
  { key: 'bank-risk', label: 'Bank and char inspection priority', bn: 'তীর ও চর পরিদর্শনের অগ্রাধিকার' },
  { key: 'canal-fill-risk', label: 'Canals that may hold less water in 12 months (experimental AI)', bn: '১২ মাসে পানি কমতে পারে এমন খাল (পরীক্ষামূলক এআই)' },
  { key: 'pond-loss', label: 'Ponds and wetlands that lost water last year (to check)', bn: 'গত বছর পানি হারানো পুকুর ও জলাভূমি (যাচাই করুন)' },
  { key: 'admin-boundaries', label: 'Upazila and union borders', bn: 'উপজেলা ও ইউনিয়নের সীমানা' },
  { key: 'microzones', label: 'Local watch zones', bn: 'স্থানীয় নজরদারি এলাকা' },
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
  realErosion,
  cegisHotspots,
  cegis2026,
  erosionProb,
  bankRisk,
  canalFillRisk,
  pondLoss,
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
  viewedPlace,
  onViewPlace,
  onOpenNearestPilot,
}: MapStageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTried, setSearchTried] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchRegionResult[]>([]);
  const [layersOpen, setLayersOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showWeakPonds, setShowWeakPonds] = useState(false);
  const visitFirst = useMemo(
    () => (bankRisk?.features || []).filter((f) => f.properties?.visit_rank).sort((a, b) => a.properties!.visit_rank - b.properties!.visit_rank),
    [bankRisk]
  );
  const ponds = useMemo(() => strongPondWarnings(pondLoss), [pondLoss]);

  const orderedAnalyses = [...analyses].sort((a, b) =>
    pictureDate(a).localeCompare(pictureDate(b))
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
      setSearchTried(false);
      return;
    }
    setSearchResults(mapRef.current?.searchRegions(q, 8) || []);
    setSearchTried(true);
  };

  const openSearchResult = (item: SearchRegionResult) => {
    mapRef.current?.focusRegionResult(item);
    setSearchQuery(item.name);
    setSearchResults([]);
    setSearchTried(false);
    // a place without saved checks: show it on the country map, not under the old place's results
    onViewPlace?.(item.kind === 'pilot' ? null : item);
  };

  const t = UI_TEXT[lang];
  const simple = useSimple();
  const bnMode = lang === 'bn';
  const tt = (en: string, bn: string) => (bnMode ? bn : en);
  const canalMode = activeModule === 'canalwatch';
  const lossHa = selectedAnalysis?.metrics?.water_to_land_change?.area_hectares;
  const gainHa = selectedAnalysis?.metrics?.new_water_extent?.area_hectares;

  const seen = selectedAnalysis?.data_quality?.area_coverage_percent;
  const seenPercent = typeof seen === 'number' ? Math.round(seen) : null;

  const pondsWithWaterBack = (pondLoss?.features || []).filter((f: any) => f.properties?.recheck_status === 'water_back').length;

  // Count only warnings still open, as the answer card does; the ones where water came back are named apart
  const backIn = (weak: boolean) => (pondLoss?.features || []).filter((f: any) => f.properties?.recheck_status === 'water_back' && (f.properties?.tier === 'possible') === weak).length;
  const weakBack = backIn(true);
  const strongOpen = ponds.strong - backIn(false);
  const weakOpen = ponds.weaker - weakBack;
  const backNote = weakBack > 0 ? tt(` (+${weakBack} where water came back)`, ` (+${toBnDigits(weakBack)}টিতে পানি ফিরেছে)`) : '';

  const legend = (
        <>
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
          {selectedAnalysis && chosenMapEngine(window.location.search) === 'leaflet' && (
            <span className="inline-flex items-center gap-1.5">
              <i
                className="inline-block w-3 h-2.5 rounded-sm border border-slate-400"
                style={{ background: 'repeating-linear-gradient(135deg, #a3aaa6 0 2px, #dcdfdc 2px 5px)' }}
              />
              {tt('Not compared (no image or cloud)', 'তুলনা হয়নি (ছবি নেই বা মেঘ)')}
            </span>
          )}
        </>
  );

  return (
    <div className="bg-white border border-emerald-950/10 rounded-2xl shadow-sm overflow-hidden flex flex-col">
      {/* Map Header */}
      <div className="px-4 py-3 border-b border-emerald-950/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-base font-bold text-ink leading-tight">
              {mapViewMode === 'bangladesh' ? tt('Map of Bangladesh', 'বাংলাদেশের মানচিত্র') : activeRegion?.label || 'Bangladesh'}
            </h2>
            <p className="text-sm text-ink-muted">
              {mapViewMode === 'bangladesh'
                ? tt('Every river and canal. Choose a pin, or press Scan Anywhere and click on a river.', 'সব নদী ও খাল। একটি পিন বাছুন, অথবা “যেকোনো জায়গা দেখুন” চেপে নদীর উপর ক্লিক করুন।')
                : [activeRegion?.upazila, activeRegion?.district].filter((x) => x && !/Nationwide/i.test(String(x))).join(', ')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Upazila / Pilot Search */}
          <div className="relative">
            <Search aria-hidden="true" className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return; // still writing a Bangla letter
                if (e.key === 'Enter' && searchResults.length) openSearchResult(searchResults[0]);
                if (e.key === 'Escape') handleSearchChange('');
              }}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className="h-10 pl-9 pr-3 w-52 sm:w-60 text-sm rounded-xl border border-surface-line bg-surface-sunk focus:bg-white focus:border-brand-600"
            />
            <span className="sr-only" role="status" aria-live="polite">
              {searchTried ? tt(`${searchResults.length} results`, `${searchResults.length}টি ফল`) : ''}
            </span>
            {searchTried && searchResults.length === 0 && (
              <div className="absolute right-0 top-11 z-40 w-64 rounded-xl border border-slate-200 bg-white shadow-lg p-3 text-sm text-slate-700">
                {tt('No place or river found with that name. Try another spelling, in English or Bangla, or choose from the Place list.',
                  'এই নামে কোনো এলাকা বা নদী পাওয়া যায়নি। অন্য বানানে (বাংলা বা ইংরেজি) চেষ্টা করুন, অথবা এলাকা তালিকা থেকে বাছুন।')}
              </div>
            )}
            {searchResults.length > 0 && (
              <div className="absolute right-0 top-11 z-40 w-64 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                {searchResults.map((item, idx) => (
                  <button
                    key={`${item.name}-${idx}`}
                    type="button"
                    onClick={() => openSearchResult(item)}
                    className="w-full text-left px-3 py-2 hover:bg-brand-50 border-b border-slate-100 last:border-0"
                  >
                    <div className="text-sm font-semibold text-slate-900">{item.name}</div>
                    {item.subtitle && <div className="text-xs text-slate-500">{item.subtitle}</div>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleScanAnywhere}
            className={`h-10 px-3 rounded-xl border text-sm font-semibold inline-flex items-center gap-1.5 transition ${
              drawMode === 'scan-anywhere'
                ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                : 'border-emerald-600/40 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
            aria-pressed={drawMode === 'scan-anywhere'}
            title={tt('Then click any river or canal on the map to check it with satellite images', 'তারপর মানচিত্রে যেকোনো নদী বা খালে ক্লিক করুন')}
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            {drawMode === 'scan-anywhere' ? tt('Cancel', 'বাতিল') : tt('Scan Anywhere', 'যেকোনো জায়গা দেখুন')}
          </button>

          <button
            type="button"
            onClick={() => (mapViewMode === 'bangladesh' ? mapRef.current?.fitBangladesh(true) : onSetMapViewMode('bangladesh'))}
            className={`h-10 px-3 rounded-xl border text-sm font-semibold inline-flex items-center gap-1.5 transition ${
              mapViewMode === 'bangladesh'
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <Globe2 className="w-4 h-4" aria-hidden="true" />
            {t.bangladeshBtn}
          </button>

          <button
            type="button"
            onClick={() => (mapViewMode === 'pilot' ? mapRef.current?.focusPilot() : onSetMapViewMode('pilot'))}
            className={`h-10 px-3 rounded-xl border text-sm font-semibold inline-flex items-center gap-1.5 transition ${
              mapViewMode === 'pilot'
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <Crosshair className="w-4 h-4" aria-hidden="true" />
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
            className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-600 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-1.5"
            title={tt('Save the map as a picture (PNG)', 'মানচিত্রটি ছবি হিসেবে রাখুন (PNG)')}
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            {tt('Save image', 'ছবি রাখুন')}
          </button>

          <button
            type="button"
            onClick={() => setLayersOpen((o) => !o)}
            aria-expanded={layersOpen}
            aria-controls="map-layers-panel"
            className={`h-10 px-3 rounded-xl border text-sm font-semibold inline-flex items-center gap-1.5 ${
              layersOpen
                ? 'border-brand-600 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            {t.layersBtn}
          </button>
        </div>
      </div>

      {viewedPlace && mapViewMode === 'bangladesh' && (
        <div className="px-4 py-2.5 border-b border-amber-200 bg-amber-50 text-sm text-amber-950 flex flex-wrap items-center gap-x-3 gap-y-1.5" role="status">
          <span>
            <strong>{viewedPlace.name}</strong>
            {viewedPlace.subtitle ? ` · ${viewedPlace.subtitle}` : ''} ·{' '}
            {tt('No saved satellite check here yet.', 'এখানে এখনো কোনো সংরক্ষিত স্যাটেলাইট পর্যবেক্ষণ নেই।')}
          </span>
          {viewedPlace.nearestPilot && onOpenNearestPilot && (
            <button
              type="button"
              onClick={() => onOpenNearestPilot(viewedPlace.nearestPilot!.id)}
              className="h-9 px-3 rounded-lg border border-amber-700/40 bg-white font-semibold hover:bg-amber-100"
            >
              {tt(`Open nearest checked place: ${viewedPlace.nearestPilot.label} (${viewedPlace.nearestPilot.km} km)`,
                `কাছের পর্যবেক্ষিত এলাকা খুলুন: ${viewedPlace.nearestPilot.label} (${viewedPlace.nearestPilot.km} কিমি)`)}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleScanAnywhere}
            className="h-9 px-3 rounded-lg border border-emerald-700/40 bg-white font-semibold text-emerald-900 hover:bg-emerald-50"
          >
            {tt('Check this place: press, then click a river or canal', 'এই জায়গা দেখুন: চাপুন, তারপর নদী বা খালে ক্লিক করুন')}
          </button>
          <button type="button" onClick={() => onViewPlace?.(null)} className="h-9 px-2 rounded-lg font-semibold underline">
            {tt('Close', 'বন্ধ করুন')}
          </button>
        </div>
      )}

      {/* Canvas Map Stage */}
      <div
        className="relative h-[440px] sm:h-[500px] lg:h-[560px] bg-[#cfe1e4]"
        id="place-map"
        role="region"
        aria-label={bnMode
          ? `মানচিত্র: ${mapViewMode === 'bangladesh' ? 'পুরো বাংলাদেশ' : activeRegion?.label || 'বাংলাদেশ'}। সরাতে জুম বোতাম, এলাকা তালিকা বা খোঁজার ঘর ব্যবহার করুন।`
          : `Map: ${mapViewMode === 'bangladesh' ? 'all of Bangladesh' : activeRegion?.label || 'Bangladesh'}. Use the zoom buttons, the place list or the search box to move around.`}
      >
        <BangladeshMap
viewedPlace={viewedPlace}
          
          ref={mapRef}
          lang={lang}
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
          realErosion={realErosion}
          cegisHotspots={cegisHotspots}
          cegis2026={cegis2026}
          erosionProb={erosionProb}
          bankRisk={bankRisk}
          canalFillRisk={canalFillRisk}
          pondLoss={showWeakPonds ? pondLoss : ponds.layer}
          adminBoundaries={adminBoundaries}
          microzones={microzones}
          observations={observations}
          drawMode={drawMode}
          onPilotSelect={onPilotSelect}
          onMapClick={onMapClick}
          onCandidateHistoryClick={onCandidateHistoryClick}
        />

        {/* Top status badge */}
        <div className={`absolute top-3 left-3 z-10 max-w-[calc(100%-80px)] ${mapViewMode === 'pilot' ? 'hidden sm:inline-flex' : 'inline-flex'} items-center gap-2 px-3 py-1.5 rounded-full bg-white/95 border border-emerald-950/15 shadow-sm text-xs font-semibold text-slate-800 pointer-events-none`}>
          <span className="w-2 h-2 rounded-full bg-brand-600 shrink-0" />
          <span>
            {mapViewMode === 'bangladesh'
              ? tt('Whole country: choose a pin to open a place', 'সারা দেশ: কোনো এলাকা খুলতে পিন বাছুন')
              : `${tt('Showing', 'দেখানো হচ্ছে')}: ${activeRegion?.label || ''}`}
          </span>
        </div>

        {/* Date & Area Comparison Banner (Pilot View) */}
        <div className="absolute top-3 sm:top-14 left-3 z-10 flex flex-col items-start gap-1.5 max-w-[calc(100%-110px)] pointer-events-none">
        {mapViewMode === 'pilot' && selectedAnalysis && (
          <div className="hidden sm:inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 rounded-lg bg-white/95 border border-emerald-950/15 shadow-sm text-xs font-semibold pointer-events-none">
            <span className="text-slate-900">
              {dhakaIsoDate(selectedAnalysis.before?.datetime)} → {dhakaIsoDate(selectedAnalysis.after?.datetime)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-red-800">
              {canalMode ? tt('Water no longer seen', 'পানি আর দেখা যায়নি') : tt('New sandbar', 'নতুন চর')}: {formatHectares(lossHa)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-cyan-800">
              {canalMode ? tt('New water', 'নতুন পানি') : tt('Land became water', 'মাটি থেকে পানি')}: {formatHectares(gainHa)}
            </span>
            {seenPercent !== null && seenPercent < 90 && (
              <>
                <span className="text-slate-300">·</span>
                <span className="text-amber-800">
                  {tt(`Only ${seenPercent}% of the box could be compared`, `বক্সের মাত্র ${toBnDigits(seenPercent)}% তুলনা করা গেছে`)}
                </span>
              </>
            )}
          </div>
        )}
        {/* Weaker pond warnings are wrong more often than right, so they wait behind this button */}
        {mapViewMode === 'pilot' && canalMode && ponds.weaker > 0 && (
          <div className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-3 pr-1.5 py-1 rounded-lg bg-white/95 border border-emerald-950/15 shadow-sm text-xs font-semibold text-slate-900">
            <span>
              {strongOpen > 0
                ? tt(`Strong pond warnings: ${strongOpen}`, `পুকুরের জোরালো সতর্কতা: ${toBnDigits(strongOpen)}টি`)
                : tt('No strong pond warnings here', 'এখানে পুকুরের জোরালো সতর্কতা নেই')}
            </span>
            <button
              type="button"
              aria-pressed={showWeakPonds}
              onClick={() => setShowWeakPonds((v) => !v)}
              className="pointer-events-auto min-h-8 py-1 px-2.5 text-left rounded-md border border-purple-700/40 bg-purple-50 text-purple-900 hover:bg-purple-100"
            >
              {showWeakPonds
                ? tt(`Hide ${weakOpen} weaker${backNote}`, `দুর্বল ${toBnDigits(weakOpen)}টি লুকান${backNote}`)
                : tt(`Show ${weakOpen} weaker${backNote}`, `দুর্বল ${toBnDigits(weakOpen)}টি দেখান${backNote}`)}
            </button>
          </div>
        )}
        </div>

        {/* Active drawing banner */}
        {drawMode !== 'none' && (
          <div
            className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full text-white text-xs font-bold shadow-md ${
              drawMode === 'scan-anywhere' ? 'bg-emerald-600' : 'bg-amber-500'
            }`}
          >
            {drawMode === 'scan-anywhere'
              ? tt('Now click any river or canal on the map to check it', 'এখন মানচিত্রে যেকোনো নদী বা খালে ক্লিক করুন')
              : tt('Click on the map to place points', 'বিন্দু বসাতে মানচিত্রে ক্লিক করুন')}
          </div>
        )}
        {/* Keyboard / no-mouse alternative: centre crosshair + button (Enter on the map does the same) */}
        {drawMode !== 'none' && (
          <>
            <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
              <div className="w-7 h-7 rounded-full border-2 border-white shadow-[0_0_0_2px_rgba(15,23,42,0.85)] grid place-items-center">
                <div className="w-1.5 h-1.5 rounded-full bg-slate-900" />
              </div>
            </div>
            <div className="absolute bottom-28 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => mapRef.current?.pickCenter()}
                className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-bold shadow-lg hover:bg-slate-800"
              >
                {drawMode === 'scan-anywhere'
                  ? tt('Check the place under the circle', 'বৃত্তের নিচের জায়গা দেখুন')
                  : tt('Add a point under the circle', 'বৃত্তের নিচে বিন্দু বসান')}
              </button>
              <span className="px-2 py-0.5 rounded bg-white/95 text-2xs text-slate-800 shadow">
                {tt('Keyboard: move with arrow keys, then press Enter', 'কিবোর্ড: তীর চিহ্নে সরান, তারপর Enter চাপুন')}
              </span>
            </div>
          </>
        )}

        {/* Zoom Controls */}
        <div className="absolute top-3 right-3 z-10 flex flex-col bg-white/95 border border-emerald-950/15 rounded-lg shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            className="w-10 h-10 grid place-items-center text-slate-700 hover:bg-brand-50 hover:text-brand-700 border-b border-slate-100"
            aria-label={tt('Zoom in', 'বড় করুন')}
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            className="w-10 h-10 grid place-items-center text-slate-700 hover:bg-brand-50 hover:text-brand-700 border-b border-slate-100"
            aria-label={tt('Zoom out', 'ছোট করুন')}
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => (mapViewMode === 'bangladesh' ? mapRef.current?.fitBangladesh(true) : mapRef.current?.focusPilot())}
            className="w-10 h-10 grid place-items-center text-slate-700 hover:bg-brand-50 hover:text-brand-700"
            aria-label={tt('Recenter map', 'মানচিত্র মাঝে আনুন')}
          >
            <Crosshair className="w-4 h-4" />
          </button>
        </div>

        {/* Layers Popover */}
        {layersOpen && (
          <div id="map-layers-panel" className="absolute top-14 right-3 z-30 w-80 max-w-[calc(100%-24px)] max-h-[80%] overflow-y-auto p-4 rounded-xl bg-white border border-surface-line shadow-xl">
            <div className="text-sm font-bold text-ink mb-2">{tt('Show on the map', 'মানচিত্রে দেখান')}</div>
            <div className="space-y-0.5">
              {ALL_LAYER_LABELS.filter((l) => !simple || SIMPLE_LAYERS.includes(l.key)).map((item) => (
                <label key={item.key} className="flex items-center gap-2.5 min-h-[36px] px-1 rounded-lg text-sm text-ink-soft cursor-pointer hover:bg-surface-sunk">
                  <input
                    type="checkbox"
                    checked={Boolean(visibleLayers[item.key])}
                    onChange={() => onToggleLayer(item.key)}
                    className="w-4 h-4 shrink-0 accent-brand-600"
                  />
                  <span>{bnMode ? item.bn : item.label}</span>
                </label>
              ))}
            </div>
            {visibleLayers['real-erosion'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">{tt('Bank erosion rate, 2000–2019 (average per ~10 km)', 'তীর ভাঙনের হার, ২০০০–২০১৯ (প্রতি ~১০ কিমি গড়)')}</div>
                {[['#2c7bb6', tt('< 5 m/yr', '< ৫ মি/বছর')], ['#fdae61', tt('5–15 m/yr', '৫–১৫ মি/বছর')], ['#f46d43', tt('15–30 m/yr', '১৫–৩০ মি/বছর')], ['#a50026', tt('> 30 m/yr', '> ৩০ মি/বছর')]].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-5 h-1.5 rounded" style={{ background: c }} />
                    <span>{t}</span>
                  </div>
                ))}
                <div>
                  {realErosion ? tt(`${realErosion.features.length} reaches across Bangladesh. `, `সারা দেশে ${realErosion.features.length}টি নদী-অংশ। `) : tt('Layer not available. ', 'স্তরটি পাওয়া যায়নি। ')}
                  {tt('Landsat screening layer, not a forecast. Source: REAL, Langhorst & Pavelsky 2022 (CC BY 4.0).',
                    'ল্যান্ডস্যাট থেকে প্রাথমিক বাছাই, পূর্বাভাস নয়। উৎস: REAL, Langhorst & Pavelsky 2022 (CC BY 4.0)।')}
                </div>
              </div>
            )}
            {visibleLayers['erosion-probability'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">{tt('Chance this land is river after next monsoon', 'আগামী বর্ষার পর এই জমি নদী হয়ে যাওয়ার সম্ভাবনা')}</div>
                {[['#fed976', tt('20–40%', '২০–৪০%')], ['#fd8d3c', tt('40–60%', '৪০–৬০%')], ['#bd0026', tt('over 60%', '৬০%-এর বেশি')]].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-4 h-3 rounded-sm" style={{ background: c, opacity: 0.8 }} />
                    <span>{t}</span>
                  </div>
                ))}
                <div>
                  {erosionProb
                    ? tt(`${erosionProb.features.length} areas across ${Object.keys((erosionProb as any).metadata?.sites || {}).length || 'several'} river reaches (chars included). `,
                      `${Object.keys((erosionProb as any).metadata?.sites || {}).length || 'কয়েকটি'} নদী-অংশে ${erosionProb.features.length}টি এলাকা (চরসহ)। `)
                    : tt('Layer not available. ', 'স্তরটি পাওয়া যায়নি। ')}
                  {tt('2D U-Net on four years of satellite water masks. On reaches it never saw it ranked next-year erosion at AUC 0.91–0.92 (simple baselines 0.80–0.85). Shows where erosion is likely, not the exact bank line; misses sudden new channels.',
                    'চার বছরের স্যাটেলাইট পানির মানচিত্রে ২ডি ইউ-নেট। যে নদী-অংশ আগে দেখেনি সেখানে আগামী বছরের ভাঙন বাছাইয়ে এইউসি ০.৯১–০.৯২ (সরল পদ্ধতি ০.৮০–০.৮৫)। কোথায় ভাঙন হতে পারে তা দেখায়, নির্দিষ্ট পাড়ের রেখা নয়; হঠাৎ নতুন ধারা তৈরি হলে তা ধরতে পারে না।')}
                </div>
              </div>
            )}
            {visibleLayers['bank-risk'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">{tt('Inspection priority by erosion likelihood', 'ভাঙনের সম্ভাবনা অনুযায়ী পরিদর্শনের অগ্রাধিকার')}</div>
                {[['#16a34a', tt('Low', 'কম')], ['#facc15', tt('Moderate', 'মাঝারি')], ['#f97316', tt('High', 'উচ্চ')], ['#dc2626', tt('Very high', 'খুব উচ্চ')]].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-5 h-1.5 rounded-sm" style={{ background: c }} />
                    <span>{t}</span>
                  </div>
                ))}
                {simple && <div>{tt('Solid lines are river banks, dashed lines are edges of sandbars. Visit the red and orange ones first.', 'পূর্ণ রেখা নদীর পাড়, ভাঙা রেখা চরের কিনারা। লাল ও কমলাগুলো আগে দেখুন।')}</div>}
                {!simple && <div>
                  {bankRisk
                    ? tt(`${bankRisk.features.length} bank segments (250 m) across ${Object.keys((bankRisk as any).metadata?.sites || {}).length} reaches. `,
                      `${Object.keys((bankRisk as any).metadata?.sites || {}).length}টি নদী-অংশে ${bankRisk.features.length}টি পাড়-অংশ (২৫০ মিটার)। `)
                    : tt('Layer not available. ', 'স্তরটি পাওয়া যায়নি। ')}
                  {tt("Combines the 2D U-Net, recent retreats and how much each bank usually moves. On held-out reaches: AUC 0.82, calibrated from 2% to 55% (base rate 21%). Banks that have stopped moving (protected or stable) are no longer flagged for erosion they had years ago. Solid lines are outer banks (braided ones included), dashed lines are char edges; the Teesta's score is weaker (AUC 0.70). Inspect high-priority segments first. Colors do not predict distance.",
                    '২ডি ইউ-নেট, সাম্প্রতিক ভাঙন এবং প্রতিটি পাড় সাধারণত কতটা সরে, তা মিলিয়ে তৈরি। যাচাই নদী-অংশে: এইউসি ০.৮২, সম্ভাবনা ২% থেকে ৫৫% (গড় হার ২১%)। যেসব পাড় সরা বন্ধ করেছে (সুরক্ষিত বা স্থির), সেগুলো বহু বছর আগের ভাঙনের জন্য আর চিহ্নিত হয় না। পূর্ণ রেখা বাইরের পাড় (বিনুনি নদীসহ), ভাঙা রেখা চরের কিনারা; তিস্তার স্কোর দুর্বল (এইউসি ০.৭০)। উচ্চ অগ্রাধিকারের অংশ আগে পরিদর্শন করুন। রং দিয়ে দূরত্ব বোঝায় না।')}
                </div>}
                {visitFirst.length > 0 && (
                  <div className="pt-1.5 border-t border-slate-200 space-y-1">
                    <div className="font-bold text-slate-700">{tt('Where to go first', 'আগে কোথায় যাবেন')}</div>
                    <div>{tt('High-risk banks with the most people near them: erosion chance times people. Tap one to see it.', 'উচ্চ ঝুঁকির যেসব পাড়ের কাছে বেশি মানুষ থাকে: ভাঙনের সম্ভাবনা গুণ মানুষ। দেখতে চাপুন।')}</div>
                    <ol className="space-y-1">
                      {visitFirst.map((f) => {
                        const p: any = f.properties;
                        const [a, b] = (f.geometry as GeoJSON.LineString).coordinates;
                        return (
                          <li key={p.visit_rank}>
                            <button
                              type="button"
                              onClick={() => {
                                setLayersOpen(false);  // it would cover the place
                                mapRef.current?.flyToPoint((a[1] + b[1]) / 2, (a[0] + b[0]) / 2, 15);
                              }}
                              className="w-full text-left px-2 py-1.5 rounded-md bg-white border border-slate-200 hover:border-brand-600"
                            >
                              <span className="font-semibold text-slate-800">
                                {bnMode ? `${toBnDigits(p.visit_rank)}. ${p.reach_bn || p.reach}` : `${p.visit_rank}. ${p.reach}`}
                                {p.kind === 'char' ? tt(' (sandbar edge)', ' (চরের কিনারা)') : ''}
                              </span>
                              <br />
                              {simple ? inTen(p.p_retreat_gt50m_pct, lang) : tt(`${Math.round(p.p_retreat_gt50m_pct)}% chance`, `সম্ভাবনা ${toBnDigits(Math.round(p.p_retreat_gt50m_pct))}%`)} · {peopleRange(p.people_low, p.people_high, lang)}
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
                <div>
                  {tt('Buildings: Google Open Buildings, Microsoft and OpenStreetMap contributors, combined by VIDA (ODbL). People: WorldPop 2026 (CC BY 4.0). Estimates; check on site.',
                    'ভবন: Google Open Buildings, Microsoft ও OpenStreetMap অবদানকারীরা, একত্র করেছে VIDA (ODbL)। মানুষ: WorldPop ২০২৬ (CC BY 4.0)। আনুমানিক হিসাব; মাঠে যাচাই করুন।')}
                </div>
              </div>
            )}
            {visibleLayers['canal-fill-risk'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">{tt('Risk that canal water shrinks in 12 months', '১২ মাসে খালের পানি কমার ঝুঁকি')}</div>
                <div className="text-slate-600">{tt('Experimental. Where satellites may see less water next year. It also picks up seasonal fields, sandbars and silt, and in hand checks it did not pick out real filling better than a guess.', 'পরীক্ষামূলক। আগামী বছর কোথায় পানি কম দেখা যেতে পারে। মৌসুমি জমি, চর ও পলিও এতে ধরা পড়ে, এবং হাতে যাচাইয়ে এটি আসল ভরাট আলাদা করতে অনুমানের চেয়ে ভালো করেনি।')}</div>
                {[['#f59e0b', tt('18–30% (moderate)', '১৮–৩০% (মাঝারি)')], ['#ea580c', tt('30–45% (high)', '৩০–৪৫% (উচ্চ)')], ['#dc2626', tt('45% or more (very high)', '৪৫% বা বেশি (খুব উচ্চ)')]].map(([c, t]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-4 h-3 rounded-sm" style={{ background: c, opacity: 0.8 }} />
                    <span>{t}</span>
                  </div>
                ))}
                <div>
                  {canalFillRisk?.features?.length
                    ? tt(`${canalFillRisk.features.length} stretch(es) along mapped canals.`, `মানচিত্রে থাকা খাল বরাবর ${canalFillRisk.features.length}টি অংশ।`)
                    : tt('Shown for canal places that have satellite checks.', 'যেসব খাল এলাকার স্যাটেলাইট পর্যবেক্ষণ আছে সেখানে দেখানো হয়।')}
                </div>
              </div>
            )}
            {visibleLayers['pond-loss'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-slate-700">{tt('Ponds and wetlands that lost water last year', 'গত বছর পানি হারানো পুকুর ও জলাভূমি')}</div>
                {([['#6d28d9', 'strong', tt('Strong sign: check first', 'জোরালো চিহ্ন: আগে যাচাই করুন')], ['#a855f7', 'possible', showWeakPonds ? tt('Weaker: possible', 'দুর্বল: সম্ভাব্য') : tt('Weaker: possible (hidden, use the button on the map)', 'দুর্বল: সম্ভাব্য (লুকানো, মানচিত্রের বোতামে দেখুন)')]] as const).map(([c, tier, name]) => {
                  const n = pondLoss?.meta?.tiers?.spots?.[tier];
                  const ev = pondLoss?.meta?.tiers?.[tier];
                  const right = ev?.checked ? Math.round((10 * ev.right) / ev.checked) : null;
                  const t = `${name}${n === undefined ? '' : ` · ${tt(`${n} here`, `এখানে ${toBnDigits(n)}টি`)}`}${right === null ? '' : ` · ${tt(`about ${right} in 10 right`, `১০টির মধ্যে প্রায় ${toBnDigits(right)}টি সঠিক`)}`}`;
                  return (
                  <div key={t} className="flex items-center gap-2">
                    <span className="inline-block w-4 h-3 rounded-sm" style={{ background: c, opacity: 0.8 }} />
                    <span>{t}</span>
                  </div>
                  );
                })}
                {pondsWithWaterBack > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-4 h-3 rounded-sm border border-dashed border-purple-500 opacity-60" />
                    <span>{tt(`Faded: water seen again after the monsoon · ${pondsWithWaterBack} of these`, `হালকা রঙ: বর্ষার পর আবার পানি দেখা গেছে · এর মধ্যে ${toBnDigits(pondsWithWaterBack)}টি`)}</span>
                  </div>
                )}
                <div className="text-slate-600">
                  {tt(
                    'Ponds and wetlands (0.3–100 ha) that held water most of the year before the first date below, but rarely after the second date. Big rivers are left out. These are places to check, not proof. "Right" means filled or choked by plants. Each spot is looked at again after the monsoon; click it to see if water came back.',
                    'যেসব পুকুর ও জলাভূমিতে (০.৩–১০০ হেক্টর) নিচের প্রথম তারিখের আগে প্রায় সারা বছর পানি ছিল, কিন্তু দ্বিতীয় তারিখের পরে খুব কম ছিল। বড় নদী বাদ দেওয়া হয়েছে। এগুলো যাচাইয়ের জায়গা, প্রমাণ নয়। "সঠিক" মানে ভরাট বা গাছপালায় আটকানো। বর্ষার পর প্রতিটি জায়গা আবার দেখা হয়; পানি ফিরেছে কি না জানতে ক্লিক করুন।'
                  )}
                </div>
                <div>
                  {pondLoss?.features?.length
                    ? `${pondLoss.meta?.spots_found > pondLoss.features.length
                        ? tt(`The ${pondLoss.features.length} highest-scoring of ${pondLoss.meta.spots_found} flagged spots are kept`, `${toBnDigits(pondLoss.meta.spots_found)}টির মধ্যে সবচেয়ে বেশি স্কোরের ${toBnDigits(pondLoss.features.length)}টি রাখা হয়েছে`)
                        : tt(`${pondLoss.features.length} flagged spot(s)`, `${toBnDigits(pondLoss.features.length)}টি চিহ্নিত জায়গা`)} (${tt(`${pondLoss.meta?.before_scene ?? ''} → ${pondLoss.meta?.after_scene ?? ''}`, toBnDigits(`${pondLoss.meta?.before_scene ?? ''} → ${pondLoss.meta?.after_scene ?? ''}`))}).`
                    : pondLoss?.meta?.status === 'not_built'
                      ? tt('Not yet made for this place.', 'এই এলাকার জন্য এখনো তৈরি হয়নি।')
                      : tt('No flagged ponds or wetlands here.', 'এখানে কোনো চিহ্নিত পুকুর বা জলাভূমি নেই।')}
                </div>
              </div>
            )}
            {visibleLayers['cegis-hotspots'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="flex items-center gap-2 font-bold text-slate-700">
                  <span className="inline-block w-4 h-3 rounded-sm border-2 border-dashed" style={{ borderColor: '#7b2cbf', background: 'rgba(123,44,191,0.12)' }} />
                  {tt('CEGIS predicted erosion hotspots', 'সিইজিআইএস-এর পূর্বাভাসিত ভাঙন-প্রবণ এলাকা')}
                </div>
                <div>
                  {cegisHotspots ? tt(`${cegisHotspots.features.length} areas on the Jamuna. `, `যমুনায় ${cegisHotspots.features.length}টি এলাকা। `) : tt('Layer not available. ', 'স্তরটি পাওয়া যায়নি। ')}
                  {tt('Areas CEGIS predicted for severe erosion (2018/2019 prediction for BWDB), via Freihardt & Frey 2023 (CC BY 4.0). A reference, not a HydroLens forecast.',
                    'যেসব এলাকায় সিইজিআইএস তীব্র ভাঙনের পূর্বাভাস দিয়েছিল (পাউবোর জন্য ২০১৮/২০১৯), Freihardt & Frey 2023 (CC BY 4.0) থেকে। তথ্যের জন্য, হাইড্রোলেন্সের পূর্বাভাস নয়।')}
                </div>
              </div>
            )}
            {visibleLayers['cegis-2026'] && (
              <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <div className="flex items-center gap-2 font-bold text-slate-700">
                  <span className="inline-block w-4 h-3 rounded-sm border-2" style={{ borderColor: '#b45309', background: 'rgba(245,158,11,0.18)' }} />
                  {tt('CEGIS 2026 erosion forecast', 'সিইজিআইএস ২০২৬ ভাঙন পূর্বাভাস')}
                </div>
                <div>
                  {tt(
                    'Official forecast by CEGIS (as reported by bdnews24, Oct 2026): 11 areas, about 988 ha. Only the upazila was published, so each shape is the main river inside that upazila, not the exact bank.',
                    'সিইজিআইএস-এর সরকারি পূর্বাভাস (বিডিনিউজ২৪, অক্টোবর ২০২৬): ১১টি এলাকা, প্রায় ৯৮৮ হেক্টর। শুধু উপজেলার নাম প্রকাশিত হয়েছে, তাই প্রতিটি আকার ওই উপজেলার ভেতরের মূল নদী, নির্দিষ্ট পাড় নয়।'
                  )}
                </div>
                {cegis2026?.metadata?.hydrolens_comparison && (
                  <div className="text-slate-700">
                    {tt(
                      `Where HydroLens also covers the river, ${cegis2026.metadata.hydrolens_comparison.of_which_inside_a_cegis_2026_area} of its high-risk bank strips fall inside these areas. Kurigram Sadar and Sadarpur are not yet covered by HydroLens.`,
                      `যেখানে হাইড্রোলেন্সও নদীটি দেখে, সেখানে এর ${cegis2026.metadata.hydrolens_comparison.of_which_inside_a_cegis_2026_area}টি উচ্চ-ঝুঁকির পাড়-অংশ এই এলাকাগুলোর ভেতরে পড়ে। কুড়িগ্রাম সদর ও সদরপুর এখনো হাইড্রোলেন্সে নেই।`
                    )}
                  </div>
                )}
              </div>
            )}
            {visibleLayers['osm-wetlands'] && (
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                {osmWetlands
                  ? osmWetlands.features.length > 0
                    ? tt(`${osmWetlands.features.length} wetlands drawn by map volunteers here; for reference only, not an official boundary.`,
                      `এই এলাকার জন্য স্বেচ্ছাসেবকদের আঁকা ${osmWetlands.features.length}টি জলাভূমি দেখানো হচ্ছে; শুধু তথ্যের জন্য, সরকারি সীমানা নয়।`)
                    : tt('No wetlands are drawn on the map here. There may still be some.',
                      'এই এলাকায় মানচিত্রে কোনো জলাভূমি আঁকা নেই। এর মানে এই নয় যে এখানে জলাভূমি নেই।')
                  : tt('The wetland map could not be loaded for this place.', 'এই এলাকার ওএসএম জলাভূমির তথ্য পাওয়া যায়নি।')}
              </p>
            )}
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
              {tt('Map lines and borders are for reference only, not legal land boundaries.', 'মানচিত্রের রেখা ও সীমানা শুধু ধারণার জন্য, আইনি জমির সীমানা নয়।')}
            </p>
          </div>
        )}

        {/* Dynamic Live Legend; on phones it would cover the map, so it stands below */}
        <div className="absolute left-3 bottom-14 z-10 hidden sm:flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-lg bg-white/95 border border-emerald-950/15 shadow-sm text-xs font-semibold text-slate-700 pointer-events-none">
          {legend}
        </div>
      </div>
      <div className="sm:hidden flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 border-t border-emerald-950/10 text-xs font-semibold text-slate-700">{legend}</div>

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
                {playing ? tt('Pause', 'থামান') : tt('Play', 'চালান')}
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
                aria-label="Choose which satellite check to show"
                aria-valuetext={`Check ${currentIdx + 1} of ${orderedAnalyses.length}`}
                onChange={(e) => {
                  const target = orderedAnalyses[Number(e.target.value)];
                  if (target) onSelectAnalysisId(target.id);
                }}
                className="w-full accent-brand-600 h-6 cursor-pointer"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_CHIPS.filter((c) => !simple || SIMPLE_LAYERS.includes(c.key)).map((chip) => {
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
                {bnMode ? chip.bn : chip.label}
              </button>
            );
          })}

          {!simple && <button
            type="button"
            disabled={!selectedAnalysis || mlRunning}
            onClick={onRunMlClassifier}
            className="ml-auto px-3 py-1 rounded-full text-xs font-semibold bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {mlRunning ? t.runningMl : t.runMl}
          </button>}
        </div>

        {!simple && mlStatusNote && (
          <div className="text-xs px-3 py-1.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-900">
            {mlStatusNote}
          </div>
        )}
      </div>
    </div>
  );
}
