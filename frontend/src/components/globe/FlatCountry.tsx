import { useEffect, useRef, useState, type RefObject } from 'react';
import { COUNTRY_BOX, COUNTRY_PICTURE, mercator } from './countryPicture';
import type { GlobePlace } from './globePlaces';
import { PlaceLabel } from './PlaceLabel';

const WIDTH_TO_HEIGHT = 1280 / 1679;
/** 0 at the left or upper edge of the picture, 1 at the right or lower edge. */
const across = (lon: number) => (lon - COUNTRY_BOX.west) / (COUNTRY_BOX.east - COUNTRY_BOX.west);
const down = (lat: number) => (mercator(COUNTRY_BOX.north) - mercator(lat)) / (mercator(COUNTRY_BOX.north) - mercator(COUNTRY_BOX.south));
/** The north and the south of the land with places: this part lies free between the words and the buttons. */
const FREE = { top: down(26.75), bottom: down(22.05) };

interface FlatCountryProps {
  places: GlobePlace[];
  lit: GlobePlace | null;
  above: RefObject<HTMLElement>;
  below: RefObject<HTMLElement>;
  onLight: (id: string | null) => void;
  onPick: (id: string) => void;
}

/** The same screen for browsers without 3D: the satellite picture of the country, with a pin at every place. */
export function FlatCountry({ places, lit, above, below, onLight, onPick }: FlatCountryProps) {
  const box = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const arrange = () => {
      const area = box.current?.getBoundingClientRect();
      const words = above.current?.getBoundingClientRect();
      const buttons = below.current?.getBoundingClientRect();
      if (!area || !words || !buttons) return;
      const top = words.bottom - area.top + 8;
      const height = Math.max(240, buttons.top - area.top - 16 - top) / (FREE.bottom - FREE.top);
      setFrame({ top: top - FREE.top * height, height });
    };
    arrange();
    const watch = new ResizeObserver(arrange);
    for (const el of [box.current, above.current, below.current]) if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [above, below]);

  const spot = ({ lat, lon }: GlobePlace) => ({ left: `${across(lon) * 100}%`, top: `${down(lat) * 100}%` });
  return (
    <div ref={box} className="fade-in absolute inset-0 overflow-hidden">
      {frame && (
        <div className="absolute left-1/2 -translate-x-1/2" style={{ ...frame, width: frame.height * WIDTH_TO_HEIGHT }}>
          <img src={COUNTRY_PICTURE} alt="" className="h-full w-full max-w-none brightness-125" />
          {places.map((place) => {
            const on = place.id === lit?.id;
            return (
              // the buttons below open the same places for keyboards and screen readers
              <button
                key={place.id}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                style={spot(place)}
                onClick={() => onPick(place.id)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && onLight(place.id)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && onLight(null)}
                className={`absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center ${on ? 'z-10' : ''}`}
              >
                <span
                  className={`block rounded-full border-2 border-black/70 bg-place transition-all duration-300 ease-river ${
                    on ? 'h-5 w-5' : place.open ? 'h-3.5 w-3.5' : 'h-2.5 w-2.5 opacity-70'
                  }`}
                />
              </button>
            );
          })}
          {lit && (
            <div
              className="pointer-events-none absolute z-20 w-max [&>div]:static [&>div]:opacity-100"
              // near the left or right edge the label leans inwards
              style={{ ...spot(lit), transform: `translate(${-100 * Math.min(0.85, Math.max(0.15, across(lit.lon)))}%, calc(-100% - 18px))` }}
            >
              <PlaceLabel place={lit} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
