import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import { usePhone } from '../../hooks/useMedia';
import { sizeOf } from '../reports/download.ts';
import type { AnalysisSummary } from '../../types/canalwatch';
import type { Bounds } from './projection.ts';
import { loadRaster, RasterFailed, type Pair, type RasterPictures } from './rasterPictures';
import { canPlace, isRadar, loadPhotos, type Scene } from './scenePhotos';

/**
 * water: made from the water index. radar: from the radar echo. both: water picture and radar picture of the later date.
 * photo: the small previews of the satellite scenes.
 */
export type PictureKind = 'water' | 'radar' | 'both' | 'photo';

/** The sharp pictures come out of one large file. */
export type SharpState =
  | { state: 'none' | 'painting' | 'ready' }
  | { state: 'ask'; bytes: number | null }
  | { state: 'loading'; bytes: number; total: number }
  | { state: 'error'; why: 'missing' | 'unreadable' | 'offline' };

/** The archive takes long to send the small photos, and holds up the sharp picture meanwhile: ask only when that one is slow. */
const SLOW_AFTER = 5000;

interface Sides {
  before: Scene;
  after: Scene;
}

/** What was painted last stays, so that leaving the screen and coming back does not download it again. */
let kept: { id: string; raster?: RasterPictures; photos?: Pair } | null = null;
const keepFor = (id: string) => {
  if (kept?.id !== id) kept = { id };
  return kept;
};

const saveData = () => Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData);

/** The scenes of a check: the pair it is named after, and the radar pair of a check that used both satellites. */
export function scenesOf(check: AnalysisSummary | null): { main: Sides | null; radar: Sides | null } {
  const { before, after } = check ?? {};
  if (!before?.id || !after?.id || !before.collection || !after.collection) return { main: null, radar: null };
  const main = { before, after } as Sides;
  if (isRadar(before) && isRadar(after)) return { main, radar: main };
  const extra = check as any;
  const first = extra.radar_scenes?.reference ?? extra.sar_before;
  const second = extra.radar_scenes?.comparison ?? extra.sar_after;
  return { main, radar: first?.id && second?.id ? { before: first, after: second } : null };
}

