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
import { escapeHTML, featureBboxCenter, liveFeatureRole } from '../../utils/format';
import { bankRiskReasonsHTML } from './bankRiskReasons.ts';


const bnDigits = (t: string) => t.replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);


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
  hydroRivers: GeoJSON.FeatureCollection | null;
  hydroBasins: GeoJSON.FeatureCollection | null;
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
    hydroRivers,
    hydroBasins,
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

  const onPilotSelectRef = useRef(onPilotSelect);
  onPilotSelectRef.current = onPilotSelect;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const onCandidateHistoryRef = useRef(onCandidateHistoryClick);
  onCandidateHistoryRef.current = onCandidateHistoryClick;

  // Initialize CanalWatchMap once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current || !window.CanalWatchMap) return;
    const map = new window.CanalWatchMap(el, {
      center: [23.75, 90.35],
      zoom: 6.9,
      onPilotSelect: (pilot) => onPilotSelectRef.current(pilot),
    });
    mapRef.current = map;
    map.setLanguage?.(lang);

    let labelsCancelled = false;
    import('../../api/client')
      .then(({ api }) => api.getPlaceLabels())
      .then((data) => {
        if (!labelsCancelled && data) map.setPlaceLabels?.(data);
      })
      .catch(() => {});
    hotspotGroupRef.current = map.createDrawGroup('hotspot-badges', 88);
    transectGroupRef.current = map.createDrawGroup('bank-transect', 95);
    scenarioGroupRef.current = map.createDrawGroup('osm-scenario', 96);
    microzoneDrawRef.current = map.createDrawGroup('microzone-draw', 97);
    obsPinGroupRef.current = map.createDrawGroup('field-observations', 92);
    scanBoxGroupRef.current = map.createDrawGroup('scan-anywhere', 98);

    const handleClick = (evt: { latlng: { lat: number; lng: number } }) => {
      if (onMapClickRef.current) {
        onMapClickRef.current([Number(evt.latlng.lng.toFixed(7)), Number(evt.latlng.lat.toFixed(7))]);
      }
    };
    map.on('click', handleClick);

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
      map.fitBangladesh(false);
    }, 100);

    return () => {
      labelsCancelled = true;
      window.clearTimeout(t);
      el.removeEventListener('click', handleDomClick);
      map.off('click', handleClick);
    };
  }, []);

  // Sync map label language (en / bn)
  useEffect(() => {
    mapRef.current?.setLanguage?.(lang);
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
        popup: () => escapeHTML(activeRegion.aoi_notice || 'Approximate pilot review area; not a legal boundary.'),
      });
    } else {
      map.removeLayer('aoi');
    }
  }, [regions, activeRegion]);

  // Sync camera mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (mapViewMode === 'bangladesh') {
      // a searched place stays in view; otherwise show the whole country
      if (viewedPlace) map.focusRegionResult(viewedPlace);
      else map.fitBangladesh(true);
    } else if (activeRegion) {
      map.setView(
        activeRegion.center,
        Number(activeRegion.map_zoom) || (activeRegion.module === 'canalwatch' ? 14 : 12)
      );
    }
  }, [mapViewMode, activeRegion, viewedPlace]);

  // Sync reference layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (osmWaterways?.features?.length) {
      map.setLayer('osm-waterways', osmWaterways, {
        zIndex: 35,
        style: (feature: any) => {
          const kind = String(feature.properties?.waterway || '').toLowerCase();
          if (kind === 'river') return { color: '#1b7a94', weight: 3.4, opacity: 0.95, casingColor: '#c3e5ec', casingWeight: 3.0 };
          if (kind === 'canal' || kind === 'drain') return { color: '#188ea3', weight: 2.6, opacity: 0.95, casingColor: '#d4eef2', casingWeight: 2.2 };
          return { color: '#2b99a8', weight: 2.0, opacity: 0.9, casingColor: '#d9eff2', casingWeight: 1.6 };
        },
        tooltip: (f: any) => f.properties?.name_en || f.properties?.name || `${f.properties?.waterway || 'Canal'} channel`,
        popup: (f: any) =>
          `${escapeHTML(f.properties?.name || f.properties?.name_en || f.properties?.waterway || 'Waterway')}<br>Contributor-mapped OSM channel · not a legal boundary`,
      });
    } else {
      map.removeLayer('osm-waterways');
    }

    if (osmWetlands?.features?.length) {
      map.setLayer('osm-wetlands', osmWetlands, {
        zIndex: 28,
        style: { color: '#267885', weight: 2.2, opacity: 0.95, fillColor: '#69b8bf', fillOpacity: 0.22, dashArray: '6 3' },
        tooltip: (f: any) => f.properties?.name_en || f.properties?.name || 'Mapped wetland',
        popup: (f: any) => `${escapeHTML(f.properties?.name_en || f.properties?.name || 'Mapped wetland')} · OSM context`,
      });
    } else {
      map.removeLayer('osm-wetlands');
    }

    if (hydroRivers?.features?.length) {
      map.setLayer('hydrorivers', hydroRivers, {
        zIndex: 32,
        style: (f: any) => {
          const order = Number(f.properties?.ORD_STRA || 4);
          const weight = order >= 8 ? 4.8 : order >= 7 ? 3.8 : order >= 6 ? 3.0 : 2.2;
          return { color: '#257690', weight, opacity: 0.88, casingColor: '#b9dce3', casingWeight: 3.2 };
        },
        tooltip: (f: any) => `HydroRIVERS reach ${f.properties?.HYRIV_ID || ''}`,
      });
    } else {
      map.removeLayer('hydrorivers');
    }

    if (hydroBasins?.features?.length) {
      map.setLayer('hydrobasins', hydroBasins, {
        zIndex: 12,
        style: { color: '#566d89', weight: 1.2, opacity: 0.8, fillColor: '#8aa1bd', fillOpacity: 0.045, dashArray: '4 3' },
      });
    } else {
      map.removeLayer('hydrobasins');
    }

    if (realErosion?.features?.length) {
      const rateColor = (r: number) => (r >= 30 ? '#a50026' : r >= 15 ? '#f46d43' : r >= 5 ? '#fdae61' : '#2c7bb6');
      map.setLayer('real-erosion', realErosion, {
        zIndex: 34,
        style: (f: any) => {
          const r = Number(f.properties?.erosion_m_per_yr ?? 0);
          return { color: rateColor(r), weight: r >= 15 ? 5 : 3.6, opacity: 0.95, casingColor: '#ffffff', casingWeight: 2 };
        },
        tooltip: (f: any) =>
          `${f.properties?.river || 'River reach'} · erosion ${Number(f.properties?.erosion_m_per_yr ?? 0).toFixed(1)} m/yr`,
        popup: (f: any) => {
          const p = f.properties || {};
          const n = (v: any) => (v == null ? '—' : `${Number(v).toFixed(1)} m/yr`);
          return `<strong>${escapeHTML(p.river || 'River reach')}</strong> · REAL reach ${escapeHTML(String(p.reach_id || ''))}<br>` +
            `Bank erosion: <strong>${n(p.erosion_m_per_yr)}</strong> · accretion: ${n(p.accretion_m_per_yr)}<br>` +
            `Mean 2000–2019 from Landsat; width ${p.width_m == null ? '—' : Math.round(Number(p.width_m)) + ' m'}<br>` +
            `<small>${escapeHTML(p.source || 'REAL, Langhorst & Pavelsky 2022, CC BY 4.0')} · screening only</small>`;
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
        tooltip: (f: any) => `${f.properties?.reach || 'River reach'} · ${Math.round((f.properties?.prob_low ?? 0) * 100)}–${Math.round((f.properties?.prob_high ?? 1) * 100)}% chance of erosion by ${f.properties?.forecast_year || 'next year'}`,
        popup: (f: any) =>
          `<strong>${escapeHTML(f.properties?.reach || 'River reach')}</strong><br>` +
          `Chance this land is river by the ${escapeHTML(String(f.properties?.forecast_year || ''))} post-monsoon: ` +
          `<strong>${Math.round((f.properties?.prob_low ?? 0) * 100)}–${Math.round((f.properties?.prob_high ?? 1) * 100)}%</strong><br>` +
          `<small>From water masks ${escapeHTML(String(f.properties?.based_on_years || ''))} · 2D U-Net, held-out AUC 0.91–0.92 (simple methods 0.80–0.85) · screening only</small>`,
      });
    } else {
      map.removeLayer('erosion-probability');
    }

    if (bankRisk?.features?.length) {
      const riskColor: Record<string, string> = { low: '#16a34a', moderate: '#facc15', high: '#f97316', very_high: '#dc2626' };
      const riskLabel: Record<string, string> = { low: 'Low', moderate: 'Moderate', high: 'High', very_high: 'Very high' };
      map.setLayer('bank-risk', bankRisk, {
        zIndex: 36,
        style: (f: any) => ({
          color: riskColor[f.properties?.level] || '#94a3b8',
          weight: f.properties?.level === 'very_high' ? 6 : f.properties?.level === 'high' ? 5 : 4,
          opacity: 0.95,
          lineCap: 'round',
          dashArray: f.properties?.kind === 'char' ? '6 6' : undefined,
        }),
        tooltip: (f: any) =>
          `${f.properties?.reach || 'River bank'}${f.properties?.kind === 'char' ? ' · char edge' : ''} · ${f.properties?.p_retreat_gt50m_pct ?? '?'}% chance of >50 m retreat next year`,
        popup: (f: any) => {
          const p = f.properties || {};
          return (
            `<strong>${escapeHTML(p.reach || 'River bank')} · ${escapeHTML(p.kind === 'char' ? 'char edge' : `${p.bank || ''} bank`)}</strong>` +
            `${p.braided ? ' <small>(braided: several channels, wider band)</small>' : ''}<br>` +
            (p.stopped ? `<span style="color:#047857">Bank has stayed within ${Math.round(p.recent_span_m)} m for 4 years (protected or stable), so its old movement counts for less.</span><br>` : '') +
            (p.osm_protection_m != null ? `<small>Mapped protection work (OSM groyne / revetment / hard point) ${p.osm_protection_m} m away.</small><br>` : '') +
            `Inspection priority: <strong>${escapeHTML(riskLabel[p.level] || p.level)}</strong> · verify on site<br>` +
            bankRiskReasonsHTML(p, lang) +
            `In the screening area: <strong>${p.buildings_in_band}</strong> buildings, ~${p.residents_in_band} residents, ${p.schools_in_band} schools<br>` +
            `<small>Largest retreat in last 3 years: ${p.max_3yr_retreat_m} m · U-Net: ${Math.round((p.unet_strip_probability ?? 0) * 100)}% · last image ${p.last_year} · held-out AUC ${p.river === 'teesta' ? '0.70 (weak)' : '0.82'} · screening only</small>`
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
        tooltip: (f: any) =>
          `12-mo water-shrink risk: ${f.properties?.mean_loss_prob_pct ?? '—'}% (${f.properties?.dominant_threat === 'vegetation_choking' ? 'more plants' : 'drier / bare'})`,
        popup: (f: any) =>
          `<strong>12-mo Canal Water-Shrink Hotspot</strong><br>` +
          `Total risk: <strong>${f.properties?.mean_loss_prob_pct ?? '—'}%</strong> ` +
          `(Drier/bare: ${f.properties?.mean_fill_prob_pct ?? '—'}% · More plants: ${f.properties?.mean_choke_prob_pct ?? '—'}%)<br>` +
          `<em>Predicts less water seen by satellite, not confirmed filling.</em><br>` +
          `Area: ${Math.round(Number(f.properties?.area_m2 || 0))} m² · Model: ${escapeHTML(String(f.properties?.model_active || 'gbdt'))}`,
      });
    } else {
      map.removeLayer('canal-fill-risk');
    }

    if (pondLoss?.features?.length) {
      map.setLayer('pond-loss', pondLoss, {
        zIndex: 32,
        style: (f: any) => {
          const s = Number(f.properties?.score_pct || 0);
          const c = s >= 70 ? '#7c3aed' : s >= 50 ? '#a855f7' : '#c084fc';
          return { color: c, weight: 1.5, opacity: 0.95, fillColor: c, fillOpacity: 0.5 };
        },
        tooltip: (f: any) => {
          const bn = lang === 'bn';
          return bn
            ? `পানি হারানো পুকুর/জলাভূমি (যাচাই করুন) · স্কোর ${bnDigits(String(f.properties?.score_pct ?? '—'))}/১০০`
            : `Pond/wetland that lost water (to check) · score ${f.properties?.score_pct ?? '—'}/100`;
        },
        popup: (f: any) => {
          const bn = lang === 'bn';
          const p = f.properties || {};
          // The radar hint only says what the change probably is IF it is real: about 6 in 10 flagged spots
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
          const hint = p.cause_tag ? hints[p.cause_tag] || hints.unclear : null;
          const area = Math.round(Number(p.area_m2 || 0)).toLocaleString();
          const before = escapeHTML(String(p.before || ''));
          const after = escapeHTML(String(p.after || ''));
          if (bn) {
            return (
              `<strong>পানি হারানো পুকুর বা জলাভূমি (যাচাই করুন)</strong><br>` +
              `স্কোর: <strong>${bnDigits(String(p.score_pct ?? '—'))}/১০০</strong> · ${bnDigits(area)} বর্গমিটার<br>` +
              `${bnDigits(before)} এর আগে বছরের বেশির ভাগ সময় পানি ছিল; ${bnDigits(after)} এর পরের বছরে খুব কম পানি ছিল।<br>` +
              (hint ? `${hint.bn}<br>` : '') +
              `<em>এটি প্রমাণ নয়: চিহ্নিত ১০টি জায়গার মধ্যে প্রায় ৪–৫টি সত্যিই ভরাট বা কচুরিপানায় আটকানো পাওয়া গেছে।</em>`
            );
          }
          return (
            `<strong>Pond or wetland that lost water (to check)</strong><br>` +
            `Score: <strong>${p.score_pct ?? '—'}/100</strong> · ${area} m²<br>` +
            `Water most of the year before ${before}; rarely water in the year after ${after}.<br>` +
            (hint ? `${hint.en}<br>` : '') +
            `<em>Not proof: about 4 to 5 in 10 flagged spots turned out to be real filling or plant choking (under 2 in 10 at random).</em>`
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
            ? `সিইজিআইএস ২০২৬ ভাঙন পূর্বাভাস · ${p.upazila} (${p.river})`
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
            ? `<strong>সিইজিআইএস ২০২৬ ভাঙন পূর্বাভাস</strong><br>${escapeHTML(String(p.upazila))}, ${escapeHTML(String(p.district))} · ${escapeHTML(String(p.river))}<br>` +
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
        tooltip: (f: any) => f.properties?.label || 'CEGIS hotspot',
        popup: (f: any) =>
          `<strong>${escapeHTML(f.properties?.label || 'CEGIS hotspot')}</strong><br>` +
          `Predicted by CEGIS for severe erosion (2018/2019 prediction for BWDB).<br>` +
          `<small>${escapeHTML(f.properties?.source || '')} · reference only</small>`,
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
          `${escapeHTML(f.properties?.zone_code || '')} · ${escapeHTML(f.properties?.label || 'Operator zone')} · unverified reference`,
      });
    } else {
      map.removeLayer('microzones');
    }
  }, [osmWaterways, osmWetlands, hydroRivers, hydroBasins, realErosion, cegisHotspots, cegis2026, erosionProb, bankRisk, canalFillRisk, pondLoss, adminBoundaries, microzones, lang]);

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
          )}" data-event-feature-index="${idx}">Plot 24-month spectral history</button>`
          : '';
      return `<strong>${escapeHTML(
        feature.properties?.class || 'Change candidate'
      )}</strong><br>Preliminary screen · pending field verification${action}`;
    };

    map.setLayer('water-loss', indexed, {
      zIndex: 60,
      filter: (f: any) => liveFeatureRole(f) === 'candidate_parent' && f.properties?.class === 'possible_water_to_land_change',
      style: { color: '#c93e2e', weight: 1.2, fillColor: '#eb5a46', fillOpacity: 0.42 },
      tooltip: () =>
        activeModule === 'canalwatch'
          ? 'Suspected fill / Water→Land · click for options'
          : 'Exposed char / Water→Land · click for options',
      popup: candidatePopup,
    });

    map.setLayer('new-water', indexed, {
      zIndex: 55,
      filter: (f: any) => liveFeatureRole(f) === 'candidate_parent' && f.properties?.class === 'possible_new_water_extent',
      style: { color: '#0e7490', weight: 1.2, fillColor: '#22b8cf', fillOpacity: 0.36 },
      tooltip: () =>
        activeModule === 'canalwatch' ? 'New water extent · Land→Water' : 'New water / Bank cut · Land→Water',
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
      popup: (f: any) => `${escapeHTML(f.properties?.class || 'High-VV proxy')} · not proof of construction`,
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
            : 'hotspot';
        hotspotGroupRef.current!.addBadge(
          item.center!.lat,
          item.center!.lng,
          `#${rank + 1} · ${areaStr}`,
          { fillColor: '#c93e2e', textColor: '#ffffff' },
          `Top ${rank + 1} water-to-land hotspot (${areaStr}) · click for details`,
          candidatePopup(item.feature)
        );
      });
    }
  }, [analysisGeoJson, analysisId, activeModule]);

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
          `U-Net ML · ${f.properties?.predicted_class || f.properties?.class || 'change'} (${Math.round(
            Number(f.properties?.probability ?? 0) * 100
          )}%)`,
      });
    } else {
      map.removeLayer('ml-prob');
    }
  }, [mlGeoJson]);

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
      const popup = `<strong>${escapeHTML(obs.reporter || 'Anonymous')}</strong> · <span style="color:#0e5f4d">${escapeHTML(obs.category.replaceAll('_', ' '))}</span><br><small>${escapeHTML(obs.status.replaceAll('_', ' '))}</small><br>${escapeHTML(obs.note)}${photoHtml}`;
      g.addMarker(
        lat,
        lng,
        { radius: 6, color: '#ffffff', weight: 2, fillColor: obs.photo_path ? '#059669' : '#10b981', fillOpacity: 0.95 },
        `Field report · ${obs.reporter || 'Anonymous'}${obs.photo_path ? ' (📷 Photo)' : ''}`,
        popup
      );
    }
  }, [observations]);

  // Apply layer visibility toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    (Object.keys(visibleLayers) as LayerKey[]).forEach((k) => {
      map.setLayerVisible(k, Boolean(visibleLayers[k]));
    });
  }, [visibleLayers, analysisGeoJson, mlGeoJson, osmWaterways, hydroRivers, realErosion, cegisHotspots, cegis2026, erosionProb, bankRisk]);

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
        g.addMarker(coords[0][1], coords[0][0], { radius: 5, color: '#fff', weight: 2, fillColor: '#0e7490', fillOpacity: 1 }, 'Water-side start');
      }
      if (coords.length >= 2) {
        g.addPolyline(
          coords.map(([lng, lat]) => [lat, lng]),
          { color: '#d36a4e', weight: 3, dashArray: '7 5' },
          'Bank-shift transect'
        );
        g.addMarker(coords[1][1], coords[1][0], { radius: 5, color: '#fff', weight: 2, fillColor: '#d36a4e', fillOpacity: 1 }, 'Land-side end');
      }
      if (Array.isArray(horizons)) {
        horizons.forEach((h) => {
          if (Array.isArray(h.predicted_coordinate_wgs84) && h.predicted_coordinate_wgs84.length === 2) {
            g.addBadge(
              h.predicted_coordinate_wgs84[1],
              h.predicted_coordinate_wgs84[0],
              `${h.horizon_label}: ${Number(h.predicted_shift_m).toFixed(0)}m`,
              { fillColor: '#7c3aed', textColor: '#ffffff' },
              `${h.horizon_label} forecast: ${Number(h.predicted_shift_m).toFixed(1)} m (${Number(h.lower_m).toFixed(1)} to ${Number(h.upper_m).toFixed(1)} m)`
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
        g.addMarker(coord[1], coord[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#b94c54', fillOpacity: 1 }, 'Hypothetical obstruction point');
      }
      const seg = result?.nearest_mapped_segment?.coordinates_wgs84;
      if (Array.isArray(seg) && seg.length === 2) {
        g.addPolyline(
          seg.map(([lng, lat]: [number, number]) => [lat, lng]),
          { color: '#a84158', weight: 5, opacity: 0.95 },
          'Hypothetical removed OSM segment'
        );
      }
    },
    drawMicrozoneVertices: (vertices) => {
      const g = microzoneDrawRef.current;
      if (!g) return;
      g.clearLayers();
      vertices.forEach(([lng, lat], i) => {
        g.addMarker(lat, lng, { radius: 5, color: '#fff', weight: 2, fillColor: '#0e5f4d', fillOpacity: 1 }, `Vertex ${i + 1}`);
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
          label || 'Scan center'
        );
      }
    },
  }));

  return <div ref={containerRef} className="w-full h-full" />;
});
