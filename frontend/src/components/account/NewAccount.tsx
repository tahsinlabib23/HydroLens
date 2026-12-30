import { useState } from 'react';
import { X } from 'lucide-react';
import { api, type Role } from '../../api/client';
import { say } from '../../i18n/localise';
import { Field } from '../ui/Field';
import type { GivenPassword } from './AccountBook';
import { duties, roleName, ROLES } from './roles.ts';
import { useSending } from './useSending';

/** A new account. The server makes the first password; the person replaces it at the first login. */
export function NewAccount({ onMade, onClose }: { onMade: (given: GivenPassword) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [agency, setAgency] = useState('');
  const [role, setRole] = useState<Role>('field_inspector');
  const { busy, error, send } = useSending();
  const may = duties().filter((duty) => ROLES.indexOf(duty.from) <= ROLES.indexOf(role));
  return (
    <form
      aria-labelledby="new-account"
      className="fade-in desk-rule mt-8 bg-deep px-4 pb-8 pt-7 sm:px-7"
      onSubmit={(e) => {
        e.preventDefault();
        void send(async () => {
          const made = await api.addAccount({ username, name, agency, role });
          onMade({ username: made.account.username, password: made.temporary_password });
        });
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <h3 id="new-account" className="text-xl font-extrabold tracking-[-0.01em] text-foam">
          {say('New account', 'নতুন অ্যাকাউন্ট')}
        </h3>
        <button type="button" onClick={onClose} aria-label={say('Close without adding an account', 'অ্যাকাউন্ট না দিয়ে বন্ধ করুন')} className="btn-icon -mr-2 -mt-2">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-5 grid gap-x-12 gap-y-7 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid content-start gap-5 sm:grid-cols-2">
          <Field label={say('Full name', 'পুরো নাম')}>
            {(ids) => <input {...ids} required value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} className="control" />}
          </Field>
          <Field label={say('Login name', 'লগইন নাম')} hint={say('3 to 40 English letters, digits, dot, dash or underscore', '৩ থেকে ৪০টি ইংরেজি অক্ষর, সংখ্যা, ডট বা ড্যাশ')}>
            {(ids) => <input {...ids} required value={username} maxLength={40} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setUsername(e.target.value)} className="control" />}
          </Field>
          <Field label={say('Agency', 'সংস্থা')} optional={say('optional', 'না দিলেও চলবে')}>
            {(ids) => <input {...ids} value={agency} maxLength={80} autoComplete="off" onChange={(e) => setAgency(e.target.value)} className="control" />}
          </Field>
          <Field label={say('Role', 'ভূমিকা')}>
            {(ids) => (
              <select {...ids} value={role} onChange={(e) => setRole(e.target.value as Role)} className="control">
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleName(r)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div aria-live="polite" className="text-[13px] leading-relaxed">
          <p className="border-b border-sand-deep/60 pb-2 text-sm font-bold text-sand">{say(`${roleName(role)} may`, `${roleName(role)} যা পারেন`)}</p>
          <ul>
            {may.map(({ what }) => (
              <li key={what} className="border-b border-hair py-2 text-foam">
                {what}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="btn btn-primary">
          {busy ? say('Adding…', 'দেওয়া হচ্ছে…') : say('Add the account', 'অ্যাকাউন্ট দিন')}
        </button>
        <button type="button" onClick={onClose} className="btn btn-quiet">
          {say('Cancel', 'বাতিল')}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold leading-relaxed text-loss-text">
          {error}
        </p>
      )}
    </form>
  );
}
