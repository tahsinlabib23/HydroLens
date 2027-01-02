import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, rawReason } from '../api/client';
import { waitForJob, StoppedWaiting } from '../api/jobs';
import type { RegionItem } from '../types/canalwatch';
import { rememberScan } from './myScans.ts';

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

/** A running check, kept for the life of the tab: a reload of the page goes on waiting for it. */
interface Started {
  jobId: string;
  analysisId: string | null;
  region: RegionItem | null;
  spot: ScanAnywhereTarget;
}
const KEPT = 'hydrolens_scan_job';
const keep = (job: Started | null) => {
  try {
    if (job) sessionStorage.setItem(KEPT, JSON.stringify(job));
    else sessionStorage.removeItem(KEPT);
  } catch {
    /* storage is switched off: the place itself is remembered by myScans when that works */
  }
};
const kept = (): Started | null => {
  try {
    const job = JSON.parse(sessionStorage.getItem(KEPT) || 'null');
    return job?.jobId && job.spot ? job : null;
  } catch {
    return null;
  }
};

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

  const inspectSpot = useCallback(async (lat: number, lon: number, radiusKm: number) => {
    const turn = ++asked.current;
    setScanLooking(true);
    setScanError(null);
    try {
      const found = await api.inspectAnywhere(lat, lon, radiusKm);
      if (turn === asked.current) setScanTarget(found);
    } catch (error) {
      if (turn !== asked.current) return;
      // what the card showed was about another spot or size, and must not be started from here
      setScanTarget(null);
      setScanError(problemOf(error, null));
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

  const follow = useCallback(async ({ jobId, analysisId: expected, region, spot }: Started) => {
    const stop = (waiting.current = new AbortController());
    setScanJob({ percent: 0, message: '', spot });
    try {
      const job = await waitForJob(jobId, {
        signal: stop.signal,
        onProgress: (j) => setScanJob({ percent: j.progress ?? 0, message: j.message || '', spot }),
      });
      keep(null);
      const analysisId = job.result_json?.analysis_id || expected;
      const regionId = region?.id || job.result_json?.region_id;
      const elsewhere = onCard.current !== spot; // also when the card was closed
      if (!elsewhere) setScanTarget(null);
      if (regionId && analysisId) onFinishedRef.current({ regionId, analysisId, region, elsewhere });
      setScanJob(null);
    } catch (error) {
      if (error instanceof StoppedWaiting) return; // the page is closing: a reload takes it up again
      keep(null);
      setScanError(problemOf(error, spot));
      setScanJob(null);
    }
  }, []);

  // a check that was running when the page was loaded again
  useEffect(() => {
    const job = kept();
    if (job) void follow(job);
    return () => waiting.current?.abort();
  }, [follow]);

  const sending = useRef(false);
  const launchScan = useCallback(async () => {
    if (!scanTarget || scanJob || sending.current) return;
    const spot = scanTarget;
    sending.current = true;
    setScanError(null);
    setScanJob({ percent: 0, message: '', spot });
    try {
      const started = await api.launchAnywhereScan({ lat: spot.lat, lon: spot.lon, radius_km: spot.radius_km, mode: scanMode, run_unet: true });
      // asked again by its id: that answer also says who may see the place
      const region: RegionItem | null = started.region ? await api.getRegion(started.region.id).catch(() => started.region) : null;
      // the public list leaves a new place out, so from here on only this browser knows where to find it
      if (region?.aoi_source === 'visitor_scan') rememberScan(region.id);
      const job: Started = { jobId: started.job_id, analysisId: started.analysis_id ?? null, region, spot };
      keep(job);
      void follow(job);
    } catch (error) {
      setScanError(problemOf(error, spot));
      setScanJob(null);
    } finally {
      sending.current = false;
    }
  }, [scanTarget, scanMode, scanJob, follow]);

  return { scanTarget, scanRadiusKm, scanMode, setScanMode, scanLooking, scanJob, scanRunning: scanJob !== null, scanError, inspectSpot, changeScanRadius, launchScan, clearScan };
}
