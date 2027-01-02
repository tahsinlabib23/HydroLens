import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLow } from '../../hooks/useMedia';
import { say } from '../../i18n/localise';
import type { GlobePlace } from './globePlaces';
import { checksText } from './placeText';

interface PlaceButtonsProps {
  places: GlobePlace[];
  litId: string | null;
  flyingId: string | null;
  onLight: (id: string | null) => void;
  onPick: (id: string) => void;
}

/** All watched places as buttons: the open module's in the first row, the others below. The way in without a mouse. */
export function PlaceButtons({ places, litId, flyingId, onLight, onPick }: PlaceButtonsProps) {
  const low = useLow(); // then one row for all, so that the globe keeps its room
  const both = [places.filter((p) => p.open), places.filter((p) => !p.open)];
  const rows = (low ? [both.flat()] : both).filter((row) => row.length);
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <Row key={row[0].module} label={low ? say('Watched places', 'নজরদারির জায়গা') : row[0].module === 'charlife' ? say('CharLife places', 'চরলাইফের জায়গা') : say('CanalWatch places', 'ক্যানালওয়াচের জায়গা')} count={row.length}>
          {row.map((place) => {
            const lit = place.id === litId;
            return (
              <button
                key={place.id}
                type="button"
                data-place={place.id}
                onClick={() => onPick(place.id)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && onLight(place.id)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && onLight(null)}
                onFocus={(e) => {
                  e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  if (e.currentTarget.matches(':focus-visible')) onLight(place.id);
                }}
                onBlur={() => onLight(null)}
                className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition duration-300 ease-river ${
                  lit || flyingId === place.id
                    ? 'border-place bg-[#2a1f0b] text-foam'
                    : place.open
                      ? 'border-line bg-deep/80 text-foam'
                      : 'border-hair bg-black/60 text-mist'
                }`}
              >
                <span aria-hidden="true" className={`h-[7px] w-[7px] shrink-0 rounded-full bg-place ${place.open || lit ? '' : 'opacity-50'}`} />
                <span>
                  {place.name}
                  {place.needsDetail && <span className="font-medium text-mist"> {place.detail}</span>}
                </span>
                <span className="sr-only">{checksText(place.checks, place.more)}</span>
              </button>
            );
          })}
        </Row>
      ))}
    </div>
  );
}

/** One row. When it is wider than the screen it scrolls sideways and fades at the side where there is more. */
function Row({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const look = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setMore((now) => (now.left === left && now.right === right ? now : { left, right }));
    };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    el.addEventListener('scroll', look, { passive: true });
    return () => {
      watch.disconnect();
      el.removeEventListener('scroll', look);
    };
  }, [count]);
  const fade = `linear-gradient(to right, ${more.left ? 'transparent, #000 44px' : '#000, #000'}, ${more.right ? '#000 calc(100% - 44px), transparent' : '#000, #000'})`;
  return (
    <div
      ref={row}
      role="group"
      aria-label={label}
      style={{ maskImage: fade, WebkitMaskImage: fade }}
      className="overflow-x-auto overscroll-x-contain px-4 py-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div className="mx-auto flex w-max gap-2">{children}</div>
    </div>
  );
}
