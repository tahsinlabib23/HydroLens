import { useEffect } from 'react';
import { ExternalLink, X, ZoomIn } from 'lucide-react';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import { say } from '../../../i18n/localise';
import { LEVEL_COLOURS, MAP_COLOURS } from '../layerCatalog';
import { ListenButton } from '../../common/ListenButton';
import type { FeatureAction, FeatureCard, LegendRow, MapPick } from '../mapTypes';
import { LegendMark } from './LegendMark';

const MARK: Record<FeatureCard['tone'], { colour: string; mark: LegendRow['mark'] }> = {
  loss: { colour: MAP_COLOURS.loss, mark: 'hatch' },
  gain: { colour: MAP_COLOURS.gain, mark: 'waves' },
  ai: { colour: MAP_COLOURS.ai, mark: 'dashed' },
  water: { colour: MAP_COLOURS.water, mark: 'line' },
  wetland: { colour: MAP_COLOURS.wetland, mark: 'waves' },
  risk: { colour: LEVEL_COLOURS[1], mark: 'line' },
  report: { colour: MAP_COLOURS.report, mark: 'pin' },
  place: { colour: MAP_COLOURS.place, mark: 'dot' },
  zone: { colour: MAP_COLOURS.zone, mark: 'dashed' },
};

const actionName = (action: FeatureAction): string =>
  ({
    compare: () => say('Compare images', 'ছবি তুলনা করুন'),
    history: () => say('Two-year history', 'দুই বছরের ইতিহাস'),
    zoom: () => say('Zoom to it', 'কাছে গিয়ে দেখুন'),
    report: () => say('Report what you see here', 'এখানে যা দেখছেন জানান'),
    'open-place': () => say('Open this place', 'এই এলাকা খুলুন'),
  })[action.do]();

export interface EvidenceCardProps {
  pick: MapPick;
  onAction: (action: FeatureAction) => void;
  onClose: () => void;
}

/** What was pressed on the map, in words: what was seen, how sure it is, and what can be done about it. */
export function EvidenceCard({ pick, onAction, onClose }: EvidenceCardProps) {
  const { card } = pick;
  const box = useDialogFocus<HTMLDivElement>(true, onClose, false);
  // another spot was pressed while the card was open: read the new one from its beginning
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    box.current?.querySelector('[data-words]')?.scrollTo({ top: 0 });
  }, [pick.key]);
  // the way there is a small button, so that two clear choices are left at the bottom
  const zoom = card.actions.length > 1 ? card.actions.find((a) => a.do === 'zoom') : undefined;
  const offers = card.actions.filter((a) => a !== zoom);
  const primary = offers.find((a) => a.do === 'compare' || a.do === 'open-place') || offers.at(0);
  const others = offers.filter((a) => a !== primary);
  const mark = card.mark || MARK[card.tone];
  return (
    <div
      ref={box}
      role="dialog"
      aria-labelledby="evidence-title"
      className="glass sheet-in flex max-h-full w-full flex-col overflow-hidden rounded-[20px] !bg-[rgba(6,20,23,0.86)] shadow-dock max-[720px]:rounded-[22px]"
    >
      <header className="flex items-start gap-3 pl-5 pr-2 pt-3">
        <span className="mt-2">
          <LegendMark colour={mark.colour} mark={mark.mark} />
        </span>
        <h2 id="evidence-title" data-autofocus tabIndex={-1} className="min-w-0 flex-1 rounded py-1 text-base font-bold leading-snug text-foam">
          {card.title}
        </h2>
        {zoom && (
          <button type="button" onClick={() => onAction(zoom)} aria-label={actionName(zoom)} title={actionName(zoom)} className="btn-icon -mr-2 !h-10 !w-10">
            <ZoomIn className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label={say('Close', 'বন্ধ করুন')} className="btn-icon !h-10 !w-10">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </header>
      <div data-words className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-1">
        {card.photo && <img src={card.photo.url} alt={card.photo.alt} loading="lazy" className="mb-2.5 mt-1 max-h-44 w-full rounded-xl object-cover" />}
        {card.text && <p className="text-[13.5px] leading-[1.55] text-mist">{card.text}</p>}
        {card.facts.length > 0 && (
          <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-hair pt-2.5 text-[13px]">
            {card.facts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-haze">{label}</dt>
                <dd className="tabular min-w-0 break-words font-semibold text-foam">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {card.caution && <p className="mt-2.5 text-xs font-semibold leading-relaxed text-place-text">{card.caution}</p>}
        <ListenButton key={pick.key} className="mt-3" about={card.title} text={[card.title, card.text, ...card.facts.map(([label, value]) => `${label}: ${value}`), card.caution].filter(Boolean).map((part) => `${part!.replace(/[.।]$/, '')}${say('.', '।')}`).join(' ')} />
        {(card.source || card.link) && (
          <p className="mt-2 flex flex-wrap gap-x-3 text-2xs text-haze">
            {card.source && (
              <span>
                {say('Source', 'উৎস')}: {card.source}
              </span>
            )}
            {card.link && (
              <a href={card.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-text underline underline-offset-2">
                {card.link.label}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </p>
        )}
      </div>
      {primary && (
        <footer className="flex flex-wrap gap-2 px-5 pb-4 pt-3">
          <button type="button" onClick={() => onAction(primary)} className="btn btn-primary !min-h-[42px] flex-1 whitespace-nowrap !px-4 text-[13.5px]">
            {actionName(primary)}
          </button>
          {others.map((action) => (
            <button key={action.do} type="button" onClick={() => onAction(action)} className="btn btn-quiet !min-h-[42px] flex-1 whitespace-nowrap !px-4 text-[13.5px]">
              {actionName(action)}
            </button>
          ))}
        </footer>
      )}
    </div>
  );
}