export function usePictures({ check, regionId, place, on }: { check: AnalysisSummary | null; regionId: string; place: Bounds | null; on: boolean }) {
  const phone = usePhone();
  const { main, radar } = useMemo(() => scenesOf(check), [check]);
  const id = main ? check!.id : null;
  const optical = Boolean(main && !isRadar(main.before) && !isRadar(main.after));

  const [wanted, setWanted] = useState<PictureKind | null>(null);
  // the small photos are a second look at one check: the next one opens with its sharp picture again
  useEffect(() => setWanted((now) => (now === 'photo' ? null : now)), [id]);
  const [agreed, setAgreed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [photoTries, setPhotoTries] = useState(0);
  const [raster, setRaster] = useState<{ id: string; pictures: RasterPictures } | null>(null);
  const [photos, setPhotos] = useState<{ id: string; pair: Pair } | null>(null);
  const [halfLost, setHalfLost] = useState<string | null>(null);
  const [photosFailed, setPhotosFailed] = useState<string | null>(null);
  const [sharp, setSharp] = useState<SharpState>({ state: 'none' });

  const sharpNow = raster?.id === id ? raster!.pictures : null;
  const photosNow = photos?.id === id ? photos!.pair : null;

  const kinds = useMemo<PictureKind[]>(() => {
    const list: PictureKind[] = [];
    const has = (kind: 'water' | 'radar', expected: boolean) => (sharpNow ? Boolean(sharpNow[kind]) : expected);
    if (has('water', optical)) list.push('water');
    if (has('radar', Boolean(radar))) list.push('radar');
    if (list.length === 2) list.push('both');
    if (main && (canPlace(main.before) || canPlace(main.after))) list.push('photo');
    return list;
  }, [sharpNow, optical, radar, main]);
  const kind: PictureKind = wanted && kinds.includes(wanted) ? wanted : kinds[0] ?? 'water';

  const mustAsk = (phone || saveData()) && agreed !== id;
  useEffect(() => {
    if (!id) setSharp({ state: 'none' });
    if (!id || !on) return;
    if (kept?.id === id && kept.raster) {
      setRaster({ id, pictures: kept.raster });
      setSharp({ state: 'ready' });
      return;
    }
    const stop = new AbortController();
    const url = api.fileUrl.analysisRaster(id);
    if (mustAsk) {
      const known = Number((check as any)?.outputs?.raster_bytes) || null;
      setSharp({ state: 'ask', bytes: known });
      // the question can be asked without the size too
      if (!known) void sizeOf(url, stop.signal).then((bytes) => !stop.signal.aborted && setSharp((now) => (now.state === 'ask' ? { state: 'ask', bytes } : now)));
      return () => stop.abort();
    }
    setSharp({ state: 'loading', bytes: 0, total: 0 });
    loadRaster(url, stop.signal, (p) => {
      if (!stop.signal.aborted) setSharp(p === 'painting' ? { state: 'painting' } : { state: 'loading', ...p });
    }).then(
      (pictures) => {
        if (stop.signal.aborted) return;
        keepFor(id).raster = pictures;
        setRaster({ id, pictures });
        setSharp({ state: 'ready' });
      },
      (error) => {
        if (stop.signal.aborted) return;
        const known = error instanceof RasterFailed ? error : null;
        setSharp({ state: 'error', why: known?.status === 404 ? 'missing' : known?.unreadable ? 'unreadable' : 'offline' });
      },
    );
    return () => stop.abort();
  }, [id, on, mustAsk, tries]);

  // the small photos: when they are asked for, and as a first look while the sharp picture is on its way
  const [slow, setSlow] = useState<string | null>(null);
  const waiting = sharp.state === 'loading' || sharp.state === 'painting';
  useEffect(() => {
    if (!id || !waiting) return;
    const timer = window.setTimeout(() => setSlow(id), SLOW_AFTER);
    return () => window.clearTimeout(timer);
  }, [id, waiting]);
  const standIn = !sharpNow && (sharp.state === 'ask' || sharp.state === 'error' || slow === id);
  const needPhotos = Boolean(id && on && place && kinds.includes('photo') && !photosNow && (kind === 'photo' || standIn));
  useEffect(() => {
    if (!needPhotos || !id || !main || !place) return;
    if (kept?.id === id && kept.photos) {
      setPhotos({ id, pair: kept.photos });
      return;
    }
    const stop = new AbortController();
    setPhotosFailed(null);
    loadPhotos(main.before, main.after, regionId, place, stop.signal).then(
      ({ pair, lost }) => {
        if (stop.signal.aborted) return;
        if (!lost) keepFor(id).photos = pair; // one that only failed to arrive is asked for again next time
        setPhotos({ id, pair });
        setHalfLost(lost ? id : null);
      },
      () => {
        if (!stop.signal.aborted) setPhotosFailed(id);
      },
    );
    return () => stop.abort();
    // `main` and `place` belong to `id`; only a new check starts a new request
  }, [needPhotos, id, photoTries]);

  // the photos take several seconds: until they are here the sharp picture stays
  const sharpKind = kind !== 'photo' ? kind : photosNow ? null : kinds.find((k) => k !== 'photo') ?? null;
  const shown: PictureKind = (sharpNow && sharpKind) || 'photo';
  const pair = useMemo<Pair | null>(() => {
    if (shown === 'photo') return photosNow;
    if (shown === 'both') return { before: sharpNow?.water?.after ?? null, after: sharpNow?.radar?.after ?? null };
    return sharpNow?.[shown] ?? null;
  }, [shown, photosNow, sharpNow]);
  const sides = useMemo<Sides | null>(() => {
    if (!main) return null;
    if (shown === 'radar') return radar ?? main;
    if (shown === 'both') return { before: main.after, after: (radar ?? main).after };
    return main;
  }, [shown, main, radar]);

  return {
    kinds,
    /** what the reader chose */
    kind,
    setKind: setWanted,
    /** what is on the screen now: the small photos stand in until the sharp picture is there */
    shown,
    pair,
    /** longitude of a better place for the line than the middle, when one half of the sharp picture is empty */
    line: sharpNow?.line ?? null,
    sides,
    sharp,
    /** without small photos (Landsat) there is nothing to show before the sharp picture */
    photoLost: halfLost === id && id !== null && Boolean(photosNow),
    photos: photosFailed === id && id ? ('failed' as const) : photosNow ? ('ready' as const) : needPhotos ? ('loading' as const) : ('none' as const),
    loadSharp: useCallback(() => setAgreed(id), [id]),
    retrySharp: useCallback(() => setTries((n) => n + 1), []),
    retryPhotos: useCallback(() => {
      setPhotosFailed(null);
      setHalfLost(null);
      setPhotos(null);
      setPhotoTries((n) => n + 1);
    }, []),
  };
}
export type Pictures = ReturnType<typeof usePictures>;
