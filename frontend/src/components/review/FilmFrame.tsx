import { useEffect, useRef, useState } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import { say } from '../../i18n/localise';
import { longDate } from '../../utils/format';
import type { Bounds } from '../compare/projection.ts';
import { FRAME, hasPicture, isRadar, sceneFrame } from './scenePicture';
import { satelliteName } from './satelliteName';
import { timeOf, type CatalogScene } from './scenes.ts';

/** A frame must stay in view this long before its picture is asked for: winding the film past it costs nothing. */
const REST_MS = 350;
/** Below this share the comparison would miss much of the place. */
const MOSTLY = 95;

/** The year stands under the film. */
const dayAndMonth = (value: string) => new Intl.DateTimeFormat(say('en-GB', 'bn-BD'), { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short' }).format(new Date(value));

interface FilmFrameProps {
  scene: CatalogScene;
  regionId: string;
  place: Bounds | null;
  chosen: 'before' | 'after' | null;
  focusable: boolean;
  onFocus: () => void;
  onPress: () => void;
  onCovered: (id: string, percent: number) => void;
}

export function FilmFrame({ scene, regionId, place, chosen, focusable, onFocus, onPress, onCovered }: FilmFrameProps) {
  const button = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [state, setState] = useState<'waiting' | 'ready' | 'failed'>('waiting');
  const [covered, setCovered] = useState<number | null>(null);
  const possible = hasPicture(scene) && Boolean(place);
  const tell = useRef(onCovered);
  tell.current = onCovered;

  useEffect(() => {
    if (!button.current || !possible) return;
    let timer = 0;
    const watcher = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer);
      if (entry.isIntersecting) timer = window.setTimeout(() => setNear(true), REST_MS);
      else setNear(false);
    });
    watcher.observe(button.current);
    return () => {
      window.clearTimeout(timer);
      watcher.disconnect();
    };
  }, [possible]);

  useEffect(() => {
    if (!near || !place || state === 'ready') return;
    const stop = new AbortController();
    const ask = (): Promise<void> =>
      sceneFrame(scene, regionId, place, stop.signal).then(
        (frame) => {
          if (stop.signal.aborted || !canvas.current) return;
          canvas.current.getContext('2d')!.drawImage(frame.canvas, 0, 0);
          setCovered(frame.covered);
          setState('ready');
          tell.current(scene.id, frame.covered);
        },
        // shared with a frame that gave up waiting: ask for ourselves
        (error) => (stop.signal.aborted ? undefined : error?.name === 'AbortError' ? ask() : setState('failed')),
      );
    setState('waiting');
    void ask();
    return () => stop.abort();
  }, [near, scene.id, regionId]);

  const cloud = scene.cloud_cover == null ? null : Math.round(scene.cloud_cover);
  const side = chosen === 'before' ? say('Earlier', 'আগে') : chosen === 'after' ? say('Later', 'পরে') : null;
  const partly = covered !== null && covered < MOSTLY;
  const words = [
    longDate(scene.datetime),
    satelliteName(scene),
    cloud !== null && say(`${cloud}% cloud`, `${cloud}% মেঘ`),
    partly && say(`shows ${covered}% of the place`, `এলাকার ${covered}% দেখায়`),
    side && say(`chosen as ${side.toLowerCase()}`, `বাছা হয়েছে: ${side}`),
  ].filter(Boolean);

  return (
    <button
      ref={button}
      type="button"
      data-scene={scene.id}
      data-time={timeOf(scene)}
      tabIndex={focusable ? 0 : -1}
      aria-pressed={Boolean(chosen)}
      aria-label={words.join(', ')}
      onFocus={onFocus}
      onClick={onPress}
      className="group relative flex w-[164px] shrink-0 flex-col justify-start px-1 text-left focus-visible:-outline-offset-2 max-[720px]:w-[148px]"
    >
      <span className={`relative block w-full overflow-hidden rounded-[4px] bg-abyss outline outline-2 -outline-offset-2 transition-[outline-color] duration-300 ${chosen ? 'outline-place' : 'outline-transparent group-hover:outline-white/50'}`} style={{ aspectRatio: FRAME.width / FRAME.height }}>
        <canvas ref={canvas} width={FRAME.width} height={FRAME.height} className={`h-full w-full transition-opacity duration-700 ${state === 'ready' ? 'opacity-100' : 'opacity-0'} ${isRadar(scene) ? 'saturate-[0.55]' : ''}`} />
        {state !== 'ready' && (
          <span className="absolute inset-0 grid place-items-center px-3 text-center text-2xs leading-snug text-haze">
            {!possible ? (
              say('no small picture in the archive', 'ভান্ডারে ছোট ছবি নেই')
            ) : state === 'failed' ? (
              say('picture not available now', 'ছবিটি এখন পাওয়া যাচ্ছে না')
            ) : near ? (
              <span className="block h-0.5 w-16 overflow-hidden rounded-full bg-white/10">
                <span className="swell block h-full rounded-full bg-accent" />
              </span>
            ) : null}
          </span>
        )}
        {side && <span className="absolute left-1.5 top-1.5 rounded-full bg-place px-2.5 py-0.5 text-2xs font-bold text-place-ink">{side}</span>}
      </span>
      <span className="flex items-baseline justify-between gap-2 px-0.5 pb-1 pt-1.5">
        <span className="tabular whitespace-nowrap text-xs font-bold text-foam">{dayAndMonth(scene.datetime)}</span>
        <span className="flex items-center gap-1 whitespace-nowrap text-2xs text-mist">
          {cloud === null ? (
            <>
              <CloudOff className="h-3.5 w-3.5" aria-hidden="true" /> {say('radar', 'রাডার')}
            </>
          ) : (
            <>
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" /> {cloud}%
            </>
          )}
        </span>
      </span>
      {partly && <span className="block px-0.5 pb-1 text-2xs leading-snug text-place-text">{say(`shows ${covered}% of the place`, `এলাকার ${covered}% দেখায়`)}</span>}
    </button>
  );
}
