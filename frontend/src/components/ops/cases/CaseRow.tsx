import { useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { formatHectares, longDate } from '../../../utils/format';
import { changeDesk } from '../deskStore.ts';
import { StepMark } from '../river/StepMark';
import { CaseFile } from './CaseFile';
import { kindOfCase } from './caseKinds.ts';
import { daysBetween, daysInWords, fileNumber, isClosed, stepName, type OpsCase } from './caseSteps.ts';

/** One line of the register. Pressing it opens the case file below the line. */
export function CaseRow({ item, open, onChanged }: { item: OpsCase; open: boolean; onChanged: () => void }) {
  const { regions } = useWorkspace();
  const row = useRef<HTMLLIElement>(null);
  const place = regions.find((r) => r.id === item.region_id)?.label ?? (say(item.label || '', item.label_bn || item.label || '') || item.region_id);
  const seen = [kindOfCase(item.category), item.area_ha === null ? null : formatHectares(item.area_ha)].filter(Boolean).join(', ');
  const closed = isClosed(item.status);

  // a file opened from elsewhere on the page (a new case, the oldest one) comes into view
  useEffect(() => {
    if (!open || !row.current) return;
    const { top, bottom } = row.current.getBoundingClientRect();
    if (top < 90 || bottom > window.innerHeight) row.current.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [open]);

  return (
    <li ref={row} className={`scroll-mt-4 border-b ${open ? 'border-sand-deep bg-deep' : 'border-hair'}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => changeDesk({ openCase: open ? null : item.id })}
        className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-2.5 px-1 py-4 text-left transition-colors duration-300 -outline-offset-2 sm:px-0 sm:py-0 md:grid-cols-[92px_minmax(0,1fr)_236px_20px] lg:grid-cols-[92px_minmax(0,1fr)_148px_212px_104px_20px] xl:grid-cols-[104px_minmax(0,1fr)_190px_250px_124px_20px] ${open ? '' : 'hover:bg-white/[0.035]'}`}
      >
        <span className="tabular text-sm font-semibold tracking-wide text-sand sm:self-stretch sm:border-r sm:border-sand-deep/40 sm:py-5 sm:pl-1">
          <span className="sr-only">{say('Case', 'কেস')} </span>
          <code className="font-sans">{fileNumber(item.id)}</code>
        </span>
        <ChevronDown className={`h-5 w-5 text-haze transition-transform duration-300 sm:col-start-auto md:order-last md:self-center ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        <span className="col-span-2 min-w-0 md:col-span-1 md:py-4">
          <span className="block break-words text-[15px] font-bold leading-snug text-foam">{item.title}</span>
          <span className="mt-1 block text-[13px] leading-snug text-mist">
            {place}
            {seen && <span className="text-haze"> · {seen}</span>}
          </span>
        </span>
        <span className="hidden min-w-0 self-center text-[13px] leading-snug lg:block">
          <span className={`block break-words font-semibold ${item.assigned_officer ? 'text-foam' : 'text-place-text'}`}>{item.assigned_officer || say('No officer yet', 'এখনো কর্মকর্তা নেই')}</span>
          <span className="block text-mist">{item.assigned_agency}</span>
        </span>
        <span className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
          <StepMark step={item.status} />
          <span className="min-w-0 text-[13px] leading-snug">
            <span className={`block font-bold ${closed ? 'text-mist' : 'text-foam'}`}>{stepName(item.status)}</span>
            <span className="block text-haze lg:hidden">{item.assigned_officer || say('No officer yet', 'এখনো কর্মকর্তা নেই')}</span>
          </span>
        </span>
        <span className="tabular hidden self-center text-[13px] leading-snug lg:block">
          <span className="block text-foam">{longDate(item.created_at)}</span>
          <span className="block text-haze">{closed ? say('closed', 'বন্ধ') : say(`open ${daysInWords(daysBetween(item.created_at, Date.now()))}`, `খোলা ${daysInWords(daysBetween(item.created_at, Date.now()))}`)}</span>
        </span>
      </button>
      {open && <CaseFile item={item} place={place} onChanged={onChanged} />}
    </li>
  );
}
