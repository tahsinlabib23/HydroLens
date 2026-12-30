import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { say } from '../../i18n/localise';

/** A password field whose text can be shown: long passwords are hard to type unseen, above all on a phone. */
export function PasswordInput({ value, onChange, autoComplete, ...ids }: { value: string; onChange: (text: string) => void; autoComplete: 'current-password' | 'new-password'; id?: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="relative">
      <input
        {...ids}
        required
        type={shown ? 'text' : 'password'}
        value={value}
        maxLength={128}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        className="control !pr-12"
      />
      <button type="button" aria-pressed={shown} aria-label={say('Show password', 'পাসওয়ার্ড দেখান')} onClick={() => setShown(!shown)} className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-mist hover:text-foam">
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    </div>
  );
}
