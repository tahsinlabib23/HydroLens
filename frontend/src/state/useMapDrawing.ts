import { useCallback, useMemo, useState } from 'react';
import type { StageId } from './route.ts';

export type MapDrawMode = 'none' | 'bank-transect' | 'osm-scenario' | 'microzone' | 'scan-anywhere' | 'report-point';
export type LngLat = [number, number];

/** Everything the user has put on the map by hand. The map draws exactly this. */
export interface MapDrawings {
  transect: { coords: LngLat[]; horizons: any[] | null };
  scenario: { coord: LngLat | null; result: any | null };
  microzone: LngLat[];
}

const EMPTY: MapDrawings = { transect: { coords: [], horizons: null }, scenario: { coord: null, result: null }, microzone: [] };

/** About five metres. */
const SAME_SPOT_DEG = 0.00005;

/** Points placed on the map for the tools on other screens (bank line, blocked canal, watch zone, report place). */
export function useMapDrawing() {
  const [drawMode, setDrawMode] = useState<MapDrawMode>('none');
  const [drawings, setDrawings] = useState<MapDrawings>(EMPTY);
  const [reportPoint, setReportPoint] = useState<LngLat | null>(null);
  /** the screen that asked for the drawing, to go back to when it is done */
  const [drawingFor, setDrawingFor] = useState<StageId | null>(null);

  const setTransect = useCallback((coords: LngLat[], horizons: any[] | null = null) => setDrawings((d) => ({ ...d, transect: { coords, horizons } })), []);
  const setScenario = useCallback((coord: LngLat | null, result: any | null = null) => setDrawings((d) => ({ ...d, scenario: { coord, result } })), []);
  const setMicrozone = useCallback((microzone: LngLat[]) => setDrawings((d) => ({ ...d, microzone })), []);

  const beginDrawing = useCallback(
    (mode: MapDrawMode, askedBy: StageId | null) => {
      if (mode === 'bank-transect') setTransect([]);
      if (mode === 'osm-scenario') setScenario(null);
      if (mode === 'microzone') setMicrozone([]);
      setDrawMode(mode);
      setDrawingFor(askedBy);
    },
    [setTransect, setScenario, setMicrozone],
  );
  const endDrawing = useCallback(() => {
    setDrawMode('none');
    setDrawingFor(null);
  }, []);
  /** Another place: what was drawn belongs to the old one. */
  const clearDrawings = useCallback(() => {
    setDrawMode('none');
    setDrawingFor(null);
    setDrawings(EMPTY);
  }, []);

  /** Adds a clicked point to the open drawing. Returns true when that completes it. */
  const addPoint = useCallback(
    (point: LngLat): boolean => {
      // the second press of a double click is no new point
      const last = drawMode === 'bank-transect' ? drawings.transect.coords.at(-1) : drawMode === 'microzone' ? drawings.microzone.at(-1) : undefined;
      if (last && Math.abs(last[0] - point[0]) < SAME_SPOT_DEG && Math.abs(last[1] - point[1]) < SAME_SPOT_DEG) return false;
      if (drawMode === 'bank-transect') {
        const coords = drawings.transect.coords.length >= 2 ? [point] : [...drawings.transect.coords, point];
        setTransect(coords);
        return coords.length === 2;
      }
      if (drawMode === 'osm-scenario') {
        setScenario(point);
        return true;
      }
      if (drawMode === 'report-point') {
        setReportPoint(point);
        return true;
      }
      if (drawMode === 'microzone') setMicrozone([...drawings.microzone, point]);
      return false; // a watch zone has as many corners as the user wants
    },
    [drawMode, drawings, setTransect, setScenario, setMicrozone],
  );
  const undoPoint = useCallback(() => {
    if (drawMode === 'microzone') setMicrozone(drawings.microzone.slice(0, -1));
    if (drawMode === 'bank-transect') setTransect(drawings.transect.coords.slice(0, -1));
  }, [drawMode, drawings, setMicrozone, setTransect]);

  return useMemo(
    () => ({ drawMode, drawingFor, drawings, reportPoint, setReportPoint, beginDrawing, endDrawing, clearDrawings, addPoint, undoPoint, setTransect, setScenario, setMicrozone }),
    [drawMode, drawingFor, drawings, reportPoint, beginDrawing, endDrawing, clearDrawings, addPoint, undoPoint, setTransect, setScenario, setMicrozone],
  );
}
