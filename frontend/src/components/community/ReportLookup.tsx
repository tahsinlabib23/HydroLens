import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { latinDigits } from '../../utils/numbers';
import { myReportCodes } from '../../utils/outbox';
import { REPORT_STEPS } from '../../utils/reportProgress';

/** What became of a report, for the person who has its code. Codes sent from this browser are offered as buttons. */
export function ReportLookup({ sent }: { sent: string | null }) {
  const [mine, setMine] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<{ code: string; progress: string; day: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setMine(myReportCodes()), [sent]);

  const look = async (typed: string) => {
    const code = latinDigits(typed).replace(/[\s-]/g, '').toUpperCase();
    setAnswer(null);
    setProblem('');
    if (!/^[0-9A-F]{8}$/.test(code)) {
      setProblem(say('The code has 8 letters and digits, for example 3F9A01BC.', 'কোডে ৮টি অক্ষর ও সংখ্যা থাকে, যেমন 3F9A01BC।'));
      return;
    }
    setBusy(true);
    try {
      const r = await api.getReportProgress(code);
      setAnswer({ code, progress: r.progress, day: r.sent_on });
    } catch (err: any) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  };

  const step = answer && REPORT_STEPS[answer.progress];
  return (
    <section className="bg-white border border-surface-line rounded-2xl p-5 shadow-sm space-y-3 text-sm">
      <h3 className="text-base font-bold text-ink">{say('What happened to my report?', 'আমার রিপোর্টের কী হলো?')}</h3>
      <form onSubmit={(e) => { e.preventDefault(); look(text); }} className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} aria-label={say('Report code', 'রিপোর্টের কোড')} placeholder={say('Report code', 'রিপোর্টের কোড')}
          autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={12} className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl border border-slate-300 text-base text-ink" />
        <button type="submit" disabled={busy} className="min-h-[44px] px-4 rounded-xl bg-brand-600 text-white font-bold hover:bg-brand-700 disabled:opacity-50">{say('Look', 'দেখুন')}</button>
      </form>
      {mine.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ink-soft">{say('Sent from here:', 'এখান থেকে পাঠানো:')}</span>
          {mine.map((c) => (
            <button key={c} type="button" disabled={busy} onClick={() => look(c)} className="min-h-[44px] px-3 rounded-lg border border-slate-300 font-mono hover:bg-slate-50"><code>{c}</code></button>
          ))}
        </div>
      )}
      {step && answer && (
        <p role="status" className={`rounded-xl border px-3 py-2 font-semibold ${step.cls}`}>
          <code>{answer.code}</code> ({say('sent', 'পাঠানো')} {answer.day}): {say(...step.text)}
        </p>
      )}
      {problem && <p role="alert" className="text-red-800">{problem}</p>}
    </section>
  );
}
