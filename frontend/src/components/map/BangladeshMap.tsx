import { localise } from '../../i18n/localise';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type {
  CanalWatchDrawGroup,
  CanalWatchMapInstance,
  LayerKey,
  MapViewMode,
  ModuleId,
  ObservationItem,
  RegionItem,
  SearchRegionResult,
} from '../../types/canalwatch';
import { escapeHTML, featureBboxCenter, featureInsidePoint, liveFeatureRole } from '../../utils/format';
import { areaLike, inTen, lengthLike } from '../../utils/everyday';
import { speak, stopSpeaking } from '../../utils/speech';
import { useSimple } from '../../utils/viewMode';
import { bankRiskReasonsHTML } from './bankRiskReasons.ts';
import { peopleRange } from './peopleRange.ts';
import { createLeafletMap } from './leafletMap';
import { chosenMapEngine } from './mapEngine.ts';


const bnDigits = (t: string) => t.replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
// Map popup/tooltip text in the active language; numbers get Bangla digits in Bangla mode.
const pick = (lang: string, en: string, bn: string) => (lang === 'bn' ? bn : en);
const num = (lang: string, v: unknown) => (lang === 'bn' ? bnDigits(String(v)) : String(v));
// Plain names for the scan's change classes (canalwatchai/analysis.py); unknown classes fall back to the raw name.
const CHANGE_CLASS: Record<string, { en: string; bn: string }> = {
  possible_water_to_land_change: { en: 'Possible water-to-land change', bn: 'সম্ভাব্য পানি থেকে স্থলে পরিবর্তন' },
  possible_new_water_extent: { en: 'Possible new water', bn: 'সম্ভাব্য নতুন পানি' },
  possible_bare_or_built_fill: { en: 'Possible earth fill or building', bn: 'সম্ভাব্য মাটি ভরাট বা নির্মাণ' },
  possible_vegetation_or_sediment_blockage: { en: 'Possible plants or silt blocking water', bn: 'সম্ভাব্য গাছপালা বা পলিতে পানি আটকানো' },
  possible_vegetation_blockage: { en: 'Possible plants blocking water', bn: 'সম্ভাব্য গাছপালায় পানি আটকানো' },
  possible_subpixel_water_fraction_decline_with_ndbi_support: { en: 'Possible narrowing (partly built-up)', bn: 'সম্ভাব্য সংকোচন (আংশিক নির্মাণ)' },
  possible_subpixel_fill_with_sar_structure_support: { en: 'Possible fill (radar sees structures)', bn: 'সম্ভাব্য ভরাট (রাডারে কাঠামো দেখা যায়)' },
  possible_high_vv_structure_backscatter_change: { en: 'Strong radar echo (possible structure)', bn: 'শক্তিশালী রাডার প্রতিফলন (সম্ভাব্য কাঠামো)' },
  high_vv_structure_change: { en: 'Strong radar echo (possible structure)', bn: 'শক্তিশালী রাডার প্রতিফলন (সম্ভাব্য কাঠামো)' },
};
const REPORT_TYPE: Record<string, [string, string]> = {
  bank_erosion: ['Bank breaking', 'নদী ভাঙছে'],
  bare_fill: ['Soil or fill dumped', 'খাল ভরাট / মাটি'],
  built_surface: ['Wall or building', 'দেয়াল / ঘর'],
  vegetation_covered_waterway: ['Blocked by plants', 'কচুরিপানা / বন্ধ'],
  flood_condition: ['Water rising or flood', 'পানি বাড়ছে / বন্যা'],
  open_water: ['Water normal', 'পানি স্বাভাবিক'],
  seasonal_waterway: ['Seasonal canal', 'মৌসুমি খাল'],
  unchanged_reference: ['No change', 'কোনো পরিবর্তন নেই'],
  bank_or_channel_change: ['Bank or river change', 'তীর বা নদীর পরিবর্তন'],
  blockage_or_dumping: ['Blocked or dumped on', 'খাল বন্ধ বা মাটি ফেলা'],
  flooding: ['Flood', 'বন্যা'],
  other: ['Other', 'অন্যান্য'],
};
const reportType = (lang: string, type: string) => pick(lang, ...(REPORT_TYPE[type] || REPORT_TYPE.other));
const reportStatus = (lang: string, status: string) =>
  status === 'field_verified' ? pick(lang, 'Checked by an official', 'কর্মকর্তা যাচাই করেছেন')
    : status === 'pending_review' ? pick(lang, 'Not checked yet', 'এখনো যাচাই হয়নি') : pick(lang, 'Not accepted', 'গ্রহণ করা হয়নি');
const changeClass = (lang: string, cls: unknown, fallbackEn: string, fallbackBn: string) => {
  const c = String(cls || '');
  const hit = CHANGE_CLASS[c];
  return hit ? pick(lang, hit.en, hit.bn) : c || pick(lang, fallbackEn, fallbackBn);
};


export type MapDrawMode = 'none' | 'bank-transect' | 'osm-scenario' | 'microzone' | 'scan-anywhere';

export interface BangladeshMapHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitBangladesh: (animate?: boolean) => void;
  focusPilot: (region?: RegionItem | null) => void;
  flyToPoint: (lat: number, lng: number, zoom?: number) => void;
  /** keyboard alternative to a map click: acts as a click at the centre of the view */
  pickCenter: () => void;
  exportPNG: (filename: string, title?: string) => void;
  searchRegions: (query: string, limit?: number) => SearchRegionResult[];
  focusRegionResult: (item: SearchRegionResult) => void;
  invalidateSize: () => void;
  drawTransectPoints: (coords: Array<[number, number]>, forecastHorizons?: Array<any>) => void;
  drawOsmScenario: (coord: [number, number] | null, result?: any) => void;
  drawMicrozoneVertices: (vertices: Array<[number, number]>) => void;
  drawScanAnywhereBox: (bbox: [number, number, number, number] | null, center?: [number, number] | null, label?: string) => void;
}

interface BangladeshMapProps {
  basemap: any;
  regions: RegionItem[];
  activeRegion: RegionItem | null;
  activeModule: ModuleId;
  mapViewMode: MapViewMode;
  viewedPlace?: SearchRegionResult | null;
  visibleLayers: Record<LayerKey, boolean>;
  analysisId: string | null;
  analysisGeoJson: GeoJSON.FeatureCollection | null;
  mlGeoJson: GeoJSON.FeatureCollection | null;
  osmWaterways: GeoJSON.FeatureCollection | null;
  osmWetlands: GeoJSON.FeatureCollection | null;
  realErosion: GeoJSON.FeatureCollection | null;
  cegisHotspots: GeoJSON.FeatureCollection | null;
  cegis2026?: any;
  erosionProb: GeoJSON.FeatureCollection | null;
  bankRisk: GeoJSON.FeatureCollection | null;
  canalFillRisk: GeoJSON.FeatureCollection | null;
  pondLoss: any;
  lang?: 'en' | 'bn';
  adminBoundaries: any;
  microzones: GeoJSON.FeatureCollection | null;
  observations: ObservationItem[];
  drawMode: MapDrawMode;
  onPilotSelect: (pilot: RegionItem) => void;
  onMapClick?: (lngLat: [number, number]) => void;
  onCandidateHistoryClick?: (analysisId: string, featureIndex: number) => void;
}

