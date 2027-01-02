import type { ReactNode } from 'react';
import { say } from '../../i18n/localise';
import type { Remote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { bdDateTime, longDate } from '../../utils/format';
import { ALL_CASES, changeDesk } from './deskStore.ts';
import { COUNT_RUN, lastRun } from './duties/pipelineRuns.ts';

/** The numbers the server gives for the whole country, in one line of the ledger. Each leads to where the work is. */
export function DeskNumbers({ overview }: { overview: Remote<any> }) {
  const { goTo } = useWorkspace();
  const now = overview.data;
  if (!now) return overview.state === 'error' ? <p role="alert" className="py-3 text-[13px] text-mist">{overview.message}</p> : <div className="h-[45px]" />;
  const pool = now.gov_connectors?.active_learning_pool ?? {};
  const counted = lastRun(now.recent_pipeline_runs, COUNT_RUN);
  const entries: Array<{ id: string; number: ReactNode; words: string; go: () => void }> = [
    { id: 'cases', number: now.open_cases_count, words: say(now.open_cases_count === 1 ? 'case not closed' : 'cases not closed', 'কেস এখনো খোলা'), go: () => changeDesk({ part: 'cases', everywhere: true, ...ALL_CASES }) },
    {
      id: 'reports',
      number: pool.total_field_observations,
      words: say(`field reports, ${pool.field_verified_2026_labels} confirmed`, `মাঠের রিপোর্ট, নিশ্চিত ${pool.field_verified_2026_labels}টি`),
      go: () => goTo('community'),
    },
    { id: 'checks', number: pool.saved_multi_season_analyses, words: say('saved satellite checks', 'সংরক্ষিত স্যাটেলাইট পর্যবেক্ষণ'), go: () => goTo('review') },
    {
      id: 'counted',
      number: null,
      words: counted ? say(`Places last counted ${longDate(counted.created_at)}, ${bdDateTime(counted.created_at).slice(11)}`, `এলাকা শেষ গোনা ${longDate(counted.created_at)}, ${bdDateTime(counted.created_at).slice(11)}`) : say('Places not counted yet', 'এলাকা এখনো গোনা হয়নি'),
      go: () => changeDesk({ part: 'duties' }),
    },
  ];
  return (
    <ul aria-label={say('The whole country now', 'এখন সারা দেশে')} className="grid grid-cols-2 gap-x-4 lg:flex lg:gap-x-0 lg:divide-x lg:divide-hair">
      {entries.map(({ id, number, words, go }) => (
        <li key={id} className="lg:px-6 lg:first:pl-0">
          <button type="button" onClick={go} className="group tabular flex min-h-[44px] items-center gap-2 text-left text-[13px] leading-snug text-mist transition-colors hover:text-foam">
            {number !== null && <strong className="min-w-[20px] text-[17px] lg:min-w-0 font-extrabold text-foam">{number ?? '—'}</strong>}
            <span className="underline-offset-4 group-hover:underline">{words}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
