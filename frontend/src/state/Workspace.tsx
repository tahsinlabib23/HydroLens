import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type AssistantAction } from '../api/client';
import { setUiLang } from '../i18n/localise';
import type { LayerKey, MapViewMode, ModuleId, SearchRegionResult } from '../types/canalwatch';
import { downloadBlob } from '../utils/format';
import type { UiLang } from '../utils/i18n';
import { applyTextSize, savedSimple, savedTextSize, saveSimple, SIMPLE_LAYERS } from '../utils/viewMode';
import { ABOUT_A_PLACE, type Route, type StageId } from './route.ts';
import { useAiCheck } from './useAiCheck';
import { useDataStatus } from './useDataStatus';
import { useMapDrawing, type LngLat, type MapDrawMode } from './useMapDrawing';
import { useMapLayers } from './useMapLayers';
import { useOutbox } from './useOutbox';
import { firstPlaceOf, FLAGSHIP, usePlaces } from './usePlaces';
import { useRemote } from './useRemote';
import { useRoute } from './useRoute';
import { useSavedChecks } from './useSavedChecks';
import { useScanAnywhere, type FinishedScan } from './useScanAnywhere';
import { useSpotHistory } from './useSpotHistory';
import { isWindowEntry, useWindowEntry } from './windowEntry.ts';

/** Windows that open over the current screen; one at a time. */
export type DialogId = 'more' | 'report' | 'evidence' | 'brief' | 'guide' | 'privacy' | 'open-data';

/** Asks the map to go somewhere. A new object each time, so the same spot can be asked for twice. */
export interface MapTarget {
  lat: number;
  lng: number;
  zoom: number;
  /** number of a marked spot in the open check: the map opens its facts, as if it had been pressed */
  spot?: number;
  /** shape to outline on the map, for places that no layer shows there */
  outline?: GeoJSON.Geometry | null;
}

const stored = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage switched off in the browser
  }
};
const store = (key: string, value: string | null) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // the choice then lasts until the page is closed
  }
};

/** #/map shows the whole country, #/map/sariakandi one place. */
const viewOf = ({ stage, place }: Route): MapViewMode => (stage === 'map' && !place ? 'bangladesh' : 'pilot');

