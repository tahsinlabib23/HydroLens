import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { LayerKey, ModuleId, ObservationItem } from '../types/canalwatch';
import { useUser } from '../utils/session';
import { useRemote, type LoadState, type Remote } from './useRemote';

export const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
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
  'field-reports': true,
  flow: true,
  places: true,
};

type Shapes = GeoJSON.FeatureCollection;

/** A layer of the whole country: read once, the first time it is switched on. */
function useCountryLayer<T>(name: LayerKey, visible: Record<LayerKey, boolean>, load: () => Promise<T>): Remote<T> {
  const [wanted, setWanted] = useState(false);
  const on = visible[name];
  const layer = useRemote<T>(wanted ? name : null, load);
  useEffect(() => {
    if (on) setWanted(true);
  }, [on]);
  useRetry(on, layer);
  return layer;
}

/** Switching a layer off and on again after a failure is a natural way to try once more. */
function useRetry(on: boolean, { state, reload }: Remote<any>) {
  useEffect(() => {
    if (on && state === 'error') reload();
  }, [on]);
}

/** What is drawn on the map for the open place, which layers are switched on, and whether each one has arrived. */
export function useMapLayers(regionId: string | null, module: ModuleId) {
  const [visibleLayers, setVisibleLayers] = useState<Record<LayerKey, boolean>>(DEFAULT_LAYERS);
  const showLayer = useCallback((key: LayerKey, on: boolean) => {
    setVisibleLayers((now) => (now[key] === on ? now : { ...now, [key]: on }));
  }, []);
  const toggleLayer = useCallback((key: LayerKey) => setVisibleLayers((now) => ({ ...now, [key]: !now[key] })), []);

  // ---- of the open place
  const osmWaterways = useRemote<Shapes>(regionId, () => api.getOsmWaterwaysGeoJson(regionId!));
  const osmWetlands = useRemote<Shapes>(regionId, () => api.getOsmWetlandsGeoJson(regionId!));
  const adminBoundaries = useRemote<any>(regionId, () => api.getAdminBoundariesGeoJson(regionId!));
  const microzones = useRemote<Shapes>(regionId, () => api.getMicrozonesGeoJson(regionId!));
  // officials get names, notes and photos that others must not see: another login is another question
  const userId = useUser()?.id ?? 'visitor';
  const observations = useRemote<ObservationItem[]>(regionId && `${regionId}:${userId}`, () => api.getObservations(regionId!, 200));
  useRetry(visibleLayers['osm-waterways'], osmWaterways);
  useRetry(visibleLayers['osm-wetlands'], osmWetlands);
  useRetry(visibleLayers['admin-boundaries'], adminBoundaries);
  useRetry(visibleLayers.microzones, microzones);
  useRetry(visibleLayers['field-reports'], observations);

  // ---- canal places only
  const canalPlace = module === 'canalwatch' ? regionId : null;
  const canalFill = useRemote<any>(visibleLayers['canal-fill-risk'] ? canalPlace : null, () => api.getCanalFillForecast(canalPlace!));
  const pondLoss = useRemote<any>(visibleLayers['pond-loss'] ? canalPlace : null, () => api.getPondLoss(canalPlace!));

  // ---- the whole country
  const realErosion = useCountryLayer<Shapes>('real-erosion', visibleLayers, api.getRealErosionGeoJson);
  const cegisHotspots = useCountryLayer<Shapes>('cegis-hotspots', visibleLayers, api.getCegisHotspotsGeoJson);
  const cegis2026 = useCountryLayer<any>('cegis-2026', visibleLayers, api.getCegis2026GeoJson);
  const erosionProb = useCountryLayer<Shapes>('erosion-probability', visibleLayers, api.getErosionProbabilityGeoJson);
  const bankRisk = useCountryLayer<Shapes>('bank-risk', visibleLayers, api.getBankRiskGeoJson);

  /** For the layer list: has this layer arrived, is it still coming, or does this server not have it? */
  const layerState: Partial<Record<LayerKey, LoadState>> = useMemo(
    () => ({
      'osm-waterways': osmWaterways.state,
      'osm-wetlands': osmWetlands.state,
      'admin-boundaries': adminBoundaries.state,
      microzones: microzones.state,
      'field-reports': observations.state,
      'canal-fill-risk': canalFill.state,
      'pond-loss': pondLoss.state,
      'real-erosion': realErosion.state,
      'cegis-hotspots': cegisHotspots.state,
      'cegis-2026': cegis2026.state,
      'erosion-probability': erosionProb.state,
      'bank-risk': bankRisk.state,
    }),
    [osmWaterways.state, osmWetlands.state, adminBoundaries.state, microzones.state, observations.state, canalFill.state, pondLoss.state,
      realErosion.state, cegisHotspots.state, cegis2026.state, erosionProb.state, bankRisk.state],
  );

  return {
    visibleLayers,
    toggleLayer,
    showLayer,
    layerState,
    osmWaterways: osmWaterways.data,
    osmWetlands: osmWetlands.data,
    adminBoundaries: adminBoundaries.data,
    microzones: microzones.data,
    reloadMicrozones: microzones.reload,
    observations: observations.data || NO_REPORTS,
    observationsState: observations.state,
    observationsMessage: observations.message,
    reloadObservations: observations.reload,
    canalFillRisk: (canalFill.data?.forward_risk_hotspots_geojson ?? null) as Shapes | null,
    /** the whole answer of the 12-month canal forecast, with its numbers and limits */
    canalFillForecast: canalFill.data,
    pondLoss: pondLoss.data,
    realErosion: realErosion.data,
    cegisHotspots: cegisHotspots.data,
    cegis2026: cegis2026.data,
    erosionProb: erosionProb.data,
    bankRisk: bankRisk.data,
  };
}

const NO_REPORTS: ObservationItem[] = [];
