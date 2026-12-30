import { useMemo, useState } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChartNoAxesColumn, Crosshair } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { Choice } from '../../ui/Choice';
import { Nothing, Problem, Waiting } from '../../ui/Notes';
import { LegendMark } from './LegendMark';
import { SpotPicture } from './SpotPicture';
import { insideOf, spotsOf, type Spot, type SpotKind } from './spotRows.ts';
import { kindName, LOSS_AND_GAIN } from './spotLook';

export type ShowSpot = (lat: number, lng: number, zoom: number, spot: number) => void;

export interface MarkedSpotsProps {
  /** a short list for a side panel */
  compact?: boolean;
  /** "show on map" was pressed; without it the map opens with the spot */
  onShow?: ShowSpot;
}

const SHORT = 3;
const PAGE = 12;
const DECIMAL_M2 = 40.47;
const KATHA_M2 = 66.9;
/** how much of the screen a spot shown on the map gets */
const SPOT_PIXELS = 460;

/** The marked spots of the open satellite check, largest first: what to look at, and where to go. */
export function MarkedSpots({ compact = false, onShow }: MarkedSpotsProps) {
  const { analysisGeoJson, drawnGeoJson, shapesState, selectedAnalysisId, checksState, reloadChecks, showOnMap, plotSpotHistory } = useWorkspace();
  const [kind, setKind] = useState<SpotKind | 'all'>(compact ? 'all' : 'loss');
  const [largestFirst, setLargestFirst] = useState(true);
  const [most, setMost] = useState(PAGE);
  const spots = useMemo(() => spotsOf(drawnGeoJson, kind, largestFirst), [drawnGeoJson, kind, largestFirst]);

  // the list of the check before stays readable until the new one is here, but its numbers mean other spots now
  const waiting = !analysisGeoJson;

  if (!drawnGeoJson) {
    if (!selectedAnalysisId && checksState !== 'loading') return <Nothing title={say('No satellite check yet, so no marked spots.', 'এখনো কোনো পর্যবেক্ষণ নেই, তাই চিহ্নিত জায়গাও নেই।')} />;
    if (shapesState === 'error' || shapesState === 'missing') return <Problem message={say('The marked spots could not be loaded.', 'চিহ্নিত জায়গা আনা যায়নি।')} onRetry={reloadChecks} />;
    return <Waiting>{say('Fetching the marked spots…', 'চিহ্নিত জায়গা আনা হচ্ছে…')}</Waiting>;
  }
  const shown = spots.slice(0, compact ? SHORT : most);
  const show = (spot: Spot) => {
    const { lat, lng } = insideOf(spot);
    // as close as the whole spot fits into the free part of the map
    const zoom = Math.max(11, Math.min(16, Math.log2((156_543 * Math.cos((lat * Math.PI) / 180) * SPOT_PIXELS) / spot.metres)));
    (onShow || showOnMap)(lat, lng, zoom, spot.index);
  };

  if (compact)
    return shown.length ? (
      <ol aria-label={say('Largest marked spots', 'সবচেয়ে বড় চিহ্নিত জায়গা')} aria-busy={waiting} className={`-mx-2 transition-opacity duration-300 ${waiting ? 'opacity-50' : ''}`}>
        {shown.map((spot) => (
          <li key={spot.index}>
            <button type="button" disabled={waiting} onClick={() => show(spot)} className="group flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/[0.07]">
              <SpotPicture spot={spot} size={52} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-2xs font-semibold text-mist">
                  <LegendMark {...LOSS_AND_GAIN[spot.kind]} />
                  {kindName(spot.kind)}
                </span>
                <span className="tabular mt-0.5 block text-[15px] font-bold leading-snug text-foam">{hectares(spot.areaM2)}</span>
              </span>
              <Crosshair className="h-4 w-4 shrink-0 text-haze transition-colors group-hover:text-foam" aria-hidden="true" />
              <span className="sr-only">{say('Show on the map', 'মানচিত্রে দেখান')}</span>
            </button>
          </li>
        ))}
      </ol>
    ) : (
      <NoSpots />
    );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Choice
          label={say('Which spots', 'কোন জায়গাগুলো')}
          size="small"
          value={kind}
          onChange={(next) => {
            setKind(next);
            setMost(PAGE);
          }}
          options={[
            { value: 'loss', label: kindName('loss') },
            { value: 'gain', label: kindName('gain') },
            { value: 'all', label: say('All', 'সব') },
          ]}
        />
        <button
          type="button"
          onClick={() => setLargestFirst((l) => !l)}
          aria-label={largestFirst ? say('Largest first. Switch to smallest first', 'বড়গুলো আগে। ছোটগুলো আগে দেখতে চাপুন') : say('Smallest first. Switch to largest first', 'ছোটগুলো আগে। বড়গুলো আগে দেখতে চাপুন')}
          className="btn btn-sm btn-quiet"
        >
          {largestFirst ? <ArrowDownWideNarrow className="h-4 w-4" aria-hidden="true" /> : <ArrowUpNarrowWide className="h-4 w-4" aria-hidden="true" />}
          {largestFirst ? say('Largest first', 'বড়গুলো আগে') : say('Smallest first', 'ছোটগুলো আগে')}
        </button>
      </div>
      {shown.length === 0 && <NoSpots className="mt-5" />}
      <ol aria-label={say('Marked spots', 'চিহ্নিত জায়গা')} aria-busy={waiting} className="mt-3 divide-y divide-white/[0.08]">
        {shown.map((spot, i) => {
          const at = insideOf(spot);
          return (
            <li key={spot.index} className="flex gap-4 py-3.5">
              <SpotPicture spot={spot} size={92} />
              <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-5">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-xs font-semibold text-mist">
                    <span className="tabular text-haze">{i + 1}</span>
                    <LegendMark {...LOSS_AND_GAIN[spot.kind]} />
                    {kindName(spot.kind)}
                  </p>
                  <p className="mt-0.5 text-lg font-bold leading-snug tracking-[-0.01em] text-foam">{hectares(spot.areaM2)}</p>
                  <p className="tabular text-xs text-haze">
                    {spot.areaM2 !== null && <span className="mr-3 inline-block">{localUnits(spot.areaM2)}</span>}
                    <span className="inline-block">
                      {at.lat.toFixed(4)}°N, {at.lng.toFixed(4)}°E
                    </span>
                  </p>
                </div>
                <div className="mt-2 flex shrink-0 flex-wrap gap-2 sm:mt-0">
                  <button type="button" disabled={waiting} onClick={() => show(spot)} className="btn btn-sm btn-quiet max-[720px]:min-h-[40px]">
                    <Crosshair className="h-4 w-4" aria-hidden="true" />
                    {say('Show on the map', 'মানচিত্রে দেখান')}
                  </button>
                  {spot.kind === 'loss' && selectedAnalysisId && (
                    <button type="button" disabled={waiting} onClick={() => plotSpotHistory(selectedAnalysisId, spot.index)} className="btn btn-sm btn-quiet max-[720px]:min-h-[40px]">
                      <ChartNoAxesColumn className="h-4 w-4" aria-hidden="true" />
                      {say('Two-year history', 'দুই বছরের ইতিহাস')}
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {spots.length > shown.length && (
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-mist">
          <button type="button" onClick={() => setMost((n) => n + PAGE)} className="btn btn-sm btn-quiet">
            {say('Show more', 'আরও দেখান')}
          </button>
          <span>{say(`${shown.length} of ${spots.length} spots`, `${spots.length}টির মধ্যে ${shown.length}টি`)}</span>
        </div>
      )}
    </div>
  );
}

const NoSpots = ({ className = '' }: { className?: string }) => (
  <Nothing className={className} title={say('No spots of this kind were marked.', 'এই ধরনের কোনো জায়গা চিহ্নিত হয়নি।')}>
    {say('Cloud can hide a change, so this does not prove that nothing changed.', 'মেঘে বদল ঢাকা পড়তে পারে, তাই এর মানে এই নয় যে কিছুই বদলায়নি।')}
  </Nothing>
);

const hectares = (m2: number | null): string => {
  if (m2 === null) return say('Size not known', 'আয়তন জানা নেই');
  const ha = m2 / 10_000;
  return say(`${ha >= 10 ? ha.toFixed(1) : ha.toFixed(2)} hectares`, `${ha >= 10 ? ha.toFixed(1) : ha.toFixed(2)} হেক্টর`);
};

const whole = (n: number) => Math.round(n).toLocaleString('en-US');
export const localUnits = (m2: number): string =>
  say(`${whole(m2 / DECIMAL_M2)} decimal, ${whole(m2 / KATHA_M2)} katha`, `${whole(m2 / DECIMAL_M2)} শতাংশ, ${whole(m2 / KATHA_M2)} কাঠা`);
