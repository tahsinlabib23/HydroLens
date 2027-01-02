import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { bdDateTime } from '../../utils/format';

const STATE: Record<string, [string, string]> = {
  finished: ['Last run finished', 'শেষবার ঠিকভাবে হয়েছে'], running: ['Running now', 'এখন চলছে'], failed: ['Last run failed', 'শেষবার হয়নি'],
  interrupted: ['Last run stopped halfway', 'শেষবার মাঝপথে থেমেছে'], never_run: ['Has never run', 'এখনো একবারও চলেনি'],
};

/** Is the site itself in order? From /api/v1/health/ops, for reviewers and admins. */
export function SystemHealth() {
  const [doc, setDoc] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api.getOpsHealth().then(setDoc).catch(() => setFailed(true)); }, []);
  if (failed) return <p role="alert" className="text-sm text-red-800">{say('The state of the site could not be loaded.', 'সাইটের অবস্থা আনা যায়নি।')}</p>;
  if (!doc) return <p role="status" className="text-sm">{say('Checking the site…', 'সাইট দেখা হচ্ছে…')}</p>;
  const bad = (...starts: string[]) => (doc.problems as string[]).filter((p) => starts.some((s) => p.startsWith(s)));
  const steps = Object.entries(doc.refresh.steps as Record<string, { status: string }>).filter(([, s]) => s.status === 'failed').map(([n]) => n);
  const maps = Object.entries(doc.maps as Record<string, { state: string }>).filter(([, m]) => m.state !== 'ok').map(([n]) => n);
  const models = (doc.models.files as Array<{ file: string; state: string }>).filter((m) => m.state !== 'match').map((m) => m.file);
  const when = (at?: string | null) => (at ? bdDateTime(at) : '');
  const cards: Array<{ name: [string, string]; ok: boolean; line: string; more?: string }> = [
    { name: ['Weekly update', 'সাপ্তাহিক হালনাগাদ'], ok: !bad('Weekly refresh', 'Refresh step').length,
      line: `${say(...(STATE[doc.refresh.state] || ['Unknown', 'অজানা']))} ${when(doc.refresh.ended || doc.refresh.started)}`,
      more: steps.length ? `${say('Parts that failed:', 'যে অংশ হয়নি:')} ${steps.join(', ')}` : undefined },
    { name: ['Backup copy', 'ব্যাকআপ কপি'], ok: !bad('No database backup', 'Last database backup').length,
      line: doc.backup ? `${say('Last one:', 'সর্বশেষ:')} ${when(doc.backup.at)}` : say('None yet', 'এখনো নেই') },
    { name: ['Map files', 'মানচিত্রের ফাইল'], ok: !maps.length, line: maps.length ? maps.join(', ') : say('All there', 'সব আছে') },
    { name: ['Prediction models', 'পূর্বাভাসের মডেল'], ok: !bad('Model').length,
      line: models.length ? models.join(', ') : doc.models.manifest ? say(`${doc.models.files.length} files unchanged`, `${doc.models.files.length}টি ফাইল ঠিক আছে`) : say('The list is missing', 'তালিকাটি নেই') },
  ];
  return (
    <section className="bg-white border border-surface-line rounded-2xl p-5 shadow-sm space-y-3">
      <h3 className="text-base font-bold text-ink">{say('Is the site in order?', 'সাইট ঠিক আছে কি?')}</h3>
      <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {cards.map((c) => (
          <li key={c.name[0]} className={`rounded-xl border p-3 text-sm ${c.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-950' : 'bg-amber-50 border-amber-300 text-amber-950'}`}>
            <div className="font-bold flex items-center gap-2">
              {c.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" /> : <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />}
              {say(...c.name)}<span className="ml-auto">{c.ok ? say('Good', 'ভালো') : say('Needs attention', 'দেখা দরকার')}</span>
            </div>
            <p className="mt-1 break-words">{c.line}</p>
            {c.more && <p className="break-words">{c.more}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
