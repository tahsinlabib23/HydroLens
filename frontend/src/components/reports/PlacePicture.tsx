import { useEffect, useMemo, useRef, useState } from 'react';
import type { RegionItem } from '../../types/canalwatch';
import { drawSatellite } from '../map/satelliteFile';
import { drawMarks } from '../review/markCanvas';
import { boundsOf, middleOf, scaleBar, viewOf } from '../review/placeView.ts';

interface PlacePictureProps {
  region: RegionItem;
  /** the marked areas of the open check, or null while there are none */
  shapes: GeoJSON.FeatureCollection | null;
  /** width by height */
  aspect: number;
  /** dots from side to side */
  dots: number;
  /** size of the patterns; larger for a picture that is shown small */
  pen: number;
  alt: string;
  scaleWords: (km: number) => string;
  /** the picture is as complete as it will be; `ok` is false when this installation has no satellite file */
  onDrawn?: (picture: HTMLCanvasElement, ok: boolean) => void;
  className?: string;
}

/** The whole place from above with the marked areas of one check on it, drawn from our own satellite file. */
export function PlacePicture({ region, shapes, aspect, dots, pen, alt, scaleWords, onDrawn, className = '' }: PlacePictureProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ground, setGround] = useState<{ of: string; picture: HTMLCanvasElement; ok: boolean } | null>(null);
  const [lat, lon] = region.center;
  const bounds = useMemo(() => boundsOf(region.geometry_json) ?? ([lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05] as [number, number, number, number]), [region.id]);
  const view = useMemo(() => viewOf(bounds, aspect), [bounds, aspect]);
  const height = Math.round(dots / aspect);
  const told = useRef(onDrawn);
  told.current = onDrawn;

  useEffect(() => {
    const stop = new AbortController();
    const picture = document.createElement('canvas');
    picture.width = dots;
    picture.height = height;
    const { centre, metres } = middleOf(view);
    const done = (ok: boolean) => !stop.signal.aborted && setGround({ of: region.id, picture, ok });
    drawSatellite(picture, centre, metres, stop.signal).then(done, () => done(false));
    return () => stop.abort();
  }, [region.id, view, dots, height]);

  const here = ground?.of === region.id ? ground : null;
  useEffect(() => {
    const paper = canvas.current;
    if (!paper || !here) return;
    const ctx = paper.getContext('2d')!;
    // the marks have a canvas of their own, because drawing them wipes it first
    const marks = document.createElement('canvas');
    marks.width = paper.width;
    marks.height = paper.height;
    drawMarks(marks, shapes, view, pen);
    ctx.clearRect(0, 0, paper.width, paper.height);
    ctx.drawImage(here.picture, 0, 0);
    ctx.drawImage(marks, 0, 0);
    told.current?.(paper, here.ok);
  }, [here, shapes, view, pen]);

  const bar = scaleBar(view, lat);
  return (
    <div className={`relative overflow-hidden bg-shoal ${className}`} style={{ aspectRatio: aspect }}>
      <canvas ref={canvas} width={dots} height={height} role="img" aria-label={alt} className={`absolute inset-0 h-full w-full transition-opacity duration-700 ease-river ${here ? 'opacity-100' : 'opacity-0'}`} />
      {here && (
        <span aria-hidden="true" className="absolute bottom-2 left-2.5 text-[11px] font-semibold leading-4 text-white [filter:drop-shadow(0_0_1px_#04100f)_drop-shadow(0_0_3px_#04100f)]" style={{ width: `${bar.share * 100}%` }}>
          <span className="block whitespace-nowrap pb-0.5">{scaleWords(bar.km)}</span>
          <span className="block h-1.5 border border-t-0 border-white" />
        </span>
      )}
    </div>
  );
}
