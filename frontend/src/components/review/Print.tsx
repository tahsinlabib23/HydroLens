import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import { say } from '../../i18n/localise';
import { longDate } from '../../utils/format';
import type { Bounds } from '../compare/projection.ts';
import type { PlacedPicture } from '../compare/rasterPictures';
import { drawSatellite } from '../map/satelliteFile';
import { drawMarks } from './markCanvas';
import { boxIn, middleOf, scaleBar, type View } from './placeView.ts';
import { satelliteName } from './satelliteName';
import { drawPlaced, drawScene, hasPicture, isRadar, type SceneRef } from './scenePicture';

interface PrintProps {
  /** "Earlier" or "Later" */
  name: string;
  scene: SceneRef;
  regionId: string;
  place: Bounds;
  view: View;
  /** a sharper picture that is already there; without it the small one of the archive is fetched */
  ready?: PlacedPicture | null;
  /** marked spots to draw on top */
  marks?: GeoJSON.FeatureCollection | null;
  /** the picture shows much more than the place: a thin frame round it, and our own map picture in dark grey where the satellite's path ended */
  framePlace?: boolean;
  /** what to say instead of a picture that cannot be shown */
  instead?: ReactNode;
  small?: boolean;
  children?: ReactNode;
}

export const PRINT_ASPECT = 4 / 3;

/** A satellite picture as a paper print on the light table: white edge, the date and the satellite written below. */
export function Print({ name, scene, regionId, place, view, ready, marks, framePlace, instead, small, children }: PrintProps) {
  const width = small ? 720 : 1180;
  const canvas = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const ground = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [tries, setTries] = useState(0);
  const possible = Boolean(ready) || hasPicture(scene);
  const viewKey = Object.values(view).map(Math.round).join();

  useEffect(() => {
    const paper = canvas.current;
    if (!paper || !possible) return;
    if (ready) {
      drawPlaced(paper, ready, view);
      setState('ready');
      return;
    }
    const stop = new AbortController();
    setState('loading');
    // drawn aside, so that the print before stays until the new one is complete
    const next = document.createElement('canvas');
    next.width = paper.width;
    next.height = paper.height;
    drawScene(next, scene, regionId, place, view, stop.signal).then(
      () => {
        if (stop.signal.aborted) return;
        const ctx = paper.getContext('2d')!;
        ctx.clearRect(0, 0, paper.width, paper.height);
        ctx.drawImage(next, 0, 0);
        setState('ready');
      },
      () => !stop.signal.aborted && setState('failed'),
    );
    return () => stop.abort();
    // `view` and `place` are described by viewKey and regionId
  }, [scene.id, regionId, viewKey, ready, possible, tries]);

  useEffect(() => {
    if (over.current) drawMarks(over.current, marks ?? null, view, small ? 1 : 1.5);
  }, [marks, viewKey, small]);

  useEffect(() => {
    if (!ground.current || !framePlace) return;
    const stop = new AbortController();
    const { centre, metres } = middleOf(view);
    drawSatellite(ground.current, centre, metres, stop.signal).catch(() => {}); // without it the part stays empty
    return () => stop.abort();
  }, [viewKey, framePlace]);

  const bar = scaleBar(view, (place[1] + place[3]) / 2);
  const box = boxIn(view, place);
  const shown = possible && state === 'ready';
  return (
    <figure className="min-w-0 rounded-md bg-foam p-1.5 text-accent-ink sm:p-2">
      <div className="relative overflow-hidden rounded-[3px] bg-deep" style={{ aspectRatio: PRINT_ASPECT }}>
        {framePlace && (
          <canvas
            ref={ground}
            aria-hidden="true"
            width={width / 2}
            height={Math.round(width / 2 / PRINT_ASPECT)}
            className={`absolute inset-0 h-full w-full brightness-[0.42] grayscale transition-opacity duration-700 ease-river ${shown ? 'opacity-100' : 'opacity-0'}`}
          />
        )}
        <canvas
          ref={canvas}
          width={width}
          height={Math.round(width / PRINT_ASPECT)}
          role="img"
          aria-label={shown ? say(`Satellite picture of ${longDate(scene.datetime)}`, `${longDate(scene.datetime)} তারিখের স্যাটেলাইট ছবি`) : undefined}
          aria-hidden={!shown}
          className={`absolute inset-0 h-full w-full transition-opacity duration-700 ease-river ${shown ? 'opacity-100' : 'opacity-0'} ${isRadar(scene) && !ready ? 'saturate-[0.55]' : ''}`}
        />
        <canvas ref={over} aria-hidden="true" width={width} height={Math.round(width / PRINT_ASPECT)} className={`absolute inset-0 h-full w-full transition-opacity duration-500 ${shown && marks ? 'opacity-100' : 'opacity-0'}`} />
        {shown && framePlace && (
          <span
            aria-hidden="true"
            className="absolute border border-white shadow-[0_0_0_1px_rgba(4,16,15,0.55)]"
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }}
          />
        )}
        {shown && (
          <span aria-hidden="true" className="absolute bottom-2.5 left-3 text-2xs font-semibold text-white [filter:drop-shadow(0_0_1px_#04100f)_drop-shadow(0_0_3px_#04100f)]" style={{ width: `${bar.share * 100}%` }}>
            <span className="block whitespace-nowrap pb-0.5">{say(`${bar.km} km`, `${bar.km} কিমি`)}</span>
            <span className="block h-1.5 border border-t-0 border-white" />
          </span>
        )}
        {!shown && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-mist">
            {!possible ? (
              <div className="max-w-xs leading-relaxed">{instead ?? say('The archive has no small picture of this satellite.', 'ভান্ডারে এই স্যাটেলাইটের ছোট ছবি নেই।')}</div>
            ) : state === 'failed' ? (
              <div role="alert">
                <p>{say('This picture could not be fetched from the archive.', 'ভান্ডার থেকে ছবিটি আনা যায়নি।')}</p>
                <button type="button" onClick={() => setTries((n) => n + 1)} className="btn btn-sm btn-quiet mt-3 max-[720px]:min-h-[40px]">
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {say('Try again', 'আবার চেষ্টা করুন')}
                </button>
              </div>
            ) : (
              <div role="status" className="w-44">
                <div className="h-0.5 overflow-hidden rounded-full bg-white/10">
                  <div className="swell h-full rounded-full bg-accent" />
                </div>
                <p className="mt-3 text-xs leading-relaxed">
                  {isRadar(scene)
                    ? say('Fetching the radar picture. About half a minute.', 'রাডারের ছবি আনা হচ্ছে। আধা মিনিটের মতো লাগে।')
                    : say('Fetching the picture from the archive. About ten seconds.', 'ভান্ডার থেকে ছবি আনা হচ্ছে। দশ সেকেন্ডের মতো লাগে।')}
                </p>
              </div>
            )}
          </div>
        )}
        {children}
      </div>
      <figcaption className={`flex flex-wrap items-baseline justify-between gap-x-4 px-1 ${small ? 'pb-0.5 pt-1.5' : 'pb-1 pt-2.5'}`}>
        <span className={`tabular font-extrabold tracking-[-0.01em] ${small ? 'text-[15px]' : 'text-lg sm:text-[22px] sm:leading-7'}`}>{longDate(scene.datetime)}</span>
        <span className="text-xs font-semibold text-shoal/90">
          {name}, {satelliteName(scene)}
        </span>
      </figcaption>
    </figure>
  );
}
