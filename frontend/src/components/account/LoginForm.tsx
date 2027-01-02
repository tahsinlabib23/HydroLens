import { useState } from 'react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { setUser } from '../../utils/session';
import { Field } from '../ui/Field';
import { PasswordInput } from './PasswordInput';
import { useSending } from './useSending';

/** The login of officials. Role and agency come with the account: there is nothing to choose here. */
export function LoginForm({ ended }: { ended?: boolean }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, send } = useSending();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send(async () => setUser((await api.login(name, password)).user));
      }}
    >
      <h2 className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-foam">{say('Log in for officials', 'কর্মকর্তাদের লগইন')}</h2>
      {ended && (
        <p role="status" className="mt-3 border-l-2 border-place py-0.5 pl-3.5 text-sm leading-relaxed text-foam">
          {say('Your login has ended. Log in again: the notes, visits and new case you were writing are still there.', 'আপনার লগইনের সময় শেষ। আবার লগইন করুন: যে মন্তব্য, মাঠে দেখার কথা বা নতুন কেস লিখছিলেন, তা আছে।')}
        </p>
      )}
      <Field label={say('Login name', 'লগইন নাম')} className="mt-5">
        {(ids) => <input {...ids} required value={name} maxLength={80} autoComplete="username" autoCapitalize="none" spellCheck={false} onChange={(e) => setName(e.target.value)} className="control" />}
      </Field>
      <Field label={say('Password', 'পাসওয়ার্ড')} className="mt-4">
        {(ids) => <PasswordInput {...ids} value={password} onChange={setPassword} autoComplete="current-password" />}
      </Field>
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold leading-relaxed text-loss-text">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="btn btn-primary mt-6 w-full">
        {busy ? say('Logging in…', 'লগইন হচ্ছে…') : say('Log in', 'লগইন করুন')}
      </button>
    </form>
  );
}