export const BangladeshMap = forwardRef<BangladeshMapHandle, BangladeshMapProps>(function BangladeshMap(
  {
    basemap,
    regions,
    activeRegion,
    activeModule,
    mapViewMode,
    viewedPlace,
    visibleLayers,
    analysisId,
    analysisGeoJson,
    mlGeoJson,
    osmWaterways,
    osmWetlands,
    realErosion,
    cegisHotspots,
    cegis2026,
    erosionProb,
    bankRisk,
    canalFillRisk,
    pondLoss,
    lang = 'en',
    adminBoundaries,
    microzones,
    observations,
    drawMode,
    onPilotSelect,
    onMapClick,
    onCandidateHistoryClick,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<CanalWatchMapInstance | null>(null);
  const hotspotGroupRef = useRef<CanalWatchDrawGroup | null>(null);
  const transectGroupRef = useRef<CanalWatchDrawGroup | null>(null);
  const scenarioGroupRef = useRef<CanalWatchDrawGroup | null>(null);
  const microzoneDrawRef = useRef<CanalWatchDrawGroup | null>(null);
  const obsPinGroupRef = useRef<CanalWatchDrawGroup | null>(null);
  const scanBoxGroupRef = useRef<CanalWatchDrawGroup | null>(null);

  // Where the map should be now; the late start-up step below asks it again instead of always showing the whole country
  const showTargetRef = useRef<(animate: boolean) => void>(() => undefined);
  const simple = useSimple();
  const langRef = useRef(lang);
  const listenRef = useRef<HTMLButtonElement | null>(null);

  const onPilotSelectRef = useRef(onPilotSelect);
  onPilotSelectRef.current = onPilotSelect;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const onCandidateHistoryRef = useRef(onCandidateHistoryClick);
  onCandidateHistoryRef.current = onCandidateHistoryClick;

  // Initialize CanalWatchMap once. The map instance survives React StrictMode's dev-only unmount/remount
  // (the engine has no destroy()), but the click handlers below are re-attached on every run of this effect:
  // returning early on remount used to leave the map with no click handlers in dev.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !window.CanalWatchMap) return;
    let map = mapRef.current;
    if (!map) {
      const MapClass = chosenMapEngine(window.location.search) === 'leaflet'
        ? createLeafletMap(window.CanalWatchMap)
        : window.CanalWatchMap;
      map = new MapClass(el, {
        center: [23.75, 90.35],
        zoom: 6.9,
        onPilotSelect: (pilot) => onPilotSelectRef.current(pilot),
      });
      mapRef.current = map;
      hotspotGroupRef.current = map.createDrawGroup('hotspot-badges', 88);
      transectGroupRef.current = map.createDrawGroup('bank-transect', 95);
      scenarioGroupRef.current = map.createDrawGroup('osm-scenario', 96);
      microzoneDrawRef.current = map.createDrawGroup('microzone-draw', 97);
      obsPinGroupRef.current = map.createDrawGroup('field-observations', 92);
      scanBoxGroupRef.current = map.createDrawGroup('scan-anywhere', 98);
    }
    map.setLanguage?.(lang);

    let labelsCancelled = false;
    import('../../api/client')
      .then(({ api }) => api.getPlaceLabels())
      .then((data) => {
        if (!labelsCancelled && data) map.setPlaceLabels?.(data);
      })
      .catch(() => {});

    const handleClick = (evt: { latlng: { lat: number; lng: number } }) => {
      if (onMapClickRef.current) {
        onMapClickRef.current([Number(evt.latlng.lng.toFixed(7)), Number(evt.latlng.lat.toFixed(7))]);
      }
    };
    map.on('click', handleClick);

    // A Listen button on every map box: reads the box without its small print
    const box = el.querySelector('.cw-map-popup');
    const listen = document.createElement('button');
    listen.type = 'button';
    listen.className = 'cw-map-popup-listen';
    box?.appendChild(listen);
    listenRef.current = listen;
    let reading = false;
    const label = () => { listen.textContent = langRef.current === 'bn' ? (reading ? '■ থামান' : '🔊 শুনুন') : reading ? '■ Stop' : '🔊 Listen'; };
    label();
    const handleListen = async (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (reading && (target === listen || target?.closest?.('.cw-map-popup-close'))) { stopSpeaking(); return; }
      if (target !== listen) return;
      const copy = box!.querySelector('.cw-map-popup-body')!.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('button, small, a').forEach((x) => x.remove());
      copy.querySelectorAll('br').forEach((x) => x.replaceWith('. '));
      copy.querySelectorAll('li, ul').forEach((x) => x.append('. '));
      reading = true;
      label();
      const done = () => { reading = false; label(); };
      const result = await speak(copy.textContent || '', langRef.current, done);
      if (result !== 'ok') {
        done();
        listen.textContent = langRef.current === 'bn' ? 'এই যন্ত্রে বাংলা কণ্ঠ নেই' : 'No voice on this device';
      }
    };
    el.addEventListener('click', handleListen, true);

    const handleDomClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest?.('.feature-history-trigger') as HTMLElement | null;
      if (!btn || !onCandidateHistoryRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      const aid = btn.dataset.eventAnalysisId;
      const idx = Number(btn.dataset.eventFeatureIndex);
      if (aid && Number.isInteger(idx) && idx >= 0) {
        onCandidateHistoryRef.current(aid, idx);
      }
    };
    el.addEventListener('click', handleDomClick);

    const t = window.setTimeout(() => {
      map.invalidateSize();
      showTargetRef.current(false);
    }, 100);

    return () => {
      labelsCancelled = true;
      window.clearTimeout(t);
      el.removeEventListener('click', handleDomClick);
      el.removeEventListener('click', handleListen, true);
      listen.remove();
      map.off('click', handleClick);
    };
  }, []);

  // Sync map label language (en / bn)
  useEffect(() => {
    mapRef.current?.setLanguage?.(lang);
    langRef.current = lang;
    if (listenRef.current) listenRef.current.textContent = lang === 'bn' ? '🔊 শুনুন' : '🔊 Listen';
  }, [lang]);

  // Toggle drawing cursor & double-click zoom
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const isDrawing = drawMode !== 'none';
    map.setDoubleClickZoom(!isDrawing);
    map.getContainer().classList.toggle('cw-drawing-mode', isDrawing);
  }, [drawMode]);

  // Set basemap
  useEffect(() => {
    if (mapRef.current && basemap) {
      mapRef.current.setBasemap(basemap);
    }
  }, [basemap]);

  // Set pilots & AOI
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !regions.length) return;
    map.setPilots(regions, activeRegion?.id || '');
    if (activeRegion?.geometry_json) {
      map.setLayer('aoi', activeRegion.geometry_json, {
        zIndex: 18,
        style: { color: '#64705d', weight: 1.8, dashArray: '6 5', fillColor: '#d6c38d', fillOpacity: 0.04 },
        popup: () =>
          lang === 'bn'
            ? 'আনুমানিক পর্যবেক্ষণ এলাকা; আইনি সীমানা নয়।'
            : escapeHTML(activeRegion.aoi_notice || 'Approximate pilot review area; not a legal boundary.'),
      });
    } else {
      map.removeLayer('aoi');
    }
  }, [regions, activeRegion, lang]);

  // Sync camera mode
  showTargetRef.current = (animate) => {
    const map = mapRef.current;
    if (!map) return;
    if (mapViewMode === 'bangladesh') {
      // a searched place stays in view; otherwise show the whole country
      if (viewedPlace) map.focusRegionResult(viewedPlace);
      else map.fitBangladesh(animate);
    } else if (activeRegion) {
      map.setView(
        activeRegion.center,
        Number(activeRegion.map_zoom) || (activeRegion.module === 'canalwatch' ? 14 : 12)
      );
    }
  };
  useEffect(() => {
    showTargetRef.current(true);
  }, [mapViewMode, activeRegion?.id, viewedPlace]); // by id: changing language must not move the map

  // Sync reference layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (osmWaterways?.features?.length) {
      map.setLayer('osm-waterways', osmWaterways, {
        zIndex: 35,
        // at river places the map shows the river the satellite saw; the old mapped centre line would cross dry land
        filter: (f: any) => !(map.setObservedWater && activeModule === 'charlife' && f.properties?.waterway === 'river'),
        style: (feature: any) => {
          const kind = String(feature.properties?.waterway || '').toLowerCase();
          if (kind === 'river') return { color: '#1b7a94', weight: 3.4, opacity: 0.95, casingColor: '#c3e5ec', casingWeight: 3.0 };
          if (kind === 'canal' || kind === 'drain') return { color: '#188ea3', weight: 2.6, opacity: 0.95, casingColor: '#d4eef2', casingWeight: 2.2 };
          return { color: '#2b99a8', weight: 2.0, opacity: 0.9, casingColor: '#d9eff2', casingWeight: 1.6 };
        },
        tooltip: (f: any) =>
          f.properties?.name_en || f.properties?.name || pick(lang, `${f.properties?.waterway || 'Canal'} channel`, 'খাল/জলধারা'),
        popup: (f: any) =>
          `${escapeHTML(f.properties?.name || f.properties?.name_en || f.properties?.waterway || pick(lang, 'Waterway', 'জলধারা'))}<br>` +
          pick(lang, 'Contributor-mapped OSM channel · not a legal boundary', 'স্বেচ্ছাসেবকদের আঁকা ওএসএম জলধারা · আইনি সীমানা নয়'),
      });
    } else {
      map.removeLayer('osm-waterways');
    }

    if (osmWetlands?.features?.length) {
      map.setLayer('osm-wetlands', osmWetlands, {
        zIndex: 28,
        style: { color: '#267885', weight: 2.2, opacity: 0.95, fillColor: '#69b8bf', fillOpacity: 0.22, dashArray: '6 3' },
        tooltip: (f: any) => f.properties?.name_en || f.properties?.name || pick(lang, 'Mapped wetland', 'মানচিত্রে চিহ্নিত জলাভূমি'),
        popup: (f: any) =>
          `${escapeHTML(f.properties?.name_en || f.properties?.name || pick(lang, 'Mapped wetland', 'মানচিত্রে চিহ্নিত জলাভূমি'))} · ` +
          pick(lang, 'OSM context', 'ওএসএম তথ্য'),
      });
    } else {
      map.removeLayer('osm-wetlands');
    }

    if (realErosion?.features?.length) {
      // the source file writes NODATA where a river has no name
      const riverName = (p: any) =>
        (p?.river === 'NODATA' ? '' : pick(lang, p?.river || '', p?.river_bn || p?.river || '')) || pick(lang, 'River reach', 'নদী-অংশ');
      const rateColor = (r: number) => (r >= 30 ? '#a50026' : r >= 15 ? '#f46d43' : r >= 5 ? '#fdae61' : '#2c7bb6');
      map.setLayer('real-erosion', realErosion, {
        zIndex: 34,
        style: (f: any) => {
          const r = Number(f.properties?.erosion_m_per_yr ?? 0);
          return { color: rateColor(r), weight: r >= 15 ? 5 : 3.6, opacity: 0.95, casingColor: '#ffffff', casingWeight: 2 };
        },
        tooltip: (f: any) =>
          `${riverName(f.properties)} · ${pick(lang, 'erosion', 'ভাঙন')} ` +
          `${num(lang, Number(f.properties?.erosion_m_per_yr ?? 0).toFixed(1))} ${pick(lang, 'm/yr', 'মি/বছর')}`,
        popup: (f: any) => {
          const p = f.properties || {};
          const n = (v: any) => (v == null ? '—' : `${num(lang, Number(v).toFixed(1))} ${pick(lang, 'm/yr', 'মি/বছর')}`);
          const width = p.width_m == null ? '—' : `${num(lang, Math.round(Number(p.width_m)))} ${pick(lang, 'm', 'মি')}`;
          return `<strong>${escapeHTML(riverName(p))}</strong> · ${pick(lang, 'REAL reach', 'REAL নদী-অংশ')} ${escapeHTML(String(p.reach_id || ''))}<br>` +
            pick(lang,
              `Bank erosion: <strong>${n(p.erosion_m_per_yr)}</strong> · accretion: ${n(p.accretion_m_per_yr)}<br>` +
                `Mean 2000–2019 from Landsat; width ${width}<br>`,
              `পাড় ভাঙন: <strong>${n(p.erosion_m_per_yr)}</strong> · চর জাগা: ${n(p.accretion_m_per_yr)}<br>` +
                `ল্যান্ডস্যাট থেকে ২০০০–২০১৯ গড়; প্রস্থ ${width}<br>`) +
            `<small>${escapeHTML(p.source || 'REAL, Langhorst & Pavelsky 2022, CC BY 4.0')} · ${pick(lang, 'screening only', 'শুধু প্রাথমিক বাছাই')}</small>`;
        },
      });
    } else {
      map.removeLayer('real-erosion');
    }

    if (erosionProb?.features?.length) {
      const probColor: Record<string, string> = { moderate: '#fed976', high: '#fd8d3c', 'very high': '#bd0026' };
      map.setLayer('erosion-probability', erosionProb, {
        zIndex: 30,
        style: (f: any) => {
          const c = probColor[f.properties?.class] || '#fd8d3c';
          return { color: c, weight: 0.6, opacity: 0.9, fillColor: c, fillOpacity: f.properties?.class === 'very high' ? 0.55 : 0.4 };
        },
        tooltip: (f: any) => {
          const p = f.properties || {};
          const range = num(lang, `${Math.round((p.prob_low ?? 0) * 100)}–${Math.round((p.prob_high ?? 1) * 100)}`);
          return pick(lang,
            `${p.reach || 'River reach'} · ${range}% chance of erosion by ${p.forecast_year || 'next year'}`,
            `${p.reach_bn || p.reach || 'নদী-অংশ'} · ${p.forecast_year ? num(lang, p.forecast_year) + ' সালের মধ্যে' : 'আগামী বছরের মধ্যে'} ভাঙনের সম্ভাবনা ${range}%`);
        },
        popup: (f: any) => {
          const p = f.properties || {};
          const range = num(lang, `${Math.round((p.prob_low ?? 0) * 100)}–${Math.round((p.prob_high ?? 1) * 100)}`);
          const year = escapeHTML(num(lang, p.forecast_year || ''));
          const years = escapeHTML(num(lang, p.based_on_years || ''));
          return `<strong>${escapeHTML(pick(lang, p.reach || 'River reach', p.reach_bn || p.reach || 'নদী-অংশ'))}</strong><br>` +
            pick(lang,
              `Chance this land is river by the ${year} post-monsoon: <strong>${range}%</strong><br>` +
                `<small>From water masks ${years} · 2D U-Net, held-out AUC 0.91–0.92 (simple methods 0.80–0.85) · screening only</small>`,
              `${year} সালের বর্ষার পরে এই জমি নদীতে পরিণত হওয়ার সম্ভাবনা: <strong>${range}%</strong><br>` +
                `<small>${years} সালের পানির মানচিত্র থেকে · ২ডি ইউ-নেট, যাচাই এইউসি ০.৯১–০.৯২ (সরল পদ্ধতি ০.৮০–০.৮৫) · শুধু প্রাথমিক বাছাই</small>`);
        },
      });
    } else {
      map.removeLayer('erosion-probability');
    }

    if (bankRisk?.features?.length) {
      const riskColor: Record<string, string> = { low: '#16a34a', moderate: '#facc15', high: '#f97316', very_high: '#dc2626' };
      const riskLabel: Record<string, string> = lang === 'bn'
        ? { low: 'কম', moderate: 'মাঝারি', high: 'উচ্চ', very_high: 'খুব উচ্চ' }
        : { low: 'Low', moderate: 'Moderate', high: 'High', very_high: 'Very high' };
      map.setLayer('bank-risk', bankRisk, {
        zIndex: 36,
        clickOrder: 72, // a thin line: must answer before the change patches it crosses
        style: (f: any) => ({
          color: riskColor[f.properties?.level] || '#94a3b8',
          weight: f.properties?.level === 'very_high' ? 6 : f.properties?.level === 'high' ? 5 : 4,
          opacity: 0.95,
          lineCap: 'round',
          dashArray: f.properties?.kind === 'char' ? '6 6' : undefined,
        }),
        tooltip: (f: any) => {
          const p = f.properties || {};
          const pct = num(lang, p.p_retreat_gt50m_pct ?? '?');
          if (simple) return `${pick(lang, p.reach || 'River bank', p.reach_bn || p.reach || 'নদীর পাড়')} · ${pick(lang, 'erosion risk', 'ভাঙনের ঝুঁকি')}: ${riskLabel[p.level] || p.level}`;
          return pick(lang,
            `${p.reach || 'River bank'}${p.kind === 'char' ? ' · char edge' : ''} · ${pct}% chance of >50 m retreat next year`,
            `${p.reach_bn || p.reach || 'নদীর পাড়'}${p.kind === 'char' ? ' · চরের কিনারা' : ''} · আগামী বছর ৫০ মিটারের বেশি ভাঙনের সম্ভাবনা ${pct}%`);
        },
        popup: (f: any) => {
          const p = f.properties || {};
          const bn = lang === 'bn';
          const bankName = ({ north: 'উত্তর', south: 'দক্ষিণ', east: 'পূর্ব', west: 'পশ্চিম' } as Record<string, string>)[p.bank] || String(p.bank || '');
          const kind = p.kind === 'char'
            ? pick(lang, 'char edge', 'চরের কিনারা')
            : bn ? `${bankName} পাড়` : `${p.bank || ''} bank`;
          const auc = p.river === 'teesta' ? pick(lang, '0.70 (weak)', '০.৭০ (দুর্বল)') : num(lang, '0.82');
          if (simple) {
            const odds = inTen(p.p_retreat_gt50m_pct, lang);
            return `<strong>${escapeHTML(pick(lang, p.reach || 'River bank', p.reach_bn || p.reach || 'নদীর পাড়'))} · ${escapeHTML(kind)}</strong><br>` +
              `${pick(lang, 'Erosion risk', 'ভাঙনের ঝুঁকি')}: <strong>${escapeHTML(riskLabel[p.level] || p.level)}</strong><br>` +
              pick(lang, `Of banks like this, ${odds} lose more than 50 m of land in a year (${lengthLike(50)}).`, `এমন ${odds} পাড়ে এক বছরে ৫০ মিটারের বেশি জমি ভাঙে (${lengthLike(50, 'bn')})।`) + '<br>' +
              `${pick(lang, 'Near the danger', 'বিপদের কাছে')}: ${peopleRange(p.people_low, p.people_high, lang)}<br>` +
              `<strong>${pick(lang, 'What to do: check it on site.', 'কী করবেন: মাঠে গিয়ে দেখুন।')}</strong>`;
          }
          if (bn) {
            return (
              `<strong>${escapeHTML(p.reach_bn || p.reach || 'নদীর পাড়')} · ${escapeHTML(kind)}</strong>` +
              `${p.braided ? ' <small>(বিনুনি নদী: একাধিক ধারা, তাই বেশি চওড়া এলাকা)</small>' : ''}<br>` +
              (p.stopped ? `<span style="color:#047857">পাড়টি ৪ বছর ধরে ${num(lang, Math.round(p.recent_span_m))} মিটারের মধ্যে আছে (সুরক্ষিত বা স্থির), তাই পুরনো সরণ কম গোনা হয়েছে।</span><br>` : '') +
              (p.osm_protection_m != null ? `<small>মানচিত্রে চিহ্নিত সুরক্ষা কাজ (ওএসএম গ্রোয়েন / রিভেটমেন্ট / হার্ড পয়েন্ট) ${num(lang, p.osm_protection_m)} মিটার দূরে।</small><br>` : '') +
              `পরিদর্শনের অগ্রাধিকার: <strong>${escapeHTML(riskLabel[p.level] || p.level)}</strong> · মাঠে যাচাই করুন<br>` +
              bankRiskReasonsHTML(p, lang) +
              `বিপদের কাছে: <strong>${num(lang, p.buildings_in_band ?? '?')}</strong>টি ভবন, ${peopleRange(p.people_low, p.people_high, lang)}, ${num(lang, p.schools_in_band ?? '?')}টি স্কুল<br>` +
              `<small>আনুমানিক হিসাব; পুরনো স্যাটেলাইট ছবি থেকে গোনা, কিছু ভবন এখন আর নাও থাকতে পারে।</small><br>` +
              `<small>গত ৩ বছরে সবচেয়ে বেশি ভাঙন: ${num(lang, p.max_3yr_retreat_m)} মিটার · ইউ-নেট: ${num(lang, Math.round((p.unet_strip_probability ?? 0) * 100))}% · শেষ ছবি ${num(lang, p.last_year)} · যাচাই এইউসি ${auc} · শুধু প্রাথমিক বাছাই</small>`
            );
          }
          return (
            `<strong>${escapeHTML(p.reach || 'River bank')} · ${escapeHTML(kind)}</strong>` +
            `${p.braided ? ' <small>(braided: several channels, wider band)</small>' : ''}<br>` +
            (p.stopped ? `<span style="color:#047857">Bank has stayed within ${Math.round(p.recent_span_m)} m for 4 years (protected or stable), so its old movement counts for less.</span><br>` : '') +
            (p.osm_protection_m != null ? `<small>Mapped protection work (OSM groyne / revetment / hard point) ${p.osm_protection_m} m away.</small><br>` : '') +
            `Inspection priority: <strong>${escapeHTML(riskLabel[p.level] || p.level)}</strong> · verify on site<br>` +
            bankRiskReasonsHTML(p, lang) +
            `Near the danger: <strong>${p.buildings_in_band ?? '?'}</strong> buildings, ${peopleRange(p.people_low, p.people_high)}, ${p.schools_in_band ?? '?'} schools<br>` +
            `<small>Estimates, counted from older satellite pictures; some buildings may be gone.</small><br>` +
            `<small>Largest retreat in last 3 years: ${p.max_3yr_retreat_m} m · U-Net: ${Math.round((p.unet_strip_probability ?? 0) * 100)}% · last image ${p.last_year} · held-out AUC ${auc} · screening only</small>`
          );
        },
      });
    } else {
      map.removeLayer('bank-risk');
    }

    if (canalFillRisk?.features?.length) {
      const fillRiskColor: Record<string, string> = {
        moderate: '#f59e0b',
        high: '#ea580c',
        very_high: '#dc2626',
      };
      map.setLayer('canal-fill-risk', canalFillRisk, {
        zIndex: 31,
        style: (f: any) => {
          const cls = String(f.properties?.risk_class || 'moderate');
          const c = fillRiskColor[cls] || '#f59e0b';
          return {
            color: c,
            weight: 1.0,
            opacity: 0.92,
            fillColor: c,
            fillOpacity: cls === 'very_high' ? 0.6 : cls === 'high' ? 0.52 : 0.44,
          };
        },
        tooltip: (f: any) => {
          const p = f.properties || {};
          const plants = p.dominant_threat === 'vegetation_choking';
          return pick(lang,
            `12-mo water-shrink risk: ${p.mean_loss_prob_pct ?? '—'}% (${plants ? 'more plants' : 'drier / bare'})`,
            `১২ মাসে পানি কমার ঝুঁকি: ${num(lang, p.mean_loss_prob_pct ?? '—')}% (${plants ? 'গাছপালা বাড়ছে' : 'শুকনো / খালি'})`);
        },
        popup: (f: any) => {
          const p = f.properties || {};
          const v = (x: any) => num(lang, x ?? '—');
          const area = num(lang, Math.round(Number(p.area_m2 || 0)));
          const model = escapeHTML(String(p.model_active || 'gbdt'));
          return pick(lang,
            `<strong>12-mo Canal Water-Shrink Hotspot</strong><br>` +
              `Total risk: <strong>${v(p.mean_loss_prob_pct)}%</strong> ` +
              `(Drier/bare: ${v(p.mean_fill_prob_pct)}% · More plants: ${v(p.mean_choke_prob_pct)}%)<br>` +
              `<em>Predicts less water seen by satellite, not confirmed filling.</em><br>` +
              `Area: ${area} m² · Model: ${model}`,
            `<strong>১২ মাসে খালের পানি কমার ঝুঁকিপূর্ণ এলাকা</strong><br>` +
              `মোট ঝুঁকি: <strong>${v(p.mean_loss_prob_pct)}%</strong> ` +
              `(শুকনো/খালি: ${v(p.mean_fill_prob_pct)}% · গাছপালা বাড়া: ${v(p.mean_choke_prob_pct)}%)<br>` +
              `<em>স্যাটেলাইটে পানি কম দেখা যাওয়ার পূর্বাভাস, ভরাট নিশ্চিত নয়।</em><br>` +
              `আয়তন: ${area} বর্গমিটার · মডেল: ${model}`);
        },
      });
    } else {
      map.removeLayer('canal-fill-risk');
    }

    if (pondLoss?.features?.length) {
      map.setLayer('pond-loss', pondLoss, {
        zIndex: 32,
        clickOrder: 71, // often lies inside a red patch
        style: (f: any) => {
          const strong = f.properties?.tier === 'strong';
          const c = strong ? '#6d28d9' : '#a855f7';
          // water seen again at the yearly re-check: still clickable, but it should not compete with open cases
          if (f.properties?.recheck_status === 'water_back') return { color: c, weight: 1, opacity: 0.45, fillColor: c, fillOpacity: 0.08, dashArray: '3 3' };
          return { color: c, weight: strong ? 3 : 1.5, opacity: 0.95, fillColor: c, fillOpacity: strong ? 0.7 : 0.4 };
        },
        tooltip: (f: any) => {
          const bn = lang === 'bn';
          const strong = f.properties?.tier === 'strong';
          if (f.properties?.recheck_status === 'water_back') {
            const year = String(f.properties?.recheck_season ?? '');
            return bn
              ? `পানি হারানো পুকুর/জলাভূমি · ${bnDigits(year)} সালে আবার পানি দেখা গেছে`
              : `Pond/wetland that lost water · water seen again in ${year}`;
          }
          return bn
            ? `পানি হারানো পুকুর/জলাভূমি · ${strong ? 'জোরালো চিহ্ন, আগে যাচাই করুন' : 'সম্ভাব্য (যাচাই করুন)'}`
            : `Pond/wetland that lost water · ${strong ? 'strong sign, check first' : 'possible (to check)'}`;
        },
        popup: (f: any) => {
          const bn = lang === 'bn';
          const p = f.properties || {};
          // The radar hint only says what the change probably is IF it is real: about half the flagged spots
          // are not real changes, and a dry field or bare bank also looks like "fill" to radar.
          const hints: Record<string, { en: string; bn: string }> = {
            likely_plants: {
              en: 'If this is a real change, radar suggests <strong>plants</strong> (such as water hyacinth) rather than earth filling.',
              bn: 'পরিবর্তনটি সত্যি হলে, রাডার অনুযায়ী এটি সম্ভবত মাটি ভরাট নয়, <strong>গাছপালা</strong> (যেমন কচুরিপানা)।',
            },
            likely_fill: {
              en: 'If this is a real change, radar suggests <strong>earth or sand filling</strong> rather than plants. A dry field or bare bank can look the same, so check on the ground.',
              bn: 'পরিবর্তনটি সত্যি হলে, রাডার অনুযায়ী এটি সম্ভবত গাছপালা নয়, <strong>মাটি বা বালু ভরাট</strong>। শুকনো জমি বা খালি পাড়ও একই রকম দেখায়, তাই মাঠে যাচাই করুন।',
            },
            unclear: {
              en: 'Radar cannot tell whether this is plants or earth filling.',
              bn: 'রাডার দিয়ে বোঝা যাচ্ছে না এটি গাছপালা নাকি মাটি ভরাট।',
            },
          };
          // Share of hand-checked points of this tier that were real, as "N in 10" (measured with their site held out).
          const ev = p.tier ? pondLoss.meta?.tiers?.[p.tier] : null;
          const tenths = ev?.checked ? Math.round((10 * ev.right) / ev.checked) : null;
          const tierName = p.recheck_status === 'water_back'
            ? { en: 'Water is back: check others first', bn: 'আবার পানি দেখা গেছে: আগে অন্যগুলো যাচাই করুন' }
            : p.tier === 'strong'
            ? { en: 'Strong sign: check first', bn: 'জোরালো চিহ্ন: আগে যাচাই করুন' }
            : p.tier === 'possible' ? { en: 'Possible', bn: 'সম্ভাব্য' } : null;
          // Water coming back speaks against filling only; plant-choked ponds hold water too.
          const season = String(p.recheck_season ?? '');
          const rechecks: Record<string, { en: string; bn: string }> = {
            water_back: {
              en: `Water was seen again in Sep–Nov ${season}, so <strong>filling is less likely</strong>. It could be plants or seasonal drying.`,
              bn: `${bnDigits(season)} সালের সেপ্টেম্বর–নভেম্বরে আবার পানি দেখা গেছে, তাই <strong>ভরাটের সম্ভাবনা কম</strong>। গাছপালা বা মৌসুমি শুকানো হতে পারে।`,
            },
            still_dry: {
              en: `Still little open water in Sep–Nov ${season}. This fits filling, thick plants or a field.`,
              bn: `${bnDigits(season)} সালের সেপ্টেম্বর–নভেম্বরেও খোলা পানি কম ছিল। ভরাট, ঘন গাছপালা বা জমি হতে পারে।`,
            },
            mixed: {
              en: `Sep–Nov ${season} images disagree on whether water came back.`,
              bn: `${bnDigits(season)} সালের সেপ্টেম্বর–নভেম্বরে পানি ফিরেছে কি না, ছবি থেকে স্পষ্ট নয়।`,
            },
            not_enough_images: {
              en: `Not enough clear images in Sep–Nov ${season} to check again.`,
              bn: `${bnDigits(season)} সালের সেপ্টেম্বর–নভেম্বরে আবার যাচাইয়ের মতো যথেষ্ট পরিষ্কার ছবি নেই।`,
            },
          };
          const recheck = p.recheck_status ? rechecks[p.recheck_status] : null;
          const hint = p.cause_tag ? hints[p.cause_tag] || hints.unclear : null;
          const area = Math.round(Number(p.area_m2 || 0)).toLocaleString();
          const before = escapeHTML(String(p.before || ''));
          const after = escapeHTML(String(p.after || ''));
          if (bn) {
            return (
              `<strong>পানি হারানো পুকুর বা জলাভূমি (যাচাই করুন)</strong><br>` +
              (tierName ? `<strong>${tierName.bn}</strong><br>` : '') +
              `স্কোর: <strong>${bnDigits(String(p.score_pct ?? '—'))}/১০০</strong> · ${bnDigits(area)} বর্গমিটার<br>` +
              `${bnDigits(before)} এর আগে বছরের বেশির ভাগ সময় পানি ছিল; ${bnDigits(after)} এর পরের বছরে খুব কম পানি ছিল।<br>` +
              (hint ? `${hint.bn}<br>` : '') +
              (recheck ? `<strong>পুনঃযাচাই:</strong> ${recheck.bn}<br>` : '') +
              `<em>এটি প্রমাণ নয়: হাতে যাচাই করা এ ধরনের ১০টি জায়গার মধ্যে প্রায় ${tenths === null ? '৪–৫' : bnDigits(String(tenths))}টি সত্যিই ভরাট বা গাছপালায় আটকানো ছিল।</em>`
            );
          }
          return (
            `<strong>Pond or wetland that lost water (to check)</strong><br>` +
            (tierName ? `<strong>${tierName.en}</strong><br>` : '') +
            `Score: <strong>${p.score_pct ?? '—'}/100</strong> · ${area} m²<br>` +
            `Water most of the year before ${before}; rarely water in the year after ${after}.<br>` +
            (hint ? `${hint.en}<br>` : '') +
            (recheck ? `<strong>Re-check:</strong> ${recheck.en}<br>` : '') +
            `<em>Not proof: about ${tenths === null ? '4 to 5' : tenths} in 10 hand-checked places like this were real filling or plant choking (under 2 in 10 at random).</em>`
          );
        },
      });
    } else {
      map.removeLayer('pond-loss');
    }

    if (cegis2026?.features?.length) {
      map.setLayer('cegis-2026', cegis2026, {
        zIndex: 35,
        style: { color: '#b45309', weight: 2, opacity: 0.95, fillColor: '#f59e0b', fillOpacity: 0.18 },
        tooltip: (f: any) => {
          const p = f.properties || {};
          return lang === 'bn'
            ? `সিইজিআইএস ২০২৬ ভাঙন পূর্বাভাস · ${p.upazila_bn || p.upazila} (${p.river_bn || p.river})`
            : `CEGIS 2026 erosion forecast · ${p.upazila} (${p.river})`;
        },
        popup: (f: any) => {
          const p = f.properties || {};
          const covered = Number(p.hydrolens_strips || 0) > 0;
          const hl = covered
            ? (lang === 'bn'
                ? `হাইড্রোলেন্স: এখানে ${p.hydrolens_strips}টি পাড়-অংশের মধ্যে ${p.hydrolens_high_or_very_high}টি উচ্চ বা খুব উচ্চ ঝুঁকির।`
                : `HydroLens: ${p.hydrolens_high_or_very_high} of its ${p.hydrolens_strips} bank strips here are high or very high risk.`)
            : (lang === 'bn' ? 'হাইড্রোলেন্স এখনো এই অংশ দেখে না।' : 'HydroLens does not cover this stretch yet.');
          return lang === 'bn'
            ? `<strong>সিইজিআইএস ২০২৬ ভাঙন পূর্বাভাস</strong><br>${escapeHTML(String(p.upazila_bn || p.upazila))}, ${escapeHTML(String(p.district_bn || p.district))} · ${escapeHTML(String(p.river_bn || p.river))}<br>` +
                `শুধু উপজেলা প্রকাশিত; নির্দিষ্ট পাড় বা গ্রাম জানা নেই।<br>${hl}<br>` +
                `<a href="${escapeHTML(String(p.source_url))}" target="_blank" rel="noreferrer">উৎস: বিডিনিউজ২৪</a>`
            : `<strong>CEGIS 2026 erosion forecast</strong><br>${escapeHTML(String(p.upazila))}, ${escapeHTML(String(p.district))} · ${escapeHTML(String(p.river))}<br>` +
                `Upazila only: CEGIS's exact bank and village were not published in this source.<br>${hl}<br>` +
                `<a href="${escapeHTML(String(p.source_url))}" target="_blank" rel="noreferrer">Source: bdnews24, 7 Oct 2026</a>`;
        },
      });
    } else {
      map.removeLayer('cegis-2026');
    }

    if (cegisHotspots?.features?.length) {
      map.setLayer('cegis-hotspots', cegisHotspots, {
        zIndex: 36,
        style: { color: '#7b2cbf', weight: 2.2, opacity: 0.95, fillColor: '#9d4edd', fillOpacity: 0.12, dashArray: '6 4' },
        tooltip: (f: any) => f.properties?.label || pick(lang, 'CEGIS hotspot', 'সিইজিআইএস ঝুঁকিপূর্ণ এলাকা'),
        popup: (f: any) =>
          `<strong>${escapeHTML(f.properties?.label || pick(lang, 'CEGIS hotspot', 'সিইজিআইএস ঝুঁকিপূর্ণ এলাকা'))}</strong><br>` +
          pick(lang,
            'Predicted by CEGIS for severe erosion (2018/2019 prediction for BWDB).',
            'সিইজিআইএস এখানে তীব্র ভাঙনের পূর্বাভাস দিয়েছিল (পাউবোর জন্য ২০১৮/২০১৯ সালের পূর্বাভাস)।') +
          `<br><small>${escapeHTML(f.properties?.source || '')} · ${pick(lang, 'reference only', 'শুধু তথ্যের জন্য')}</small>`,
      });
    } else {
      map.removeLayer('cegis-hotspots');
    }

    if (adminBoundaries?.features?.length) {
      map.setLayer('admin-boundaries', adminBoundaries, {
        zIndex: 15,
        style: (f: any) =>
          f.properties?.canalwatch_boundary_level === 'ADM4'
            ? { color: '#9a5a75', weight: 1.2, dashArray: '3 4', fillColor: '#b97991', fillOpacity: 0.035 }
            : { color: '#b38a43', weight: 1.4, dashArray: '6 5', fillColor: '#d5b56b', fillOpacity: 0.02 },
      });
    } else {
      map.removeLayer('admin-boundaries');
    }

    if (microzones?.features?.length) {
      map.setLayer('microzones', microzones, {
        zIndex: 24,
        style: { color: '#657e56', weight: 1.5, dashArray: '2 3', fillColor: '#a9bd8e', fillOpacity: 0.18 },
        popup: (f: any) =>
          `${escapeHTML(f.properties?.zone_code || '')} · ${escapeHTML(f.properties?.label || pick(lang, 'Operator zone', 'অপারেটর এলাকা'))} · ` +
          pick(lang, 'unverified reference', 'যাচাই করা হয়নি'),
      });
    } else {
      map.removeLayer('microzones');
    }
  }, [osmWaterways, osmWetlands, realErosion, cegisHotspots, cegis2026, erosionProb, bankRisk, canalFillRisk, pondLoss, adminBoundaries, microzones, activeModule, lang, simple]);

  // River as seen in the open check, in place of the street map's older river
  useEffect(() => {
    mapRef.current?.setObservedWater?.(analysisId ? `/api/v1/analyses/${encodeURIComponent(analysisId)}/observed-water.png` : null);
  }, [analysisId]);

  // Sync analysis GeoJSON + Top-3 Hotspot Callouts
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    hotspotGroupRef.current?.clearLayers();
    if (!analysisGeoJson?.features?.length) {
      ['water-loss', 'new-water', 'detail', 'high-vv'].forEach((k) => map.removeLayer(k));
      return;
    }

    const indexed = {
      ...analysisGeoJson,
      features: analysisGeoJson.features.map((f, idx) => ({
        ...f,
        properties: { ...(f.properties || {}), _cw_idx: idx } as Record<string, any>,
      })),
    };

    const candidatePopup = (feature: any) => {
      const idx = feature.properties?._cw_idx;
      const selectable =
        liveFeatureRole(feature) === 'candidate_parent' &&
        feature.properties?.class === 'possible_water_to_land_change';
      const action =
        selectable && analysisId && Number.isInteger(idx)
          ? `<br><button type="button" class="feature-history-trigger" data-event-analysis-id="${escapeHTML(
            analysisId
          )}" data-event-feature-index="${idx}">${simple ? pick(lang, 'Water over 2 years', '২ বছরে পানি') : pick(lang, 'Plot 24-month spectral history', '২৪ মাসের স্যাটেলাইট ইতিহাস দেখুন')}</button>`
          : '';
      const title = changeClass(lang, feature.properties?.class, 'Change candidate', 'পরিবর্তনের সম্ভাবনা');
      return `<strong>${escapeHTML(title)}</strong><br>` +
        (areaLike(feature.properties?.area_hectares, lang) ? `${pick(lang, 'Size', 'আয়তন')}: ${areaLike(feature.properties.area_hectares, lang)}<br>` : '') +
        `${simple ? pick(lang, 'Seen by satellite. Check on the ground.', 'স্যাটেলাইটে দেখা। মাঠে যাচাই করুন।') : pick(lang, 'Preliminary screen · pending field verification', 'প্রাথমিক বাছাই · মাঠে যাচাই বাকি')}${action}`;
    };

    map.setLayer('water-loss', indexed, {
      zIndex: 60,
      filter: (f: any) => liveFeatureRole(f) === 'candidate_parent' && f.properties?.class === 'possible_water_to_land_change',
      style: { color: '#c93e2e', weight: 1.2, fillColor: '#eb5a46', fillOpacity: 0.42 },
      tooltip: () =>
        activeModule === 'canalwatch'
          ? pick(lang, 'Suspected fill / Water→Land · click for options', 'সন্দেহজনক ভরাট / পানি→স্থল · বিকল্পের জন্য ক্লিক করুন')
          : pick(lang, 'Exposed char / Water→Land · click for options', 'জেগে ওঠা চর / পানি→স্থল · বিকল্পের জন্য ক্লিক করুন'),
      popup: candidatePopup,
    });

    map.setLayer('new-water', indexed, {
      zIndex: 55,
      filter: (f: any) => liveFeatureRole(f) === 'candidate_parent' && f.properties?.class === 'possible_new_water_extent',
      style: { color: '#0e7490', weight: 1.2, fillColor: '#22b8cf', fillOpacity: 0.36 },
      tooltip: () =>
        activeModule === 'canalwatch'
          ? pick(lang, 'New water extent · Land→Water', 'নতুন পানি · স্থল→পানি')
          : pick(lang, 'Land became water (bank or sandbar)', 'মাটি থেকে পানি (তীর বা চর)'),
      popup: candidatePopup,
    });

    map.setLayer('detail', indexed, {
      zIndex: 52,
      filter: (f: any) => liveFeatureRole(f) === 'candidate_subclass',
      style: { color: '#896c35', weight: 1.1, fillColor: '#dfbd66', fillOpacity: 0.24 },
      popup: candidatePopup,
    });

    map.setLayer('high-vv', indexed, {
      zIndex: 50,
      filter: (f: any) => liveFeatureRole(f) === 'proxy_overlay',
      style: { color: '#765b96', weight: 0.9, fillColor: '#9b79ba', fillOpacity: 0.16 },
      popup: (f: any) =>
        `${escapeHTML(changeClass(lang, f.properties?.class, 'High-VV proxy', 'উচ্চ রাডার প্রতিফলন'))} · ` +
        pick(lang, 'not proof of construction', 'নির্মাণের প্রমাণ নয়'),
    });

    // Top-3 largest water-to-land hotspot callout badges
    if (hotspotGroupRef.current) {
      const top3 = indexed.features
        .filter((f) => liveFeatureRole(f) === 'candidate_parent' && f.properties?.class === 'possible_water_to_land_change')
        .map((feature) => {
          const center = featureBboxCenter(feature);
          const props = feature.properties || {};
          const areaHa = Number.isFinite(Number(props.area_hectares))
            ? Number(props.area_hectares)
            : Number.isFinite(Number(props.area_m2))
              ? Number(props.area_m2) / 10000
              : null;
          return { feature, center, areaHa, sortKey: areaHa ?? center?.bboxAreaDeg2 ?? 0 };
        })
        .filter((item) => item.center)
        .sort((a, b) => b.sortKey - a.sortKey)
        .slice(0, 3);

      top3.forEach((item, rank) => {
        const areaStr =
          item.areaHa != null
            ? `${item.areaHa >= 10 ? item.areaHa.toFixed(1) : item.areaHa.toFixed(2)} ha`
            : pick(lang, 'hotspot', 'হটস্পট');
        const areaShown = lang === 'bn' ? bnDigits(areaStr).replace(' ha', ' হেক্টর') : areaStr;
        const at = featureInsidePoint(item.feature) || item.center!;
        hotspotGroupRef.current!.addBadge(
          at.lat,
          at.lng,
          `#${num(lang, rank + 1)} · ${areaShown}`,
          { fillColor: '#c93e2e', textColor: '#ffffff' },
          pick(lang,
            `Top ${rank + 1} water-to-land hotspot (${areaStr}) · click for details`,
            `শীর্ষ ${num(lang, rank + 1)} পানি থেকে স্থল হটস্পট (${areaShown}) · বিস্তারিত দেখতে ক্লিক করুন`),
          candidatePopup(item.feature)
        );
      });
    }
  }, [analysisGeoJson, analysisId, activeModule, lang]);

  // Sync PyTorch U-Net ML probability overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (mlGeoJson?.features?.length) {
      map.setLayer('ml-prob', mlGeoJson, {
        zIndex: 64,
        style: (f: any) => {
          const prob = Number(f.properties?.probability ?? f.properties?.confidence ?? 0.6);
          const fillColor = prob >= 0.75 ? '#7c3aed' : prob >= 0.5 ? '#9333ea' : '#c084fc';
          return { color: '#581c87', weight: 1.1, fillColor, fillOpacity: Math.min(0.55, 0.2 + prob * 0.35) };
        },
        tooltip: (f: any) =>
          `${pick(lang, 'U-Net ML', 'ইউ-নেট মডেল')} · ${changeClass(lang, f.properties?.predicted_class || f.properties?.class, 'change', 'পরিবর্তন')} (${num(lang, Math.round(
            Number(f.properties?.probability ?? 0) * 100
          ))}%)`,
      });
    } else {
      map.removeLayer('ml-prob');
    }
  }, [mlGeoJson, lang]);

  // Sync Field Observation GPS pins + attached geo-tagged photos
  useEffect(() => {
    const g = obsPinGroupRef.current;
    if (!g) return;
    g.clearLayers();
    for (const obs of observations || []) {
      const geom = obs.geometry_json as any;
      if (geom?.type !== 'Point' || !Array.isArray(geom.coordinates) || geom.coordinates.length < 2) continue;
      const [lng, lat] = geom.coordinates;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const photoHtml = obs.photo_path
        ? `<div style="margin-top:6px"><a href="/api/v1/observations/${encodeURIComponent(obs.id)}/photo" target="_blank" rel="noreferrer"><img src="/api/v1/observations/${encodeURIComponent(obs.id)}/photo" alt="Field photo" style="max-width:220px;max-height:140px;border-radius:6px;border:1px solid #cbd5e1;object-fit:cover;display:block"/></a></div>`
        : '';
      const anon = pick(lang, 'Anonymous', 'নাম প্রকাশে অনিচ্ছুক');
      const popup = `<strong>${escapeHTML(obs.reporter || anon)}</strong> · <span style="color:#0e5f4d">${escapeHTML(reportType(lang, obs.category))}</span><br><small>${escapeHTML(reportStatus(lang, obs.status))}</small><br>${escapeHTML(obs.note ?? pick(lang, 'Waiting for an official to check it.', 'কর্মকর্তা এখনো দেখেননি।'))}${photoHtml}`;
      g.addMarker(
        lat,
        lng,
        { radius: 6, color: '#ffffff', weight: 2, fillColor: obs.photo_path ? '#059669' : '#10b981', fillOpacity: 0.95 },
        `${pick(lang, 'Field report', 'মাঠ প্রতিবেদন')} · ${obs.reporter || anon}${obs.photo_path ? pick(lang, ' (📷 Photo)', ' (📷 ছবি)') : ''}`,
        popup
      );
    }
  }, [observations, lang]);

  // Apply layer visibility toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    (Object.keys(visibleLayers) as LayerKey[]).forEach((k) => {
      map.setLayerVisible(k, Boolean(visibleLayers[k]));
    });
  // Re-apply after any layer is (re)built: setLayer replaces the layer, so it must get its visibility again.
  }, [visibleLayers, analysisGeoJson, mlGeoJson, osmWaterways, osmWetlands, realErosion, cegisHotspots, cegis2026,
      erosionProb, bankRisk, canalFillRisk, pondLoss, adminBoundaries, microzones, activeRegion, lang]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => mapRef.current?.zoomIn(),
    pickCenter: () => mapRef.current?.pickCenter?.(),
    zoomOut: () => mapRef.current?.zoomOut(),
    fitBangladesh: (animate = true) => mapRef.current?.fitBangladesh(animate),
    focusPilot: (region) => {
      const target = region || activeRegion;
      if (target && mapRef.current) {
        mapRef.current.setView(
          target.center,
          Number(target.map_zoom) || (target.module === 'canalwatch' ? 14 : 12)
        );
      }
    },
    flyToPoint: (lat, lng, zoom = 15) => {
      mapRef.current?.setView([lat, lng], zoom);
    },
    exportPNG: (filename, title) => mapRef.current?.exportPNG(filename, title),
    searchRegions: (query, limit = 8) => mapRef.current?.searchRegions(query, limit) || [],
    focusRegionResult: (item) => mapRef.current?.focusRegionResult(item),
    invalidateSize: () => mapRef.current?.invalidateSize(),
    drawTransectPoints: (coords, horizons) => {
      const g = transectGroupRef.current;
      if (!g) return;
      g.clearLayers();
      if (coords.length >= 1) {
        g.addMarker(coords[0][1], coords[0][0], { radius: 5, color: '#fff', weight: 2, fillColor: '#0e7490', fillOpacity: 1 }, pick(lang, 'Water-side start', 'পানির দিক'));
      }
      if (coords.length >= 2) {
        g.addPolyline(
          coords.map(([lng, lat]) => [lat, lng]),
          { color: '#d36a4e', weight: 3, dashArray: '7 5' },
          pick(lang, 'Your line across the bank', 'তীরের আড়াআড়ি আপনার রেখা')
        );
        g.addMarker(coords[1][1], coords[1][0], { radius: 5, color: '#fff', weight: 2, fillColor: '#d36a4e', fillOpacity: 1 }, pick(lang, 'Land-side end', 'মাটির দিক'));
      }
      if (Array.isArray(horizons)) {
        horizons.forEach((h) => {
          if (Array.isArray(h.predicted_coordinate_wgs84) && h.predicted_coordinate_wgs84.length === 2) {
            g.addBadge(
              h.predicted_coordinate_wgs84[1],
              h.predicted_coordinate_wgs84[0],
              `${localise(h.horizon_label)}: ${localise(`${Number(h.predicted_shift_m).toFixed(0)} m`)}`,
              { fillColor: '#7c3aed', textColor: '#ffffff' },
              pick(lang,
                `${h.horizon_label} forecast: ${Number(h.predicted_shift_m).toFixed(1)} m (${Number(h.lower_m).toFixed(1)} to ${Number(h.upper_m).toFixed(1)} m)`,
                `${localise(h.horizon_label)} পূর্বাভাস: ${num(lang, Number(h.predicted_shift_m).toFixed(1))} মি (${num(lang, Number(h.lower_m).toFixed(1))} থেকে ${num(lang, Number(h.upper_m).toFixed(1))} মি)`)
            );
          }
        });
      }
    },
    drawOsmScenario: (coord, result) => {
      const g = scenarioGroupRef.current;
      if (!g) return;
      g.clearLayers();
      if (coord) {
        g.addMarker(coord[1], coord[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#b94c54', fillOpacity: 1 }, pick(lang, 'Imagined blockage', 'কল্পিত বাধা'));
      }
      const seg = result?.nearest_mapped_segment?.coordinates_wgs84;
      if (Array.isArray(seg) && seg.length === 2) {
        g.addPolyline(
          seg.map(([lng, lat]: [number, number]) => [lat, lng]),
          { color: '#a84158', weight: 5, opacity: 0.95 },
          pick(lang, 'Canal part cut off in this test', 'এই পরীক্ষায় বন্ধ ধরা খালের অংশ')
        );
      }
    },
    drawMicrozoneVertices: (vertices) => {
      const g = microzoneDrawRef.current;
      if (!g) return;
      g.clearLayers();
      vertices.forEach(([lng, lat], i) => {
        g.addMarker(lat, lng, { radius: 5, color: '#fff', weight: 2, fillColor: '#0e5f4d', fillOpacity: 1 }, pick(lang, `Vertex ${i + 1}`, `বিন্দু ${num(lang, i + 1)}`));
      });
      if (vertices.length >= 3) {
        g.addPolygon(
          vertices.map(([lng, lat]) => [lat, lng]),
          { color: '#0e5f4d', weight: 2, fillColor: '#0e5f4d', fillOpacity: 0.18, dashArray: '4 4' }
        );
      } else if (vertices.length === 2) {
        g.addPolyline(
          vertices.map(([lng, lat]) => [lat, lng]),
          { color: '#0e5f4d', weight: 2, dashArray: '4 4' }
        );
      }
    },
    drawScanAnywhereBox: (bbox, center, label) => {
      const g = scanBoxGroupRef.current;
      if (!g) return;
      g.clearLayers();
      if (!bbox) return;
      const [west, south, east, north] = bbox;
      g.addRectangle(
        [
          [south, west],
          [north, east],
        ],
        { color: '#059669', weight: 2.5, fillColor: '#10b981', fillOpacity: 0.14, dashArray: '6 4' },
        label || 'Selected Nationwide AI Scan AOI'
      );
      if (center) {
        g.addMarker(
          center[0],
          center[1],
          { radius: 6, color: '#ffffff', weight: 2.2, fillColor: '#059669', fillOpacity: 1 },
          label || pick(lang, 'Scan center', 'দেখার কেন্দ্র')
        );
      }
    },
  }));

  return <div ref={containerRef} className="w-full h-full" />;
});
