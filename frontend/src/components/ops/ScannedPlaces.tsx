import { useCallback, useEffect, useState } from 'react';
import { api, type ScannedPlace } from '../../api/client';
import { say } from '../../i18n/localise';
import { bdDateTime } from '../../utils/format';

const STATE: Record<ScannedPlace['state'], [string, string, string]> = {
  waiting: ['Waiting for approval', 'অনুমোদনের অপেক্ষায়', 'bg-amber-100 text-amber-900'],
  listed: ['On the list', 'তালিকায় আছে', 'bg-emerald-50 text-emerald-900'],
  removed: ['Removed', 'সরানো হয়েছে', 'bg-slate-100 text-slate-700'],
};
const button = 'min-h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50';

/** Places added with "Scan Anywhere": an official decides which ones everybody sees. */
export function ScannedPlaces({ onChanged }: { onChanged: () => void }) {
  const [places, setPlaces] = useState<ScannedPlace[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.getScannedPlaces().then(setPlaces).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const change = async (id: string, listed: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api.setPlaceListed(id, listed);
      onChanged();
    } catch (err: any) {
      setError(err.message);
    }
    await load();
    setBusy(false);
  };

  return (
    <section className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3" aria-labelledby="scanned-title">
      <div>
        <h3 id="scanned-title" className="text-base font-bold text-ink">{say('Scanned places', 'স্ক্যান করা জায়গা')}</h3>
        <p className="text-xs text-slate-600 mt-1">
          {say('A place a visitor scans is shown to everyone, and checked every week, only after you approve it. A removed place keeps its checks and cases.',
            'দর্শকের স্ক্যান করা জায়গা আপনি অনুমোদন করলে তবেই সবাই দেখে ও প্রতি সপ্তাহে পরীক্ষা হয়। সরানো জায়গার পরীক্ষা ও কেস রয়ে যায়।')}
        </p>
      </div>
      {error && <p role="alert" className="text-xs text-red-800">{error}</p>}
      {!places.length && <p className="text-xs text-slate-600">{say('No scanned places yet.', 'এখনো কোনো স্ক্যান করা জায়গা নেই।')}</p>}
      <ul className="divide-y divide-slate-100">
        {places.map((p) => {
          const [en, bangla, colour] = STATE[p.state];
          return (
            <li key={p.id} className="py-2 flex flex-wrap items-center gap-2 text-sm">
              <div className="flex-1 min-w-[12rem]">
                <div className="font-semibold text-slate-900">{say(p.label, p.label_bn || p.label)}</div>
                <div className="text-xs text-slate-600">{say(p.district, p.district_bn || p.district)} · {bdDateTime(p.created_at)}</div>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${colour}`}>{say(en, bangla)}</span>
              {p.state !== 'listed' && (
                <button type="button" disabled={busy} className={button} onClick={() => change(p.id, true)}>
                  {p.state === 'waiting' ? say('Approve', 'অনুমোদন দিন') : say('Put back', 'ফিরিয়ে আনুন')}
                </button>
              )}
              {p.state !== 'removed' && (
                <button type="button" disabled={busy} className={button} onClick={() => change(p.id, false)}>
                  {say('Remove', 'সরান')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
