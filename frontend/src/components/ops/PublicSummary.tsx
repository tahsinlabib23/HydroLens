import { api, type PublicSummaryDoc } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { agencyName } from './agencies.ts';
import { Nothing, WhenReady } from '../ui/Notes';

/** How many reports came in and what became of them. Counts only, so everyone may see them. */
export function PublicSummary() {
  const summary = useRemote<PublicSummaryDoc>('public-summary', api.getPublicSummary);
  return (
    <section aria-labelledby="summary-title" className="mt-14 border-t border-line pt-8">
      <h2 id="summary-title" className="text-xl font-extrabold tracking-[-0.01em] text-foam">
        {say('What happened to people’s reports', 'মানুষের রিপোর্টের কী হলো')}
      </h2>
      <div className="mt-4">
        <WhenReady of={summary}>{(doc) => (doc.districts.length ? <Counts doc={doc} /> : <Nothing title={say('No reports or cases yet. The counts appear here when the first one comes in.', 'এখনো কোনো রিপোর্ট বা কেস নেই। প্রথমটি এলে সংখ্যা এখানে দেখা যাবে।')} />)}</WhenReady>
      </div>
    </section>
  );
}

function Counts({ doc }: { doc: PublicSummaryDoc }) {
  const columns = [
    say('Reports', 'রিপোর্ট'),
    say('Checked', 'দেখা হয়েছে'),
    say('Cases opened', 'কেস খোলা হয়েছে'),
    say('Being worked on', 'কাজ চলছে'),
    say('Resolved', 'সমাধান হয়েছে'),
    say('No problem found', 'সমস্যা পাওয়া যায়নি'),
  ];
  return (
    <>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={say('Counts by district', 'জেলা অনুযায়ী সংখ্যা')}>
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b-2 border-sand-deep align-bottom text-xs text-mist">
              <th scope="col" className="py-2.5 pr-3 text-left font-semibold">
                {say('District', 'জেলা')}
              </th>
              {columns.map((name) => (
                <th key={name} scope="col" className="px-3 py-2.5 text-right font-semibold">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doc.districts.map((d) => (
              <tr key={d.name} className="border-b border-hair">
                <th scope="row" className="py-3 pr-3 text-left font-bold text-foam">
                  {say(d.name, d.name_bn)}
                </th>
                {[d.reports, d.checked, d.cases, d.working, d.resolved, d.false_alarm].map((n, i) => (
                  <td key={i} className={`tabular px-3 py-3 text-right ${n ? 'text-foam' : 'text-haze'}`}>
                    {n}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {doc.agencies.length > 0 && (
        <ul className="mt-5 space-y-1.5 text-sm text-mist">
          {doc.agencies.map((a) => (
            <li key={a.name}>
              <strong className="text-foam">{agencyName(a.name)}</strong>:{' '}
              {say(`${a.cases} case${a.cases === 1 ? '' : 's'}, ${a.working} being worked on, ${a.resolved} resolved`, `${a.cases}টি কেস, ${a.working}টিতে কাজ চলছে, ${a.resolved}টির সমাধান হয়েছে`)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
