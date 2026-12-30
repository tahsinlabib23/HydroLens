import { useState } from 'react';
import { api, type SessionUser } from '../../api/client';
import { say } from '../../i18n/localise';
import { setUser } from '../../utils/session';
import { Field } from '../ui/Field';
import { PasswordInput } from './PasswordInput';
import { useSending } from './useSending';

/** A new password: at the first login instead of the temporary one, later whenever its owner wants. */
export function PasswordForm({ user, onDone }: { user: SessionUser; onDone?: (changed: boolean) => void }) {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const { busy, error, setError, send } = useSending();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (next !== again) {
          setError(say('The two new passwords are different.', 'নতুন পাসওয়ার্ড দুটি এক নয়।'));
          return;
        }
        void send(async () => {
          const { user: changed } = await api.changePassword(old, next);
          onDone?.(true);
          setUser(changed);
        });
      }}
    >
      {/* lets the browser's password manager know whose password this is */}
      <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
      <Field label={user.must_change_password ? say('The temporary password you were given', 'আপনাকে দেওয়া সাময়িক পাসওয়ার্ড') : say('Current password', 'এখনকার পাসওয়ার্ড')}>
        {(ids) => <PasswordInput {...ids} value={old} onChange={setOld} autoComplete="current-password" />}
      </Field>
      <Field
        label={say('New password', 'নতুন পাসওয়ার্ড')}
        hint={say('At least 10 characters. Three or four unrelated words work well.', 'অন্তত ১০ অক্ষর। তিন-চারটি আলাদা শব্দ দিলে ভালো।')}
        className="mt-4"
      >
        {(ids) => <PasswordInput {...ids} value={next} onChange={setNext} autoComplete="new-password" />}
      </Field>
      <Field label={say('New password again', 'নতুন পাসওয়ার্ড আবার')} className="mt-4">
        {(ids) => <PasswordInput {...ids} value={again} onChange={setAgain} autoComplete="new-password" />}
      </Field>
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold leading-relaxed text-loss-text">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-wrap gap-2.5">
        <button type="submit" disabled={busy} className="btn btn-primary">
          {busy ? say('Saving…', 'রাখা হচ্ছে…') : say('Save password', 'পাসওয়ার্ড রাখুন')}
        </button>
        {onDone && (
          <button type="button" onClick={() => onDone(false)} className="btn btn-quiet">
            {say('Cancel', 'বাতিল')}
          </button>
        )}
      </div>
    </form>
  );
}
