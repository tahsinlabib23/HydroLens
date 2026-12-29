import { useState } from 'react';
import { KeyRound, LogIn } from 'lucide-react';
import { api, type SessionUser } from '../../api/client';
import { say } from '../../i18n/localise';
import { setUser } from '../../utils/session';

const field = 'mt-1 w-full min-h-11 px-3 rounded-lg border border-slate-300 text-sm bg-white text-slate-900';
const button = 'min-h-11 px-4 rounded-lg bg-brand-600 text-white text-sm font-bold hover:bg-brand-700 disabled:opacity-50';

function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const problem = error && <p role="alert" className="text-sm font-semibold text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>;
  return { busy, send, setError, problem };
}

export function LoginBox() {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const { busy, send, problem } = useSend();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send(async () => setUser((await api.login(name, password)).user));
      }}
      className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3 max-w-md"
    >
      <h3 className="text-base font-bold text-ink flex items-center gap-2">
        <LogIn className="w-5 h-5 text-brand-600" aria-hidden="true" />
        {say('Log in for officials', 'কর্মকর্তাদের লগইন')}
      </h3>
      <p className="text-sm text-slate-600">
        {say('Cases can name people and places, so only officials can see them. An admin gives you an account.',
          'কেসে মানুষ ও জায়গার নাম থাকতে পারে, তাই শুধু কর্মকর্তারা দেখতে পারেন। অ্যাডমিন আপনাকে অ্যাকাউন্ট দেবেন।')}
      </p>
      <label className="block text-sm font-semibold text-slate-700">
        {say('Login name', 'লগইন নাম')}
        <input required value={name} maxLength={80} autoComplete="username" autoCapitalize="none" spellCheck={false}
          onChange={(e) => setName(e.target.value)} className={field} />
      </label>
      <label className="block text-sm font-semibold text-slate-700">
        {say('Password', 'পাসওয়ার্ড')}
        <input required type="password" value={password} maxLength={128} autoComplete="current-password"
          onChange={(e) => setPassword(e.target.value)} className={field} />
      </label>
      {problem}
      <button type="submit" disabled={busy} className={button}>{busy ? say('Logging in…', 'লগইন হচ্ছে…') : say('Log in', 'লগইন করুন')}</button>
    </form>
  );
}

export function PasswordBox({ user, onDone }: { user: SessionUser; onDone?: () => void }) {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const { busy, send, setError, problem } = useSend();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (next !== again) {
          setError(say('The two new passwords are different.', 'নতুন পাসওয়ার্ড দুটি এক নয়।'));
          return;
        }
        send(async () => {
          setUser((await api.changePassword(old, next)).user);
          onDone?.();
        });
      }}
      className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3 max-w-md"
    >
      <h3 className="text-base font-bold text-ink flex items-center gap-2">
        <KeyRound className="w-5 h-5 text-brand-600" aria-hidden="true" />
        {user.must_change_password ? say('Choose your own password', 'নিজের পাসওয়ার্ড দিন') : say('Change password', 'পাসওয়ার্ড বদলান')}
      </h3>
      <p className="text-sm text-slate-600">
        {say('At least 10 characters. Three or four unrelated words work well.', 'অন্তত ১০ অক্ষর। তিন-চারটি আলাদা শব্দ দিলে ভালো।')}
      </p>
      <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
      {([
        [say('Current password', 'এখনকার পাসওয়ার্ড'), old, setOld, 'current-password'],
        [say('New password', 'নতুন পাসওয়ার্ড'), next, setNext, 'new-password'],
        [say('New password again', 'নতুন পাসওয়ার্ড আবার'), again, setAgain, 'new-password'],
      ] as const).map(([label, value, set, auto]) => (
        <label key={label} className="block text-sm font-semibold text-slate-700">
          {label}
          <input required type="password" value={value} maxLength={128} autoComplete={auto} onChange={(e) => set(e.target.value)} className={field} />
        </label>
      ))}
      {problem}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={button}>{say('Save password', 'পাসওয়ার্ড রাখুন')}</button>
        {onDone && (
          <button type="button" onClick={onDone} className="min-h-11 px-4 rounded-lg border border-slate-300 text-sm font-bold text-slate-700">
            {say('Cancel', 'বাতিল')}
          </button>
        )}
      </div>
    </form>
  );
}
