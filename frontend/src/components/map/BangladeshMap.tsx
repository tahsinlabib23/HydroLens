import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api } from '../../api/client';
import { useReducedMotion } from '../../hooks/useMedia';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import type { LayerKey, SearchRegionResult } from '../../types/canalwatch';
import { dhakaIsoDate, liveFeatureRole, longDate } from '../../utils/format';
import './engine/map.css';
import { createDrawnMap } from './engine/drawnMap';
import { savePicture } from './engine/picture';
import { showsAt } from './engine/sheets';
import { checkLegend, layerCatalog } from './layerCatalog';
import { createLeafletMap } from './leafletMap';
import { chosenMapEngine } from './mapEngine.ts';
import type { MapGround, MapInsets, MapPick, MapStatus } from './mapTypes';

export interface BangladeshMapHandle {
  zoomBy(steps: 1 | -1): void;
  /** the whole country */
  showCountry(): void;
  /** the open place, inside the free area left by the panels */
  showPlace(): void;
  flyTo(lat: number, lng: number, zoom?: number): void;
  /** acts like a press in the middle of the free area (keyboard, crosshair) */
  pickCentre(): void;
  /** the marked spot with this number in the check's list; null while the map does not have it yet */
  pickOf(index: number): MapPick | null;
  search(query: string, limit?: number): SearchRegionResult[];
  /** saves the map as a picture with title, place, dates, legend and credits */
  exportPNG(): Promise<void>;
  resize(): void;
}

interface Props {
  /** false while another screen is in front: nothing moves then */
  active: boolean;
  ground: MapGround;
  /** pixels at each edge that panels cover */
  insets: MapInsets;
  picked: MapPick | null;
  /** also show the ponds with only a weak sign of drying */
  weakPonds: boolean;
  onPick: (pick: MapPick | null) => void;
  onStatus: (status: MapStatus) => void;
  /** the names that the search looks through */
  onNames: (names: 'asking' | 'here' | 'failed') => void;
}

type Shapes = { features?: any[] } | null | undefined;

const RIVER_ZOOM = 12;
const CANAL_ZOOM = 14;

/** Which of the saved check's shapes belong to which layer. */
const OF_CHECK: Array<[LayerKey, (feature: any) => boolean]> = [
  ['water-loss', (f) => liveFeatureRole(f) === 'candidate_parent' && f.properties?.class === 'possible_water_to_land_change'],
  ['new-water', (f) => liveFeatureRole(f) === 'candidate_parent' && f.properties?.class === 'possible_new_water_extent'],
  ['detail', (f) => liveFeatureRole(f) === 'candidate_subclass'],
  ['high-vv', (f) => liveFeatureRole(f) === 'proxy_overlay'],
];

const OFF_IN_COUNTRY = { ...Object.fromEntries(OF_CHECK.map(([layer]) => [layer, false])), 'ml-prob': false } as Partial<Record<LayerKey, boolean>>;

const strongPond = (feature: any) => feature.properties?.tier !== 'possible';

/** Gives the map one layer. The numbers of the shapes stay those of the server's list. */
function useSheet(map: any, layer: LayerKey, shapes: Shapes, belongs?: (feature: any) => boolean) {
  useEffect(() => {
    if (!map) return;
    const features = (shapes?.features || []).map((feature, index) => ({ feature, index }));
    map.setSheet(layer, shapes || null, belongs ? features.filter(({ feature }) => belongs(feature)) : features);
  }, [map, shapes, belongs]);
}

