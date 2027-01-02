import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, rawReason } from '../api/client';
import { waitForJob, StoppedWaiting } from '../api/jobs';
import type { RegionItem } from '../types/canalwatch';

export type ScanMode = 'fusion' | 'sar' | 'optical';

/** What the server knows about a clicked spot (GET /api/v1/anywhere/inspect). */
export interface ScanAnywhereTarget {
  lat: number;
  lon: number;
  radius_km: number;
  bbox: [number, number, number, number];
  upazila: string;
  primary_waterway: string | null;
  waterways: Array<{ name: string; name_bn?: string; type: string; length_km?: number; area_km2?: number }>;
  inferred_module: 'charlife' | 'canalwatch';
  suggested_label: string;
  suggested_label_bn?: string | null;
  upazila_bn?: string | null;
  exposure: any;
}

export interface FinishedScan {
  regionId: string;
  analysisId: string;
  region: RegionItem | null;
  /** the user is already looking at another spot */
  elsewhere: boolean;
}

export interface ScanJob {
  percent: number;
  /** the server's own words; the card says them in plain ones */
  message: string;
  spot: ScanAnywhereTarget;
}

export interface ScanProblem {
  text: string;
  code: string;
  /** the spot whose check failed; null when a spot could not be looked up */
  spot: ScanAnywhereTarget | null;
}

const problemOf = (error: unknown, spot: ScanAnywhereTarget | null): ScanProblem => ({
  text: rawReason(error),
  code: error instanceof ApiError ? error.code : '',
  spot,
});

/** Scan Anywhere: look up a clicked spot, then have the server compare satellite images of it. */
export function useScanAnywhere(onFinished: (scan: FinishedScan) => void) {
  const [scanTarget, setScanTarget] = useState<ScanAnywhereTarget | null>(null);
  const [scanRadiusKm, setScanRadiusKm] = useState(2.5);
  const [scanMode, setScanMode] = useState<ScanMode>('fusion');
  const [scanLooking, setScanLooking] = useState(false);
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);
  const [scanError, setScanError] = useState<ScanProblem | null>(null);
  const onCard = useRef(scanTarget);
  onCard.current = scanTarget;
  const asked = useRef(0);
  const waiting = useRef<AbortController | null>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  useEffect(() => () => waiting.current?.abort(), []);

  const inspectSpot = useCallback(async (lat: number, lon: number, radiusKm: number) => {
    const turn = ++asked.current;
    setScanLooking(true);
    setScanError(null);
    try {
      const found = await api.inspectAnywhere(lat, lon, radiusKm);
      if (turn === asked.current) setScanTarget(found);
    } catch (error) {
      if (turn === asked.current) setScanError(problemOf(error, null));
    } finally {
      if (turn === asked.current) setScanLooking(false);
    }
  }, []);

  const changeScanRadius = useCallback(
    (km: number) => {
      setScanRadiusKm(km);
      if (scanTarget) void inspectSpot(scanTarget.lat, scanTarget.lon, km);
    },
    [scanTarget, inspectSpot],
  );

  const clearScan = useCallback(() => {
    asked.current += 1; // a late answer about the spot is ignored; a running check goes on
    setScanTarget(null);
    setScanError(null);
    setScanLooking(false);
  }, []);

  const launchScan = useCallback(async () => {
    if (!scanTarget || scanJob) return;
    const spot = scanTarget;
    const stop = (waiting.current = new AbortController());
    setScanError(null);
    setScanJob({ percent: 0, message: '', spot });
    try {
      const started = await api.launchAnywhereScan({ lat: spot.lat, lon: spot.lon, radius_km: scanRadiusKm, mode: scanMode, run_unet: true });
      // asked again by its id: that answer also says who may see the place
      const region: RegionItem | null = started.region ? await api.getRegion(started.region.id).catch(() => started.region) : null;
      const job = await waitForJob(started.job_id, {
        signal: stop.signal,
        onProgress: (j) => setScanJob({ percent: j.progress ?? 0, message: j.message || '', spot }),
      });
      const analysisId = job.result_json?.analysis_id || started.analysis_id;
      const regionId = region?.id || job.result_json?.region_id;
      const elsewhere = onCard.current !== null && onCard.current !== spot;
      if (!elsewhere) setScanTarget(null);
      if (regionId && analysisId) onFinishedRef.current({ regionId, analysisId, region, elsewhere });
    } catch (error) {
      if (!(error instanceof StoppedWaiting)) setScanError(problemOf(error, spot));
    } finally {
      setScanJob(null);
    }
  }, [scanTarget, scanRadiusKm, scanMode, scanJob]);

  return { scanTarget, scanRadiusKm, scanMode, setScanMode, scanLooking, scanJob, scanRunning: scanJob !== null, scanError, inspectSpot, changeScanRadius, launchScan, clearScan };
}
