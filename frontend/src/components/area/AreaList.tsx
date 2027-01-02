import { ChevronRight } from 'lucide-react';
import type { AreaBrief } from '../../api/client';
import { say } from '../../i18n/localise';

export const kindWord = (kind: AreaBrief['kind']): string =>
  ({
    union: say('union', 'ইউনিয়ন'),
    upazila: say('upazila', 'উপজেলা'),
    district: say('district', 'জেলা'),
    place: say('watched place', 'নজরদারির এলাকা'),
  })[kind];

/** Areas to choose from, one under the other, each with how many warnings it has. */
export function AreaList({ rows, onOpen, columns = false }: { rows: AreaBrief[]; onOpen: (id: string) => void; columns?: boolean }) {
  return (
    <ul className={columns ? 'gap-x-10 sm:columns-2' : ''}>
      {rows.map((a) => (
        <li key={a.id} className="break-inside-avoid border-b border-hair">
          <button type="button" onClick={() => onOpen(a.id)} className="group flex min-h-[56px] w-full items-center gap-3 py-2.5 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold leading-snug text-foam transition-colors group-hover:text-accent-text">{say(a.name, a.name_bn)}</span>
              <span className="mt-0.5 block text-xs text-mist">{[kindWord(a.kind), say(a.within, a.within_bn)].filter(Boolean).join(', ')}</span>
            </span>
            {a.warnings > 0 && <span className="tabular shrink-0 text-xs font-semibold text-place-text">{say(`${a.warnings} warning${a.warnings === 1 ? '' : 's'}`, `${a.warnings}টি সতর্কতা`)}</span>}
            <ChevronRight className="h-4 w-4 shrink-0 text-haze transition-transform duration-300 ease-river group-hover:translate-x-0.5" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
