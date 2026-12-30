import { useMemo, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { dhakaIsoDate, longDate } from '../../../utils/format';
import { Choice } from '../../ui/Choice';
import { Nothing, WhenReady } from '../../ui/Notes';
import { LogLine } from './LogLine';
import { kindOf, type LogEntry, type LogKind } from './logText.ts';

/** The server hands out at most this many lines, the newest ones. */
const MOST = 200;
const FIRST = 40;

/** Who did what and when, as the server wrote it down. Nobody can change or remove a line. */
export function LogBook() {
  const { regions } = useWorkspace();
  const [kind, setKind] = useState<LogKind | 'all'>('all');
  const [most, setMost] = useState(FIRST);
  const log = useRemote<LogEntry[]>('desk-log', () => api.getAuditLogs(MOST) as Promise<LogEntry[]>);
  // the log only knows the number of a case; its title says more
  const cases = useRemote('desk-log-cases', () => api.getOpsCases(undefined, MOST));

  const places = useMemo(() => new Map(regions.map((r) => [r.id, r.label])), [regions]);
  const titles = useMemo(() => new Map((cases.data ?? []).map((c) => [String(c.id), String(c.title)])), [cases.data]);

  return (
    <section aria-labelledby="log-title" className="mx-auto max-w-[1240px] px-5 pt-9 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="min-w-0 max-w-xl">
          <h2 id="log-title" className="text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
            {say('What was done, and by whom', 'কে কী করেছেন')}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-mist">
            {say('The server writes a line for every piece of work at this desk. Lines are never changed or removed.', 'এই ডেস্কের প্রতিটি কাজ সার্ভার লিখে রাখে। কোনো লেখা বদলানো বা মোছা যায় না।')}
          </p>
        </div>
        <div className="flex max-w-full items-center gap-2">
          <Choice
            label={say('Which work', 'কোন কাজ')}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setMost(FIRST);
            }}
            options={[
              { value: 'all', label: say('All', 'সব') },
              { value: 'cases', label: say('Cases', 'কেস') },
              { value: 'data', label: say('Data', 'তথ্য') },
              { value: 'accounts', label: say('Accounts', 'অ্যাকাউন্ট') },
            ]}
          />
          <button type="button" onClick={log.reload} disabled={log.state === 'loading'} aria-label={say('Read the log again', 'খাতাটি আবার আনুন')} className="btn-icon">
            <RotateCw className={`h-[18px] w-[18px] ${log.state === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-8">
        <WhenReady of={log} waiting={say('Fetching the log…', 'কাজের খাতা আনা হচ্ছে…')}>
          {(all) => {
            const fitting = kind === 'all' ? all : all.filter((entry) => kindOf(entry) === kind);
            if (!fitting.length)
              return (
                <Nothing title={say('Nothing written down yet.', 'এখনো কিছু লেখা হয়নি।')}>
                  {kind === 'all' ? null : say(`The newest ${all.length} lines have none of this kind.`, `শেষ ${all.length}টি লেখায় এ ধরনের কিছু নেই।`)}
                </Nothing>
              );
            const shown = fitting.slice(0, most);
            const days = [...new Set(shown.map((entry) => dhakaIsoDate(entry.created_at)))];
            const head = 'pb-2.5 pl-0 pr-5 text-left text-xs font-semibold text-sand';
            return (
              <>
                <table className="w-full table-fixed border-collapse text-sm">
                  <caption className="sr-only">{say('Log of the desk, newest first, in Bangladesh time', 'ডেস্কের কাজের খাতা, নতুনগুলো আগে, বাংলাদেশ সময়')}</caption>
                  <colgroup>
                    <col className="w-[62px] sm:w-[92px]" />
                    <col />
                    <col className="hidden w-[30%] md:table-column" />
                    <col className="hidden w-[20%] md:table-column" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col" className={head}>
                        {say('Time', 'সময়')}
                      </th>
                      <th scope="col" className={head}>
                        {say('What', 'কী')}
                      </th>
                      <th scope="col" className={`${head} hidden md:table-cell`}>
                        {say('About', 'কোন বিষয়ে')}
                      </th>
                      <th scope="col" className={`${head} hidden md:table-cell`}>
                        {say('Who', 'কে')}
                      </th>
                    </tr>
                  </thead>
                  {days.map((day) => {
                    const lines = shown.filter((entry) => dhakaIsoDate(entry.created_at) === day);
                    return (
                      <tbody key={day}>
                        <tr>
                          <th scope="rowgroup" colSpan={2} className="border-t-2 border-sand-deep pb-2 pl-0 pt-3 text-left text-[15px] font-bold text-foam">
                            {longDate(lines[0].created_at)}
                          </th>
                          <td colSpan={2} className="hidden border-t-2 border-sand-deep md:table-cell" />
                        </tr>
                        {lines.map((entry) => (
                          <LogLine key={entry.id} entry={entry} places={places} titles={titles} />
                        ))}
                      </tbody>
                    );
                  })}
                </table>
                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-hair pt-4">
                  {fitting.length > most && (
                    <button type="button" onClick={() => setMost(most + FIRST)} className="btn btn-quiet">
                      {say(`Show older lines (${fitting.length - most} left)`, `আরও পুরোনো দেখান (বাকি ${fitting.length - most}টি)`)}
                    </button>
                  )}
                  <p className="text-xs text-haze">
                    {all.length >= MOST ? say(`Times are Bangladesh time. The newest ${MOST} lines can be read here.`, `সময় বাংলাদেশের। এখানে সবশেষ ${MOST}টি লেখা পড়া যায়।`) : say('Times are Bangladesh time.', 'সময় বাংলাদেশের।')}
                  </p>
                </div>
              </>
            );
          }}
        </WhenReady>
      </div>
    </section>
  );
}
