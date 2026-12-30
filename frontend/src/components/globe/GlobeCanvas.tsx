import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from 'react';
import { say } from '../../i18n/localise';
import type { GlobePlace } from './globePlaces';
import { mapNames } from './mapNames';
import { PlaceLabel } from './PlaceLabel';
import type { Globe, GlobeOptions } from './scene/createGlobe';

export interface GlobeHandle {
  fly: (place: GlobePlace, near: () => void) => void;
  rest: () => void;
}

/** A name keeps this much air around it, in pixels. */
const AIR = 10;

interface GlobeCanvasProps {
  places: GlobePlace[];
  lit: GlobePlace | null;
  /** the light was picked out beside the globe (on its button), not on the globe itself */
  litOutside: boolean;
  still: boolean;
  /** the stage is on the screen */
  on: boolean;
  flying: boolean;
  /** the words above and the buttons below: the globe settles between them */
  above: RefObject<HTMLElement>;
  below: RefObject<HTMLElement>;
  onPoint: (id: string | null) => void;
  onPress: (id: string | null) => void;
  /** this browser cannot draw it, or the graphics card gave up */
  onFail: () => void;
  handle: Ref<GlobeHandle>;
}

/** The globe, and the names that move with it. */
export function GlobeCanvas({ places, lit, litOutside, still, on, flying, above, below, onPoint, onPress, onFail, handle }: GlobeCanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const names = useRef(new Map<string, HTMLElement>());
  const globe = useRef<Globe | null>(null);
  const list = mapNames();
  // the scene is made once and always reads the newest values here
  const latest = useRef({ places, lit, litOutside, still, on, onPoint, onPress, onFail, list });
  latest.current = { places, lit, litOutside, still, on, onPoint, onPress, onFail, list };

  useImperativeHandle(handle, () => ({
    fly: (place, near) => {
      if (globe.current) globe.current.fly(place, near);
      // pressed before the globe was there: nothing to fly over yet
      else near();
    },
    rest: () => globe.current?.rest(),
  }));

  useEffect(() => {
    const stopper = new AbortController();
    let made: Globe | null = null;
    let watch: ResizeObserver | null = null;
    const arrange = () => {
      const area = box.current?.getBoundingClientRect();
      const top = above.current?.getBoundingClientRect();
      const bottom = below.current?.getBoundingClientRect();
      if (!made || !area || !top || !bottom) return;
      made.layout(top.bottom - area.top + Math.max(18, area.height * 0.035), bottom.top - area.top - 14);
    };
    import('./scene/createGlobe')
      .then(({ createGlobe }) => {
        stopper.signal.throwIfAborted();
        return createGlobe(
          canvas.current!,
          {
            still: latest.current.still,
            onPoint: (id) => latest.current.onPoint(id),
            onPress: (id) => latest.current.onPress(id),
            onLost: () => latest.current.onFail(),
            onDrawn: (find, lightTop, range) => moveNames(find, lightTop, range),
          },
          stopper.signal,
        );
      })
      .then((ready) => {
        made = ready;
        if (stopper.signal.aborted) return ready.dispose();
        globe.current = ready;
        ready.places(latest.current.places);
        arrange();
        watch = new ResizeObserver(arrange);
        for (const el of [box.current, above.current, below.current]) if (el) watch.observe(el);
        ready.run(latest.current.on && !latest.current.still && !document.hidden);
      })
      .catch((error) => {
        if (stopper.signal.aborted) return;
        console.info('The globe is shown as a flat picture:', error instanceof Error ? error.message : error);
        latest.current.onFail();
      });

    const moveNames: GlobeOptions['onDrawn'] = (find, lightTop, range) => {
      const width = canvas.current?.clientWidth || 0;
      const shown = latest.current.lit;
      let taken: [left: number, top: number, right: number, bottom: number] | null = null;
      const el = label.current;
      if (el && shown) {
        const at = lightTop(shown.id);
        if (at) {
          const [w, h] = [el.offsetWidth, el.offsetHeight];
          const x = Math.min(width - w / 2 - 12, Math.max(w / 2 + 12, at.x));
          const y = at.y - h - 16;
          el.style.transform = `translate3d(${x - w / 2}px, ${y}px, 0)`;
          el.style.opacity = at.facing > 0 ? '1' : '0';
          taken = [x - w / 2 - AIR, y - AIR, x + w / 2 + AIR, y + h + AIR];
        }
      }
      const floor = (below.current?.getBoundingClientRect().top ?? Infinity) - (box.current?.getBoundingClientRect().top ?? 0) - 4;
      for (const name of latest.current.list) {
        const span = names.current.get(name.id);
        if (!span) continue;
        const at = find(name.lat, name.lon);
        const [w, h] = [span.offsetWidth, span.offsetHeight];
        const [left, top] = [at.x - w / 2, at.y - h / 2];
        const clear = !taken || left > taken[2] || left + w < taken[0] || top > taken[3] || top + h < taken[1];
        const inside = left > 6 && left + w < width - 6 && top + h < floor;
        const visible = clear && inside && at.facing > 0.06 && range < (name.within ?? 1.2) && range > 0.12;
        span.style.transform = `translate3d(${left}px, ${top}px, 0)`;
        span.style.opacity = visible ? '1' : '0';
      }
    };

    return () => {
      stopper.abort();
      watch?.disconnect();
      made?.dispose();
      globe.current = null;
    };
  }, []);

  useEffect(() => globe.current?.places(places), [places]);
  useEffect(() => globe.current?.light(lit?.id ?? null, litOutside), [lit?.id, litOutside]);
  useEffect(() => {
    globe.current?.still(still);
    const run = () => globe.current?.run(on && !still && !document.hidden);
    run();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [on, still]);

  return (
    <div ref={box} className="absolute inset-0">
      <canvas ref={canvas} aria-hidden="true" className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing" />
      <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300 ${flying ? 'opacity-0' : ''}`}>
        {list.map((name) => (
          <span
            key={name.id}
            ref={(el) => {
              if (el) names.current.set(name.id, el);
              else names.current.delete(name.id);
            }}
            className={`absolute left-0 top-0 whitespace-nowrap text-[13px] font-medium leading-none opacity-0 transition-opacity duration-500 [text-shadow:0_0_3px_#000,0_0_4px_#000,0_0_9px_#000,0_0_14px_#000] ${
              name.kind === 'water' ? 'italic text-accent-text' : 'text-foam/85'
            }`}
          >
            {name.text}
          </span>
        ))}
        {lit && <PlaceLabel ref={label} place={lit} />}
      </div>
      <p className="sr-only">
        {say(
          'A globe that shows Bangladesh between the Himalaya and the Bay of Bengal, with a light at every watched place. The buttons below open the places.',
          'একটি গ্লোব। এতে হিমালয় আর বঙ্গোপসাগরের মাঝে বাংলাদেশ, আর নজরে রাখা প্রতিটি জায়গায় একটি আলো দেখা যায়। নিচের বোতামগুলো চাপলে জায়গাগুলো খোলে।',
        )}
      </p>
    </div>
  );
}
