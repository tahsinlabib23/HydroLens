import { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { api, type FieldCheckRow, type FieldSpot } from '../../api/client';
import { say } from '../../i18n/localise';
import { dhakaIsoDate } from '../../utils/format';

/** Officials enter what was found at a spot from the printed check sheet. Everyone sees only the counts. */
export function FieldChecks({ onSaved }: { onSaved: () => void }) {
  const lang = say('en', 'bn') as 'en' | 'bn';
  const today = dhakaIsoDate(new Date().toISOString());
  const [code, setCode] = useState('');
  const [spot, setSpot] = useState<FieldSpot | null>(null);
  const [outcome, setOutcome] = useState('');
  const [day, setDay] = useState(today);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [score, setScore] = useState<{ en: string; bn: string } | null>(null);
  const [rows, setRows] = useState<FieldCheckRow[]>([]);

  const load = () => {
    api.getFieldScore().then((s) => setScore(s.text)).catch(() => {});
    api.getFieldChecks().then(setRows).catch(() => {});
  };
  useEffect(load, []);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (err: any) {
      setMessage({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const find = (e: React.FormEvent) => {
    e.preventDefault();
    setSpot(null);
    setOutcome('');
    run(async () => setSpot(await api.getFieldSpot(code.trim())));
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!spot || !outcome) return;
    run(async () => {
      await api.addFieldCheck({ code: spot.code, outcome, checked_on: day, note: note.trim() || null });
      setMessage({ text: say('Saved. Thank you.', 'রাখা হয়েছে। ধন্যবাদ।'), bad: false });
      setSpot(null);
      setCode('');
      setOutcome('');
      setNote('');
      load();
      onSaved();
    });
  };

  const field = 'mt-1 w-full h-11 px-3 rounded-lg border border-slate-400 text-base bg-white text-ink';
  return (
    <section className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
      <div className="flex items-start gap-3">
        <ClipboardCheck className="w-6 h-6 text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h3 className="text-base font-bold text-ink">{say('What was found on the ground', 'মাঠে গিয়ে কী পাওয়া গেছে')}</h3>
          <p className="text-sm text-ink-soft">{say('Print a check sheet under Find My Area, visit the spots, then enter each code here.', '“আমার এলাকা” পাতা থেকে কাগজ ছাপান, জায়গাগুলো দেখুন, তারপর প্রতিটি কোড এখানে লিখুন।')}</p>
          {score && <p className="text-sm font-semibold text-ink mt-1">{score[lang]}</p>}
        </div>
      </div>
      <form onSubmit={find} className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-semibold text-ink-soft flex-1 min-w-[180px] max-w-xs">
          {say('Code from the sheet', 'কাগজের কোড')}
          <input value={code} onChange={(e) => setCode(e.target.value)} required maxLength={16} placeholder="B-7K3PQX" autoComplete="off" className={`${field} uppercase`} />
        </label>
        <button type="submit" disabled={busy} className="h-11 px-4 rounded-lg border border-brand-600 text-brand-700 text-sm font-bold hover:bg-brand-50 disabled:opacity-60">{say('Find the spot', 'জায়গাটি খুঁজুন')}</button>
      </form>
      {spot && (
        <form onSubmit={save} className="space-y-3 rounded-xl bg-surface-sunk p-4">
          <p className="text-sm text-ink"><strong>{spot[`name_${lang}`]}</strong>, {spot[`where_${lang}`]}<br />{spot[`why_${lang}`]}</p>
          <fieldset className="space-y-1">
            <legend className="text-sm font-bold text-ink">{say('What did you find?', 'কী দেখলেন?')}</legend>
            {spot.outcomes.map((o) => (
              <label key={o.id} className="flex items-center gap-2.5 min-h-[40px] text-base text-ink">
                <input type="radio" name="outcome" required checked={outcome === o.id} onChange={() => setOutcome(o.id)} className="w-5 h-5 shrink-0" />{o[lang]}
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3">
            <label className="text-sm font-semibold text-ink-soft">{say('Date of the visit', 'দেখার তারিখ')}
              <input type="date" required value={day} max={today} onChange={(e) => setDay(e.target.value)} className={field} />
            </label>
            <label className="text-sm font-semibold text-ink-soft">{say('Note (only officials see it)', 'মন্তব্য (শুধু কর্মকর্তারা দেখেন)')}
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={field} />
            </label>
          </div>
          <button type="submit" disabled={busy || !outcome} className="h-11 px-5 rounded-lg bg-brand-600 text-white text-sm font-bold hover:bg-brand-700 disabled:opacity-60">{say('Save', 'রাখুন')}</button>
        </form>
      )}
      {message && <p role={message.bad ? 'alert' : 'status'} className={`text-sm font-semibold ${message.bad ? 'text-red-800' : 'text-emerald-900'}`}>{message.text}</p>}
      {rows.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-ink min-h-[40px] flex items-center">{say('Latest visits', 'সাম্প্রতিক দেখা')}</summary>
          <ul className="divide-y divide-surface-line text-sm">
            {rows.map((r) => (
              <li key={r.id} className="py-2">
                <strong>{r.spot_code}</strong> · {r.checked_on} · {r.actor_name}<br />{r[`outcome_${lang}`]}{r.note && <><br />{r.note}</>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
