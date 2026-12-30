import { useEffect, useRef } from 'react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { shortNames } from '../../utils/placeNames';

/** The places of the open module in one row, as on the map and the before/after screen. */
export function PlacePills({ withCountry = false, className = '' }: { withCountry?: boolean; className?: string }) {
  const { placeOptions, activeRegionId, activeModule, selectPlace, mapViewMode, setMapViewMode, viewPlace } = useWorkspace();
  const row = useRef<HTMLDivElement>(null);
  const country = withCountry && mapViewMode === 'bangladesh';
  const names = shortNames(placeOptions);
  const places = placeOptions.map(({ region }, i) => ({ region, ...names[i] })).filter(({ region }) => (region.module || 'charlife') === activeModule);

  // keep the open place in view when the row is wider than the screen
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row.current && on) row.current.scrollTo({ left: on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [activeRegionId, country, places.length]);

  const pill = (on: boolean) =>
    `shrink-0 min-h-[38px] rounded-full border px-4 text-[13.5px] font-semibold transition duration-300 ease-river ${
      on ? 'border-accent bg-accent text-accent-ink' : 'glass text-mist hover:text-foam'
    }`;
  return (
    <div
      ref={row}
      role="group"
      aria-label={say('Watched places', 'নজরদারির জায়গা')}
      className={`relative flex gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
    >
      {withCountry && (
        <button
          type="button"
          aria-pressed={country}
          onClick={() => {
            viewPlace(null);
            setMapViewMode('bangladesh');
          }}
          className={pill(country)}
        >
          {say('All Bangladesh', 'সারা দেশ')}
        </button>
      )}
      {places.map(({ region, name, detail, needsDetail }) => {
        const on = !country && region.id === activeRegionId;
        return (
          <button key={region.id} type="button" aria-pressed={on} onClick={() => selectPlace(region.id)} className={pill(on)}>
            {name}
            {needsDetail && <span className="font-medium opacity-75"> {detail}</span>}
          </button>
        );
      })}
    </div>
  );
}
