import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { LocateFixed, Search, X } from 'lucide-react';
import { usePhone } from '../../../hooks/useMedia';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { SearchRegionResult } from '../../../types/canalwatch';
import type { BangladeshMapHandle } from '../BangladeshMap';

const MOST = 12;

interface Group {
  id: string;
  name: string;
  kinds: string[];
}
/** Results in the order in which they help most: a place with saved checks first. */
const groups = (): Group[] => [
  { id: 'watched', name: say('Watched places', 'নজরদারির জায়গা'), kinds: ['pilot'] },
  { id: 'water', name: say('Rivers and canals', 'নদী ও খাল'), kinds: ['river', 'canal'] },
  { id: 'areas', name: say('Upazilas, districts and towns', 'উপজেলা, জেলা ও শহর'), kinds: [] },
];

const kindName = (kind = ''): string =>
  ({
    river: say('River', 'নদী'),
    canal: say('Canal', 'খাল'),
    division: say('Division', 'বিভাগ'),
    district: say('District', 'জেলা'),
    city: say('City', 'শহর'),
    town: say('Town', 'শহর'),
    upazila: say('Upazila', 'উপজেলা'),
    union: say('Union', 'ইউনিয়ন'),
    adm3: say('Upazila or thana', 'উপজেলা বা থানা'),
  })[kind] ?? '';

/** Finds a place, river or canal by its English or Bangla name, and starts the check of any other spot. */
export function PlaceSearch({ map, names }: { map: RefObject<BangladeshMapHandle>; names: 'asking' | 'here' | 'failed' }) {
  const { selectPlace, viewPlace, viewedPlace, startDrawing, lang, activeRegionId } = useWorkspace();
  const phone = usePhone();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchRegionResult[]>([]);
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();

  const sorted = groups()
    .map((group, _, all) => ({
      ...group,
      items: results.filter((r) => (group.kinds.length ? group.kinds.includes(r.kind || '') : !all.some((g) => g.kinds.includes(r.kind || '')))),
    }))
    .filter((group) => group.items.length);
  const flat = sorted.flatMap((group) => group.items);

  const look = (text: string) => {
    setQuery(text);
    setMarked(0);
    setResults(text.trim() ? map.current?.search(text, MOST) || [] : []);
    setOpen(Boolean(text.trim()));
  };
  const choose = (item: SearchRegionResult) => {
    setQuery(item.kind === 'pilot' ? '' : item.name);
    setOpen(false);
    field.current?.blur();
    // a place without saved checks is shown on the country map, not under the open place's results
    if (item.kind === 'pilot' && item.id) selectPlace(item.id);
    else viewPlace(item);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // still writing a Bangla letter
    if (e.key === 'Enter' && open && flat.length) {
      e.preventDefault();
      choose(flat[Math.min(marked, flat.length - 1)]);
    } else if (e.key === 'Escape') look('');
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && query.trim()) {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (flat.length) setMarked((m) => (m + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length);
    }
  };

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${id}-${marked}`)?.scrollIntoView({ block: 'nearest' });
    const outside = (e: globalThis.PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, marked, id]);
  // the name of a place that is no longer shown should not stay in the field
  useEffect(() => {
    if (!viewedPlace) setQuery('');
  }, [viewedPlace, activeRegionId]);
  // typed before the names had arrived: look again
  useEffect(() => {
    if (names === 'here' && query.trim() && open) setResults(map.current?.search(query, MOST) || []);
  }, [names]);
  // names are in the page language
  useEffect(() => look(''), [lang]);

  const name = say('Search a place, river or canal', 'এলাকা, নদী বা খাল খুঁজুন');
  return (
    <div ref={box} className="relative">
      <div className="glass flex h-[42px] items-center rounded-full pl-4 pr-1 focus-within:border-accent max-[720px]:h-11 max-[720px]:pl-3.5">
        <Search className="h-4 w-4 shrink-0 text-mist" aria-hidden="true" />
        <input
          ref={field}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && flat.length ? `${id}-${marked}` : undefined}
          aria-label={name}
          placeholder={phone ? say('Search place', 'এলাকা খুঁজুন') : say('Search place or river', 'এলাকা বা নদী খুঁজুন')}
          value={query}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(e) => look(e.target.value)}
          onKeyDown={onKey}
          onFocus={() => query.trim() && results.length > 0 && setOpen(true)}
          className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-[14px] font-semibold text-foam placeholder:font-semibold placeholder:text-mist focus-visible:outline-none max-[720px]:text-[16px]"
        />
        {query && (
          <button type="button" onClick={() => (look(''), field.current?.focus())} aria-label={say('Clear the search', 'খোঁজা মুছুন')} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-mist hover:text-foam">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={() => startDrawing('scan-anywhere')}
          title={say('Then press any river or canal on the map to check it with satellite pictures', 'তারপর মানচিত্রে যেকোনো নদী বা খালে চাপ দিয়ে স্যাটেলাইট ছবিতে দেখুন')}
          className="flex h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12.5px] font-bold text-foam transition duration-300 ease-river hover:bg-white/20 max-[720px]:h-9"
        >
          <LocateFixed className="h-4 w-4 text-accent-text" aria-hidden="true" />
          {say('Check any spot', 'যেকোনো জায়গা দেখুন')}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {open ? say(`${flat.length} results`, `${flat.length}টি ফল`) : ''}
      </span>
      {open && (
        <div className="glass sheet-in absolute inset-x-0 top-[calc(100%+8px)] z-10 max-h-[min(420px,56dvh)] overflow-y-auto overscroll-contain rounded-2xl !bg-[rgba(8,24,27,0.95)] p-1.5 shadow-dock">
          {flat.length === 0 && (
            <p className="px-3 py-2.5 text-sm leading-relaxed text-mist">
              {names === 'asking'
                ? say('The names of rivers and places are still loading…', 'নদী ও এলাকার নাম এখনো আনা হচ্ছে…')
                : names === 'failed'
                  ? say('The names of rivers and places could not be loaded, so only the watched places can be found now.', 'নদী ও এলাকার নাম আনা যায়নি, তাই এখন শুধু নজরদারির জায়গা খোঁজা যাচ্ছে।')
                  : say(
                'No place, river or canal found with that name. Try another spelling, in English or Bangla, or choose one of the watched places.',
                'এই নামে কোনো এলাকা, নদী বা খাল পাওয়া যায়নি। অন্য বানানে (বাংলা বা ইংরেজি) চেষ্টা করুন, অথবা নজরদারির জায়গা থেকে একটি বাছুন।',
              )}
            </p>
          )}
          <div role="listbox" id={`${id}-list`} aria-label={name}>
            {sorted.map((group) => (
              <div key={group.id} role="group" aria-labelledby={`${id}-${group.id}`}>
                <p id={`${id}-${group.id}`} className="px-3 pb-1 pt-2 text-2xs font-semibold text-haze">
                  {group.name}
                </p>
                {group.items.map((item) => {
                  const i = flat.indexOf(item);
                  return (
                    <div
                      key={`${item.name}-${i}`}
                      id={`${id}-${i}`}
                      role="option"
                      aria-selected={i === marked}
                      onPointerEnter={() => setMarked(i)}
                      onClick={() => choose(item)}
                      className={`flex min-h-[42px] cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-1.5 ${i === marked ? 'bg-white/10' : ''}`}
                    >
                      <span className="min-w-0 truncate text-sm font-semibold text-foam">{item.name}</span>
                      <span className="shrink-0 text-2xs text-mist">{item.kind === 'pilot' ? '' : kindName(item.kind)}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
