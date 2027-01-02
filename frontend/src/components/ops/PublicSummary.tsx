import { useEffect, useState } from 'react';
import { api, type PublicSummaryDoc } from '../../api/client';
import { say } from '../../i18n/localise';

/** How many reports came in and what became of them, for everyone. */
export function PublicSummary() {
  const [doc, setDoc] = useState<PublicSummaryDoc | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api.getPublicSummary().then(setDoc).catch(() => setFailed(true)); }, []);
  const cell = 'px-3 py-2 text-right tabular-nums';
  const head = 'px-3 py-2 text-right font-semibold';
  return (
    <section className="bg-white border border-surface-line rounded-2xl p-5 shadow-sm space-y-3">
      <h3 className="text-base font-bold text-ink">{say('What happened to people’s reports', 'মানুষের রিপোর্টের কী হলো')}</h3>
      {failed && <p role="alert" className="text-sm text-red-800">{say('This could not be loaded. Try again later.', 'এটি আনা যায়নি। পরে আবার চেষ্টা করুন।')}</p>}
      {doc && !doc.districts.length && (
        <p className="text-sm text-ink-soft">{say('No reports or cases yet. The counts appear here when the first one comes in.', 'এখনো কোনো রিপোর্ট বা কেস নেই। প্রথমটি এলে সংখ্যা এখানে দেখা যাবে।')}</p>
      )}
      {doc && doc.districts.length > 0 && (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={say('Counts by district', 'জেলা অনুযায়ী সংখ্যা')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-line text-ink-soft">
                <th scope="col" className="px-3 py-2 text-left font-semibold">{say('District', 'জেলা')}</th>
                <th scope="col" className={head}>{say('Reports', 'রিপোর্ট')}</th>
                <th scope="col" className={head}>{say('Checked', 'দেখা হয়েছে')}</th>
                <th scope="col" className={head}>{say('Cases opened', 'কেস খোলা হয়েছে')}</th>
                <th scope="col" className={head}>{say('Being worked on', 'কাজ চলছে')}</th>
                <th scope="col" className={head}>{say('Resolved', 'সমাধান হয়েছে')}</th>
                <th scope="col" className={head}>{say('No problem found', 'সমস্যা পাওয়া যায়নি')}</th>
              </tr>
            </thead>
            <tbody>
              {doc.districts.map((d) => (
                <tr key={d.name} className="border-b border-surface-line last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-semibold text-ink">{say(d.name, d.name_bn)}</th>
                  {[d.reports, d.checked, d.cases, d.working, d.resolved, d.false_alarm].map((n, i) => <td key={i} className={cell}>{n}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {doc && doc.agencies.length > 0 && (
        <ul className="text-sm text-ink-soft space-y-1">
          {doc.agencies.map((a) => (
            <li key={a.name}><strong className="text-ink">{a.name}</strong>: {say(
              `${a.cases} case${a.cases === 1 ? '' : 's'}, ${a.working} being worked on, ${a.resolved} resolved`,
              `${a.cases}টি কেস, ${a.working}টিতে কাজ চলছে, ${a.resolved}টির সমাধান হয়েছে`)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
