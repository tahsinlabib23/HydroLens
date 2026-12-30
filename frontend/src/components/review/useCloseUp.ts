import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { loadRaster, RasterFailed, type RasterPictures } from '../compare/rasterPictures';

export type CloseUp =
  | { state: 'idle' }
  | { state: 'loading'; percent: number | null }
  | { state: 'ready'; pictures: RasterPictures }
  | { state: 'failed'; missing: boolean };

/** The last one stays: switching back to it must not download tens of megabytes again. */
let kept: { id: string; pictures: RasterPictures } | null = null;

/** The sharp picture of the place, made from the measurements that the check itself used. A large file, fetched only on request. */
export function useCloseUp(checkId: string | null, wanted: boolean, tries: number): CloseUp {
  const [now, setNow] = useState<{ id: string; of: CloseUp } | null>(null);
  useEffect(() => {
    if (!checkId || !wanted) return;
    if (kept?.id === checkId) {
      setNow({ id: checkId, of: { state: 'ready', pictures: kept.pictures } });
      return;
    }
    const stop = new AbortController();
    setNow({ id: checkId, of: { state: 'loading', percent: 0 } });
    loadRaster(api.fileUrl.analysisRaster(checkId), stop.signal, (step) => {
      if (stop.signal.aborted) return;
      setNow({ id: checkId, of: { state: 'loading', percent: step === 'painting' ? 100 : step.total ? Math.round((step.bytes / step.total) * 100) : null } });
    }).then(
      (pictures) => {
        if (stop.signal.aborted) return;
        kept = { id: checkId, pictures };
        setNow({ id: checkId, of: { state: 'ready', pictures } });
      },
      (error) => {
        if (!stop.signal.aborted) setNow({ id: checkId, of: { state: 'failed', missing: error instanceof RasterFailed && error.status === 404 } });
      },
    );
    return () => stop.abort();
  }, [checkId, wanted, tries]);
  return now && now.id === checkId ? now.of : { state: 'idle' };
}
