import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatCountry } from '../components/globe/FlatCountry';
import { GlobeCanvas, type GlobeHandle } from '../components/globe/GlobeCanvas';
import { globePlaces, numberWord, type GlobePlace } from '../components/globe/globePlaces';
import { PlaceButtons } from '../components/globe/PlaceButtons';
import { CornerNote } from '../components/shell/CornerNote';
import { Nothing, Problem, Waiting } from '../components/ui/Notes';
import { useReducedMotion } from '../hooks/useMedia';
import { say } from '../i18n/localise';
import { useWorkspace } from '../state/Workspace';
import { toBnDigits } from '../utils/format';

function headline(count: number | null): string {
  if (count === null) return say('Places, watched from orbit.', 'জায়গাগুলো, কক্ষপথ থেকে নজরে।');
  return say(`${numberWord(count)} ${count === 1 ? 'place' : 'places'}, watched from orbit.`, `${toBnDigits(count)}টি জায়গা, কক্ষপথ থেকে নজরে।`);
}

/** Bangladesh on the globe, between the Himalaya and the sea, with every watched place; pressing one flies there. */
export default function GlobeStage() {
  const { stage, placeOptions, regions, placesState, placesMessage, reloadPlaces, recentChecks, activeModule, selectPlace } = useWorkspace();
  const reduced = useReducedMotion();
  const [flat, setFlat] = useState(false);
  const [lit, setLit] = useState<{ id: string; outside: boolean } | null>(null);
  const [flyingId, setFlyingId] = useState<string | null>(null);
  const words = useRef<HTMLDivElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeHandle>(null);

  const on = stage === 'globe';
  const fresh = useMemo(() => globePlaces(placeOptions, activeModule, recentChecks), [placeOptions, activeModule, recentChecks]);
  // during the flight, and while this screen fades away, the picture keeps what it showed
  const kept = useRef(fresh);
  if (on && !flyingId) kept.current = fresh;
  const places = kept.current;
  const placeOf = (id: string | null | undefined): GlobePlace | null => places.find((p) => p.id === id) ?? null;

  const latest = useRef({ on, selectPlace });
  latest.current = { on, selectPlace };
  const open = useCallback((id: string) => {
    // the visitor may have gone elsewhere during the flight
    if (latest.current.on) latest.current.selectPlace(id, 'map');
  }, []);

  const pick = (id: string) => {
    if (flyingId) return open(flyingId);
    const place = placeOf(id);
    if (!place) return;
    if (reduced || flat || !globe.current) return open(id);
    setFlyingId(id);
    // the map behind this screen goes there at once, so that it is ready when the flight ends
    selectPlace(id, 'globe');
    globe.current.fly(place, () => open(id));
  };

  useEffect(() => {
    if (!flyingId || !on) return;
    const skip = (e: KeyboardEvent) => {
      if (e.key === 'Escape') open(flyingId);
    };
    window.addEventListener('keydown', skip);
    return () => window.removeEventListener('keydown', skip);
  }, [flyingId, on, open]);
  // back before this screen was taken away: start from the resting view again
  useEffect(() => {
    if (!on) return;
    setFlyingId(null);
    setLit(null);
    globe.current?.rest();
  }, [on]);

  const count = placesState === 'ready' || regions.length ? regions.length : null;
  const flying = flyingId !== null;
  const flyingTo = placeOf(flyingId)?.name;
  const away = `transition-opacity duration-500 ease-river ${flying ? 'pointer-events-none opacity-0' : ''}`;
  const picture = {
    places,
    lit: placeOf(lit?.id),
    onPick: pick,
  };

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {flat ? (
        <FlatCountry {...picture} above={words} below={choices} onLight={(id) => setLit(id ? { id, outside: false } : null)} />
      ) : (
        <GlobeCanvas
          handle={globe}
          places={places}
          lit={picture.lit}
          litOutside={lit?.outside ?? false}
          still={reduced}
          on={on || flying}
          flying={flying}
          above={words}
          below={choices}
          onPoint={(id) => setLit(id ? { id, outside: false } : null)}
          onPress={(id) => (id || flyingId) && pick(id || '')}
          onFail={() => {
            setFlat(true);
            if (flyingId) open(flyingId); // the flight ends with the picture, so its landing would never come
          }}
        />
      )}

      {/* the buttons and the dock stand on black, as the words do */}
      <div className={`pointer-events-none absolute inset-x-0 bottom-0 ${flat ? 'h-[27%]' : 'h-[38%]'} bg-[linear-gradient(to_top,#000_18%,rgba(0,0,0,0.72)_52%,transparent)] ${away}`} />

      <div ref={words} className={`pointer-events-none absolute inset-x-0 top-[11%] px-6 text-center max-[720px]:top-[19%] [@media(max-height:500px)_and_(min-width:600px)]:!top-[calc(var(--bar)-2px)] ${away}`}>
        <h1 className="rise text-[clamp(34px,4.6vw,64px)] font-extrabold leading-[1.05] tracking-[-0.02em] text-coral [text-shadow:0_2px_24px_rgba(0,0,0,0.55)] [@media(max-height:500px)_and_(min-width:600px)]:text-[24px]">{headline(count)}</h1>
        <p className="rise rise-2 mt-3 text-base font-medium text-mist [@media(max-height:500px)_and_(min-width:600px)]:hidden">{say('Pick a place to fly in.', 'একটি জায়গা বেছে উড়ে যান।')}</p>
      </div>

      <div ref={choices} className={`absolute inset-x-0 bottom-[calc(118px+var(--safe-bottom))] max-[720px]:bottom-[calc(100px+var(--safe-bottom))] [@media(max-height:500px)_and_(min-width:600px)]:!bottom-[calc(var(--dock)+4px)] ${away}`}>
        <div className="rise rise-3">
          {places.length > 0 ? (
            <>
              {recentChecks && !flat && <Legend />}
              <PlaceButtons places={places} litId={lit?.id ?? null} flyingId={flyingId} onLight={(id) => setLit(id ? { id, outside: true } : null)} onPick={pick} />
            </>
          ) : (
            <div className="mx-auto w-fit max-w-[min(92vw,440px)] px-4">
              {placesState === 'error' || placesState === 'missing' ? (
                <Problem message={placesMessage ?? say('The list of places could not be loaded.', 'জায়গার তালিকা আনা যায়নি।')} onRetry={reloadPlaces} />
              ) : placesState === 'ready' ? (
                <Nothing title={say('No places are being watched yet.', 'এখনো কোনো জায়গা নজরে নেই।')} />
              ) : (
                <Waiting className="w-56">{say('Loading the places', 'জায়গাগুলো আনা হচ্ছে')}</Waiting>
              )}
            </div>
          )}
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {flying && flyingTo ? say(`Flying to ${flyingTo}. Press Escape to go straight there.`, `${flyingTo} যাওয়া হচ্ছে। সরাসরি যেতে এস্কেপ চাপুন।`) : ''}
      </p>
      <CornerNote>
        {say('Land and rivers: Natural Earth · Satellite picture: contains modified Copernicus Sentinel data 2026', 'স্থলভাগ ও নদী: Natural Earth · স্যাটেলাইট ছবি: পরিবর্তিত Copernicus Sentinel তথ্য ২০২৬')}
      </CornerNote>
    </div>
  );
}

/** What the height of a light means. */
function Legend() {
  return (
    <p className="mb-2 flex items-center justify-center gap-2 px-6 text-center text-xs font-medium text-mist [@media(max-height:500px)_and_(min-width:600px)]:hidden">
      <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" aria-hidden="true">
        <path d="M4 14V9.5M11.5 14V4" stroke="#f5a623" strokeWidth="1.2" strokeOpacity="0.7" />
        <circle cx="4" cy="8.5" r="1.7" fill="#f5a623" />
        <circle cx="11.5" cy="3" r="1.7" fill="#f5a623" />
      </svg>
      {say('Taller light: more saved satellite checks', 'আলো যত উঁচু, স্যাটেলাইট পর্যবেক্ষণ তত বেশি')}
    </p>
  );
}
