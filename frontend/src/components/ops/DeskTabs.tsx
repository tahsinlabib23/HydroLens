import { useRef } from 'react';
import { say } from '../../i18n/localise';
import { changeDesk, type DeskPart } from './deskStore.ts';

/** The index tabs of the register, standing on its first rule. Arrow keys move between them. */
export function DeskTabs({ admin, part }: { admin: boolean; part: DeskPart }) {
  const row = useRef<HTMLDivElement>(null);
  const tabs: Array<[DeskPart, string]> = [
    ['cases', say('Cases', 'কেস')],
    ['visits', say('Field visits', 'মাঠে দেখা')],
    ['log', say('Log', 'কাজের খাতা')],
    ['duties', say('Data and service', 'তথ্য ও সেবা')],
    ...(admin ? [['accounts', say('Accounts', 'অ্যাকাউন্ট')] as [DeskPart, string]] : []),
  ];
  const go = (step: number) => {
    const next = (tabs.findIndex(([id]) => id === part) + step + tabs.length) % tabs.length;
    changeDesk({ part: tabs[next][0] });
    (row.current?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="mx-auto mt-8 max-w-[1240px] px-5 sm:px-8">
      <div
        ref={row}
        role="tablist"
        aria-label={say('Parts of the desk', 'ডেস্কের অংশ')}
        className="-mx-5 flex gap-1 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') go(1);
          else if (e.key === 'ArrowLeft') go(-1);
          else return;
          e.preventDefault();
        }}
      >
        {tabs.map(([id, name]) => {
          const on = id === part;
          return (
            <button
              key={id}
              id={`desk-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="desk-panel"
              tabIndex={on ? 0 : -1}
              onClick={() => changeDesk({ part: id })}
              className={`min-h-[46px] shrink-0 whitespace-nowrap rounded-t-[10px] border border-b-0 px-5 text-[15px] font-bold transition-colors duration-300 -outline-offset-4 ${
                on ? 'border-sand-deep bg-sand-soft text-foam' : 'border-transparent text-mist hover:text-foam'
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>
      <div className="desk-rule h-2" />
    </div>
  );
}