export const BangladeshMap = forwardRef<BangladeshMapHandle, Props>(function BangladeshMap({ active, ground, insets, picked, weakPonds, onPick, onStatus, onNames }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<any>(null);
  const still = useReducedMotion();
  const work = useWorkspace();
  const {
    lang, placeOptions, activeRegion, activeModule, mapViewMode, viewedPlace, mapTarget, visibleLayers, selectPlace,
    drawnGeoJson, currentAnalysis, selectedAnalysisId, mlGeoJson, observations,
    drawings, drawMode, reportPoint, scanTarget, onMapClick,
  } = work;

  // The map is made anew when React mounts twice in development, and taken down completely each time.
  useEffect(() => {
    if (!box.current) return;
    if (!window.CanalWatchMap) {
      onStatus({ engine: 'none', hasSatellite: false, hasStreets: false, ready: false, riverSeen: false });
      return;
    }
    const engine = chosenMapEngine(window.location.search);
    const make = engine === 'leaflet' ? createLeafletMap : createDrawnMap;
    const made = new (make(window.CanalWatchMap as any))(box.current, { center: [23.75, 90.35], zoom: 6.9 });
    setMap(made);
    return () => {
      made.destroy();
      setMap(null);
    };
  }, []);

  // Names and rivers of the country. Without them the map still works; what did not come is asked for again as long as
  // the server answers (`freshness` is new after every check of the minute).
  const { apiOnline, freshness } = work;
  const [names, setNames] = useState<'asking' | 'here' | 'failed'>('asking');
  const has = useRef<{ map: any; labels: boolean; basemap: boolean; asking: boolean }>({ map: null, labels: false, basemap: false, asking: false });
  useEffect(() => {
    if (!map) return;
    if (has.current.map !== map) has.current = { map, labels: false, basemap: false, asking: false };
    const mine = has.current;
    if (mine.asking || (mine.labels && mine.basemap)) return;
    mine.asking = true;
    const read = async (what: 'labels' | 'basemap', ask: () => Promise<any>, use: (data: any) => void) => {
      if (mine[what]) return;
      const data = await ask().catch(() => null);
      if (!data || has.current !== mine || map.gone) return;
      use(data);
      mine[what] = true;
    };
    setNames((now) => (now === 'here' ? now : 'asking'));
    void Promise.all([
      read('labels', api.getPlaceLabels, (data) => map.setPlaceLabels(data)),
      read('basemap', api.getBangladeshBasemap, (data) => map.setBasemap(data)),
    ]).then(() => {
      mine.asking = false;
      if (has.current === mine) setNames(mine.labels && mine.basemap ? 'here' : 'failed');
    });
    map.askForGround?.();
  }, [map, apiOnline, freshness]);
  useEffect(() => onNames(names), [names, onNames]);

  /** outline of the place that was chosen in a list; the next press takes it away */
  const [goal, setGoal] = useState<GeoJSON.Geometry | null>(null);

  // ---- what the map calls back, always the newest version
  const calls = useRef({ onPick, onStatus, onMapClick, selectPlace });
  calls.current = { onPick, onStatus, onMapClick, selectPlace };
  useEffect(() => {
    if (!map) return;
    map.setCalls({
      onPick: (pick: MapPick | null) => {
        setGoal(null);
        calls.current.onPick(pick);
      },
      onPress: (point: [number, number]) => calls.current.onMapClick(point),
      onPlace: (region: { id: string }) => {
        calls.current.onPick(null);
        calls.current.selectPlace(region.id);
      },
      onStatus: (status: MapStatus) => calls.current.onStatus(status),
    });
    if (map.lmap) map._sayStatus(false);
    else calls.current.onStatus({ engine: 'classic', hasSatellite: false, hasStreets: false, ready: true, riverSeen: false });
  }, [map]);

  // ---- how it looks and what is on it
  useEffect(() => map?.setLanguage(lang), [map, lang]);
  useEffect(() => map?.setActive(active, still), [map, active, still]);
  useEffect(() => map?.setGround?.(ground), [map, ground]);
  useEffect(() => map?.setContext(activeModule, currentAnalysis, work.simple), [map, activeModule, currentAnalysis, work.simple]);
  useEffect(() => map?.setPlaces(placeOptions, activeRegion?.id ?? null), [map, placeOptions, activeRegion]);
  useEffect(() => map?.setReports(observations || []), [map, observations]);
  for (const [layer, belongs] of OF_CHECK) useSheet(map, layer, drawnGeoJson, belongs);
  useSheet(map, 'ml-prob', mlGeoJson);
  useSheet(map, 'osm-waterways', work.osmWaterways);
  useSheet(map, 'osm-wetlands', work.osmWetlands);
  useSheet(map, 'real-erosion', work.realErosion);
  useSheet(map, 'erosion-probability', work.erosionProb);
  useSheet(map, 'bank-risk', work.bankRisk);
  useSheet(map, 'cegis-2026', work.cegis2026);
  useSheet(map, 'cegis-hotspots', work.cegisHotspots);
  useSheet(map, 'canal-fill-risk', work.canalFillRisk);
  useSheet(map, 'pond-loss', work.pondLoss, weakPonds ? undefined : strongPond);
  useSheet(map, 'admin-boundaries', work.adminBoundaries);
  useSheet(map, 'microzones', work.microzones);
  // the country map is about no check: its marks would stand there without their dates and legend
  useEffect(() => {
    map?.setShown(mapViewMode === 'bangladesh' ? { ...visibleLayers, ...OFF_IN_COUNTRY } : visibleLayers);
  }, [map, visibleLayers, mapViewMode]);
  useEffect(() => {
    void map?.setObservedWater(selectedAnalysisId ? api.fileUrl.observedWater(selectedAnalysisId) : null);
  }, [map, selectedAnalysisId]);
  useEffect(
    () => map?.setDrawn({ drawings, drawMode, reportPoint, scan: scanTarget, goal }),
    [map, drawings, drawMode, reportPoint, scanTarget, goal, lang],
  );
  useEffect(() => map?.setPicked(picked), [map, picked]);
  useEffect(() => map?.setInsets(insets), [map, insets.top, insets.right, insets.bottom, insets.left]);

  // ---- where it looks. By the place's id: data that arrives, or another language, must not move the map.
  const showPlace = (smooth = true) => {
    if (!map || !activeRegion) return;
    map.highlightedRegionIndex = -1;
    const [lat, lng] = activeRegion.center;
    map.go({ lat, lng, zoom: Number(activeRegion.map_zoom) || (activeRegion.module === 'canalwatch' ? CANAL_ZOOM : RIVER_ZOOM) }, smooth);
  };
  const looked = useRef<any>(null);
  const inView = useRef(false);
  useEffect(() => {
    if (!map) return;
    // nothing to fly from: a new map, or one that has only just come into view
    const smooth = looked.current === map && inView.current;
    if (mapViewMode === 'bangladesh') {
      // a searched place stays in view; otherwise show the whole country
      if (viewedPlace) map.showFound(viewedPlace);
      else map.showCountry(smooth);
      looked.current = map;
    } else if (activeRegion) {
      showPlace(smooth);
      looked.current = map;
    }
  }, [map, mapViewMode, activeRegion?.id, viewedPlace]);
  useEffect(() => {
    inView.current = active; // after the look above, which asks how it was before
  }, [active]);
  useEffect(() => setGoal(null), [activeRegion?.id]);
  useEffect(() => {
    setGoal(mapTarget?.outline ?? null);
    if (map && mapTarget) map.go({ lat: mapTarget.lat, lng: mapTarget.lng, zoom: mapTarget.zoom, picked: mapTarget.spot !== undefined });
  }, [map, mapTarget]);

  const saveAsPicture = async () => {
    if (!map) return;
    const country = mapViewMode === 'bangladesh';
    const place = placeOptions.find((o) => o.region.id === activeRegion?.id)?.label || '';
    const dates = [currentAnalysis?.before?.datetime, currentAnalysis?.after?.datetime ?? currentAnalysis?.after_datetime]
      .map(longDate)
      .filter(Boolean);
    const compared = dates.length === 2 && !country;
    const drawn = (key: LayerKey) => map.shown[key] && (['places', 'aoi', 'flow', 'osm-waterways', 'field-reports'].includes(key) ? key !== 'field-reports' || map.reports.length > 0 : map.sheets.get(key)?.things.length > 0 && showsAt(key, map.zoom));
    const legend = layerCatalog(work)
      .filter((layer) => drawn(layer.key) && !(country && layer.key === 'aoi'))
      // "20 to 40%" alone says nothing on a picture that is passed on
      .flatMap((layer) => (layer.group === 'risk' && layer.legend.length > 1 ? layer.legend.map((row) => ({ ...row, label: `${layer.name}: ${row.label}` })) : layer.legend));
    if (compared && map.observed) legend.push(...checkLegend());
    await savePicture(map, {
      file: `hydrolens-${country ? 'bangladesh' : activeRegion?.id || 'map'}-${dates[1] ? dhakaIsoDate(currentAnalysis?.after?.datetime ?? currentAnalysis?.after_datetime) : dhakaIsoDate(new Date().toISOString())}.png`,
      title: country ? viewedPlace?.name || say('Bangladesh', 'বাংলাদেশ') : place,
      subtitle: compared
        ? say(`What changed between ${dates[0]} and ${dates[1]}, from satellite pictures`, `${dates[0]} থেকে ${dates[1]} তারিখের মধ্যে যা বদলেছে, স্যাটেলাইট ছবি থেকে`)
        : say('Rivers, canals and watched places', 'নদী, খাল ও পর্যবেক্ষণের এলাকা'),
      legend,
    });
  };

  useImperativeHandle(ref, () => ({
    zoomBy: (steps) => map?.zoomBy(steps),
    showCountry: () => map?.showCountry(),
    showPlace: () => showPlace(),
    flyTo: (lat, lng, zoom = 15) => map?.go({ lat, lng, zoom }),
    pickCentre: () => map?.pickCentre(),
    pickOf: (index) => map?.pickOf(index) ?? null,
    search: (query, limit = 8) => map?.searchRegions(query, limit) || [],
    exportPNG: saveAsPicture,
    resize: () => map?.resize(),
  }));

  return <div ref={box} className="h-full w-full" />;
});
