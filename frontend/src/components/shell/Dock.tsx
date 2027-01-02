import { LayoutGrid } from 'lucide-react';
import { say } from '../../i18n/localise';
import type { StageId } from '../../state/route.ts';
import { useWorkspace } from '../../state/Workspace';

/** The main screens. Screens for closer work (AI review, water and land, official desk) open from the last button. */
export function Dock() {
  const { stage, goTo, openDialog, dialog } = useWorkspace();
  const items: Array<{ id: StageId; label: string; short?: string }> = [
    { id: 'hero', label: say('Overview', 'সারসংক্ষেপ'), short: say('Overview', 'শুরু') },
    { id: 'globe', label: say('Pilots', 'জায়গা') },
    { id: 'map', label: say('Map', 'মানচিত্র') },
    { id: 'compare', label: say('Before / After', 'আগে / পরে') },
  ];
  const deeper = ['area', 'review', 'hydrology', 'community', 'ops'].includes(stage);
  const item = 'pill-choice min-h-[40px] whitespace-nowrap max-[720px]:!px-[clamp(5px,1.75vw,11px)] max-[720px]:!text-[clamp(11.5px,3.2vw,12.5px)]';
  return (
    <nav
      aria-label={say('Screens', 'পাতা')}
      className="glass pill-row fixed bottom-[calc(16px+var(--safe-bottom))] left-1/2 z-50 max-w-[98vw] -translate-x-1/2 !p-[5px] shadow-dock max-[720px]:!gap-0.5 min-[721px]:bottom-6 [@media(max-height:500px)_and_(min-width:600px)]:!bottom-[calc(8px+var(--safe-bottom))] print:hidden"
    >
      {items.map(({ id, label, short }) => (
        <button key={id} type="button" aria-current={stage === id ? 'page' : undefined} onClick={() => goTo(id)} className={item}>
          <span className={short ? 'max-[720px]:hidden' : ''}>{label}</span>
          {short && <span className="hidden max-[720px]:inline">{short}</span>}
        </button>
      ))}
      <button type="button" aria-haspopup="dialog" aria-pressed={dialog === 'report'} onClick={() => openDialog('report')} className={item}>
        {say('Report', 'জানান')}
      </button>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-pressed={deeper || dialog === 'more'}
        onClick={() => openDialog('more')}
        aria-label={say('More tools', 'আরও টুল')}
        title={say('More tools', 'আরও টুল')}
        className="pill-choice grid min-h-[40px] shrink-0 place-items-center !px-3 max-[720px]:!px-[clamp(8px,2.4vw,11px)]"
      >
        <LayoutGrid className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    </nav>
  );
}