function useWorkspaceState() {
  // ---- language
  const [lang, setLangState] = useState<UiLang>(() => (stored('hydrolens_lang') === 'bn' ? 'bn' : 'en'));
  setUiLang(lang); // before anything below is drawn
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = useCallback((next: UiLang) => {
    store('hydrolens_lang', next);
    setLangState(next);
  }, []);
  const toggleLang = useCallback(() => setLang(lang === 'en' ? 'bn' : 'en'), [lang, setLang]);

  // ---- how much is shown, and how large
  const [simple, setSimpleState] = useState(savedSimple);
  const setSimple = useCallback((next: boolean) => {
    saveSimple(next);
    setSimpleState(next);
  }, []);
  const [textSize, setTextSizeState] = useState(savedTextSize);
  const setTextSize = useCallback((next: number) => {
    applyTextSize(next);
    setTextSizeState(next);
  }, []);

  // ---- screen and place (both live in the address)
  /** the card of a pressed spot belongs to the view it was pressed in; Scan Anywhere itself stands further down */
  const clearScanRef = useRef(() => {});
  const { route, go } = useRoute((next) => {
    if (dialog && !isWindowEntry()) setDialog(null); // Back closes the window first
    if (next.place !== route.place) clearScanRef.current(); // closing a window comes by here too, at the same address
    if (next.place && next.place !== placeId) clearDrawings(); // a line or zone belongs to the place it was drawn at
    else if (next.stage !== 'map' && drawMode !== 'none' && drawMode !== 'scan-anywhere') stopDrawing(); // Back instead of Cancel
    if (next.place) setPlaceId(next.place);
    if (next.stage === 'map') setMapViewMode(viewOf(next));
  });
  const { stage } = route;
  const areaId = route.area ?? null;
  /** The area screen, with the area it answers for; null opens it with the search. */
  const openArea = useCallback((id: string | null, replace = false) => go({ stage: 'area', place: null, area: id }, replace), [go]);
  const [placeId, setPlaceId] = useState(route.place || FLAGSHIP.charlife);
  const places = usePlaces(lang, placeId);
  const { regions, addPlace, wantedPlace } = places;
  const [mapViewMode, setMapViewMode] = useState<MapViewMode>(() => viewOf(route));
  const activeRegion = useMemo(() => {
    const byId = (id: string) => regions.find((r) => r.id === id);
    // another place may stand in only once the server has said that it does not know this one
    const standIn = wantedPlace === 'missing' ? byId(FLAGSHIP.charlife) || regions.at(0) : null;
    return byId(placeId) || standIn || null;
  }, [regions, placeId, wantedPlace]);
  // data is asked for once the list of places confirms the place exists
  const activeRegionId = activeRegion?.id ?? null;
  const activeModule: ModuleId = activeRegion?.module || 'charlife';
  // the address names what is on the screen, also when it asked for a place that does not exist
  useEffect(() => {
    if (stage === 'map') go({ stage, place: mapViewMode === 'bangladesh' ? null : activeRegionId || placeId }, true);
    else if (ABOUT_A_PLACE.has(stage) && activeRegionId) go({ stage, place: activeRegionId }, true);
  }, [stage, mapViewMode, activeRegionId, placeId, go]);

  const goTo = useCallback((next: StageId) => go({ stage: next, place: activeRegionId || placeId }), [go, activeRegionId, placeId]);

  // ---- what the place's data is
  const checks = useSavedChecks(activeRegionId);
  const layers = useMapLayers(activeRegionId, activeModule);
  const { showLayer } = layers;
  // in simple view the layers that are not offered are not drawn either; what was switched on comes back with expert view
  const drawnLayers = useMemo(
    () => (simple ? (Object.fromEntries(Object.entries(layers.visibleLayers).map(([key, on]) => [key, on && SIMPLE_LAYERS.includes(key as LayerKey)])) as typeof layers.visibleLayers) : layers.visibleLayers),
    [simple, layers.visibleLayers],
  );
  const ai = useAiCheck(checks.selectedAnalysisId, () => showLayer('ml-prob', true));
  const spot = useSpotHistory(checks.selectedAnalysisId);
  const status = useDataStatus();
  // the places could not be read while the server was away: read them as soon as it answers again
  const { apiOnline, freshness } = status;
  const { placesState, reloadPlaces } = places;
  useEffect(() => {
    if (apiOnline && (placesState === 'error' || placesState === 'missing')) reloadPlaces();
  }, [apiOnline, freshness]); // `freshness` is new after every successful check of the minute
  const outbox = useOutbox(apiOnline, layers.reloadObservations);
  // how many checks each place has, for the globe
  const recentChecks = useRemote(stage === 'globe' ? 'recent-checks' : null, () => api.getRecentAnalyses());

  // ---- map
  // a searched place without saved checks: shown on the country map, kept apart from the open place's results
  const [viewedPlace, setViewedPlace] = useState<SearchRegionResult | null>(null);
  const [mapTarget, setMapTarget] = useState<MapTarget | null>(null);
  const drawing = useMapDrawing();
  const { clearDrawings, beginDrawing, endDrawing, addPoint, setTransect, setMicrozone, drawMode, drawingFor } = drawing;

  const viewPlace = useCallback((item: SearchRegionResult | null) => {
    setViewedPlace(item);
    if (item) setMapViewMode('bangladesh');
  }, []);

  // ---- windows
  const [dialog, setDialog] = useState<DialogId | null>(null);
  const openDialog = useCallback((id: DialogId) => setDialog(id), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  useWindowEntry(dialog !== null);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [guideSeen, setGuideSeenState] = useState(() => stored('hydrolens_guide_dismissed') === '1');
  const setGuideSeen = useCallback((seen: boolean) => {
    store('hydrolens_guide_dismissed', seen ? '1' : null);
    setGuideSeenState(seen);
  }, []);

  /** Open a place: its module, its data and its name change together, on every screen. */
  const selectPlace = useCallback(
    (id: string, next?: StageId) => {
      setViewedPlace(null);
      setMapViewMode('pilot');
      if (id !== placeId) clearDrawings();
      clearScanRef.current();
      setPlaceId(id);
      go({ stage: next || (stage === 'hero' || stage === 'globe' ? 'map' : stage), place: id });
    },
    [go, stage, placeId, clearDrawings],
  );
  /** Switch between CharLife and CanalWatch. On the opening screens only the module changes; elsewhere its place opens. */
  const selectModule = useCallback(
    (module: ModuleId) => {
      if (module === activeModule) return;
      const first = firstPlaceOf(regions, module);
      if (!first) return;
      clearDrawings();
      clearScanRef.current();
      setViewedPlace(null);
      setMapViewMode((mode) => (stage === 'map' && mode === 'bangladesh' ? mode : 'pilot'));
      setPlaceId(first.id);
      go({ stage, place: first.id, area: route.area });
    },
    [activeModule, regions, stage, route.area, go, clearDrawings],
  );

  const showOnMap = useCallback(
    (lat: number, lng: number, zoom = 15.2, spot?: number, outline?: GeoJSON.Geometry | null) => {
      setMapViewMode('pilot');
      setMapTarget({ lat, lng, zoom, spot, outline });
      goTo('map');
    },
    [goTo],
  );

  /** A riverbank or pond from the area screen: its place, the layer it belongs to, and the spot itself. */
  const showWarning = useCallback(
    (kind: 'bank' | 'pond', lat: number, lng: number, regionId?: string) => {
      showLayer(kind === 'bank' ? 'bank-risk' : 'pond-loss', true);
      const id = regionId && regions.some((r) => r.id === regionId) ? regionId : null;
      if (id) selectPlace(id, 'map');
      else {
        // a stretch of river without a watched place around it: the country map shows it too
        setViewedPlace(null);
        setMapViewMode(kind === 'bank' ? 'bangladesh' : 'pilot');
        go({ stage: 'map', place: kind === 'bank' ? null : activeRegionId || placeId });
      }
      setMapTarget({ lat, lng, zoom: 14 });
    },
    [regions, selectPlace, showLayer, go, activeRegionId, placeId],
  );

  // ---- Scan Anywhere
  const { openNewCheck } = checks;
  const [finishedScan, setFinishedScan] = useState<FinishedScan | null>(null);
  const openScan = useCallback(
    (done: FinishedScan) => {
      setFinishedScan(null);
      openNewCheck(done.regionId, done.analysisId);
      selectPlace(done.regionId, 'map');
    },
    [openNewCheck, selectPlace],
  );
  const doing = useRef({ stage, drawMode, dialog });
  doing.current = { stage, drawMode, dialog };
  const scan = useScanAnywhere((done) => {
    const { stage: at, drawMode: mode, dialog: window } = doing.current;
    const drawsSomethingElse = done.elsewhere || (mode !== 'none' && mode !== 'scan-anywhere');
    if (done.region) addPlace(done.region);
    if (!drawsSomethingElse) endDrawing();
    if (at === 'map' && !drawsSomethingElse && !window) openScan(done);
    else setFinishedScan(done); // the user is busy with something else: offer it, do not jump
  });
  const { inspectSpot, scanRadiusKm, clearScan } = scan;
  clearScanRef.current = clearScan;

  // ---- drawing on the map for other screens
  const startDrawing = useCallback(
    (mode: MapDrawMode) => {
      beginDrawing(mode, mode === 'scan-anywhere' ? null : mode === 'report-point' ? stage : stage === 'map' ? null : stage);
      if (mode !== 'scan-anywhere') {
        setMapViewMode('pilot');
        clearScan();
      }
      if (mode === 'report-point') setDialog(null);
      // a spot can be picked in the view of the whole country: the address then stays as it is
      if (mode !== 'scan-anywhere' || stage !== 'map') goTo('map');
    },
    [beginDrawing, goTo, stage, clearScan],
  );
  /** Leave the map again for the screen (or the report window) that asked for the drawing. */
  const finishDrawing = useCallback(() => {
    const backTo = drawingFor;
    const forReport = drawMode === 'report-point';
    endDrawing();
    if (backTo && backTo !== 'map') goTo(backTo);
    if (forReport) setDialog('report');
  }, [drawingFor, drawMode, endDrawing, goTo]);
  /** Gives up the unfinished line or zone. */
  const stopDrawing = useCallback(() => {
    clearScan();
    if (drawMode === 'bank-transect') setTransect([]);
    if (drawMode === 'microzone') setMicrozone([]);
    if (drawMode === 'report-point') setDialog('report');
    endDrawing();
  }, [drawMode, clearScan, setTransect, setMicrozone, endDrawing]);
  /** The same, and back to where the user came from. */
  const cancelDrawing = useCallback(() => {
    stopDrawing();
    finishDrawing();
  }, [stopDrawing, finishDrawing]);
  const onMapClick = useCallback(
    (point: LngLat) => {
      if (drawMode === 'scan-anywhere') void inspectSpot(point[1], point[0], scanRadiusKm);
      else if (drawMode !== 'none' && addPoint(point)) finishDrawing();
    },
    [drawMode, inspectSpot, scanRadiusKm, addPoint, finishDrawing],
  );

  // ---- shared actions
  const { analysisGeoJson, selectedAnalysisId } = checks;
  const exportGeoJson = useCallback(() => {
    if (!analysisGeoJson || !selectedAnalysisId) return;
    downloadBlob(`hydrolens-${activeRegionId}-${selectedAnalysisId}.geojson`, JSON.stringify(analysisGeoJson, null, 2), 'application/geo+json');
  }, [analysisGeoJson, activeRegionId, selectedAnalysisId]);

  const { loadSpotHistory } = spot;
  const plotSpotHistory = useCallback(
    (analysisId: string, featureIndex: number) => {
      goTo('review');
      void loadSpotHistory(analysisId, featureIndex);
    },
    [goTo, loadSpotHistory],
  );

  const runAssistantAction = useCallback(
    (action: AssistantAction) => {
      const screens: Record<string, StageId> = { overview: 'map', area: 'area', review: 'review', hydrology: 'hydrology', community: 'community', ops: 'ops' };
      const next = screens[action.section || 'overview'] || 'map';
      const place = regions.find((r) => r.id === action.place_id);
      if (place && next === 'area') {
        selectPlace(place.id, 'area');
        openArea(`place:${place.id}`, true);
      } else if (place) selectPlace(place.id, next);
      else goTo(next);
      if (action.lat !== undefined && action.lon !== undefined) {
        // a river stretch without a page of its own: show it on the country map
        setMapViewMode('bangladesh');
        showLayer('bank-risk', true);
        setMapTarget({ lat: action.lat, lng: action.lon, zoom: 10.5 });
      }
    },
    [regions, selectPlace, openArea, goTo, showLayer],
  );

  return {
    placeId,
    lang, setLang, toggleLang,
    stage, goTo, areaId, openArea, showWarning,
    simple, setSimple, textSize, setTextSize,
    ...places,
    activeRegion, activeRegionId, activeModule, selectPlace, selectModule,
    ...checks,
    ...layers, visibleLayers: drawnLayers,
    ...ai,
    ...spot, plotSpotHistory,
    ...status, ...outbox,
    recentChecks: recentChecks.data,
    mapViewMode, setMapViewMode, viewedPlace, viewPlace, mapTarget, showOnMap,
    ...drawing, startDrawing, cancelDrawing, finishDrawing, onMapClick,
    ...scan, finishedScan, openScan, dismissScan: () => setFinishedScan(null),
    dialog, openDialog, closeDialog, tourStep, setTourStep, assistantOpen, setAssistantOpen, guideSeen, setGuideSeen,
    exportGeoJson, runAssistantAction,
  };
}

export type Workspace = ReturnType<typeof useWorkspaceState>;

const WorkspaceContext = createContext<Workspace | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  return <WorkspaceContext.Provider value={useWorkspaceState()}>{children}</WorkspaceContext.Provider>;
}

/** Language, screen, place, its data and the shared actions: everything two or more screens need. */
export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace needs WorkspaceProvider');
  return value;
}
