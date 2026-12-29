import { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { api, type Account, type Role } from '../../api/client';
import { say } from '../../i18n/localise';
import { bdDateTime } from '../../utils/format';

export const ROLE_NAMES: Record<Role, [string, string]> = {
  field_inspector: ['Field inspector', 'মাঠ পরিদর্শক'],
  upazila_reviewer: ['Reviewer', 'পর্যালোচক'],
  agency_admin: ['Admin', 'অ্যাডমিন'],
};
const ROLE_HELP: Array<[Role, string, string]> = [
  ['field_inspector', 'opens cases, checks places and writes notes.', 'কেস খোলেন, জায়গা দেখেন ও মন্তব্য লেখেন।'],
  ['upazila_reviewer', 'also assigns and closes cases, and checks citizen reports.', 'এ ছাড়াও দায়িত্ব দেন, কেস বন্ধ করেন ও নাগরিক রিপোর্ট যাচাই করেন।'],
  ['agency_admin', 'also manages these accounts.', 'এ ছাড়াও এই অ্যাকাউন্টগুলো চালান।'],
];
const field = 'mt-1 w-full min-h-10 px-2.5 rounded-lg border border-slate-300 text-sm bg-white text-slate-900';
const small = 'min-h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50';

export function AccountsPanel({ myId, onChanged }: { myId: string; onChanged: () => void }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [agency, setAgency] = useState('');
  const [role, setRole] = useState<Role>('field_inspector');
  const [given, setGiven] = useState<{ username: string; password: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null); // the account whose password reset waits for a yes
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.getAccounts().then(setAccounts).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (err: any) {
      setError(err.message);
    }
    await load();
    setBusy(false);
  };
  const roleOptions = (Object.keys(ROLE_NAMES) as Role[]).map((r) => <option key={r} value={r}>{say(...ROLE_NAMES[r])}</option>);

  return (
    <section className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4" aria-labelledby="accounts-title">
      <div>
        <h3 id="accounts-title" className="text-base font-bold text-ink">{say('Accounts', 'অ্যাকাউন্ট')}</h3>
        <ul className="text-xs text-slate-600 mt-1 space-y-0.5">
          {ROLE_HELP.map(([r, en, bn]) => <li key={r}><strong>{say(...ROLE_NAMES[r])}</strong> {say(en, bn)}</li>)}
        </ul>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const made = await api.addAccount({ username, name, agency, role });
            setGiven({ username: made.account.username, password: made.temporary_password });
            setUsername('');
            setName('');
            setAgency('');
          });
        }}
        className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-5 gap-2.5 items-end bg-slate-50 border border-slate-200 rounded-xl p-3.5"
      >
        <label className="text-xs font-semibold text-slate-700">{say('Full name', 'পুরো নাম')}
          <input required value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} className={field} />
        </label>
        <label className="text-xs font-semibold text-slate-700">{say('Login name (English letters)', 'লগইন নাম (ইংরেজি অক্ষর)')}
          <input required value={username} maxLength={40} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setUsername(e.target.value)} className={field} />
        </label>
        <label className="text-xs font-semibold text-slate-700">{say('Agency', 'সংস্থা')}
          <input value={agency} maxLength={80} autoComplete="off" onChange={(e) => setAgency(e.target.value)} className={field} />
        </label>
        <label className="text-xs font-semibold text-slate-700">{say('Role', 'ভূমিকা')}
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={field}>{roleOptions}</select>
        </label>
        <button type="submit" disabled={busy} className="min-h-10 px-3 rounded-lg bg-brand-600 text-white text-sm font-bold hover:bg-brand-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5">
          <UserPlus className="w-4 h-4" aria-hidden="true" />{say('Add account', 'অ্যাকাউন্ট দিন')}
        </button>
      </form>

      {error && <p role="alert" className="text-sm font-semibold text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      {given && (
        <div role="status" className="text-sm bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-1.5 text-amber-950">
          <p>{say(`Temporary password for ${given.username}:`, `${given.username} এর সাময়িক পাসওয়ার্ড:`)} <code className="font-bold text-base select-all">{given.password}</code></p>
          <p>{say('Give it to them in person or by phone. It is shown only now. They must choose their own password when they log in.',
            'সরাসরি বা ফোনে জানান। এটি শুধু এখনই দেখা যাবে। লগইন করার পর নিজের পাসওয়ার্ড দিতে হবে।')}</p>
          <button type="button" onClick={() => setGiven(null)} className={small}>{say('Done, hide it', 'হয়েছে, লুকান')}</button>
        </div>
      )}

      <ul className="space-y-2">
        {accounts.map((a) => (
          <li key={a.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <strong className="text-sm text-slate-900 break-words">{a.name}</strong>
              {!a.active && <span className="ml-2 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-800 font-bold">{say('Blocked', 'বন্ধ')}</span>}
              <div className="text-slate-600 break-words"><code>{a.username}</code>{a.agency ? ` · ${a.agency}` : ''}</div>
              <div className="text-slate-500">{a.last_login_at ? say(`Last login ${bdDateTime(a.last_login_at)}`, `শেষ লগইন ${bdDateTime(a.last_login_at)}`) : say('Has not logged in yet', 'এখনো লগইন করেননি')}</div>
            </div>
            {a.id === myId ? (
              <span className="font-semibold text-slate-600">{say(`${ROLE_NAMES[a.role][0]} (you)`, `${ROLE_NAMES[a.role][1]} (আপনি)`)}</span>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label={say(`Role of ${a.name}`, `${a.name} এর ভূমিকা`)} value={a.role} disabled={busy}
                  onChange={(e) => run(() => api.changeAccount(a.id, { role: e.target.value as Role }))} className={small}>{roleOptions}</select>
                <button type="button" disabled={busy} className={small} onClick={() => {
                  if (asking !== a.id) { setAsking(a.id); return; }
                  setAsking(null);
                  run(async () => setGiven({ username: a.username, password: (await api.resetPassword(a.id)).temporary_password }));
                }}>{asking === a.id ? say('Yes, make a new password', 'হ্যাঁ, নতুন পাসওয়ার্ড দিন') : say('Reset password', 'পাসওয়ার্ড বদলে দিন')}</button>
                <button type="button" disabled={busy} className={small} onClick={() => run(() => api.changeAccount(a.id, { active: !a.active }))}>
                  {a.active ? say('Block', 'বন্ধ করুন') : say('Unblock', 'চালু করুন')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
