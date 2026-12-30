import { useState, type ReactNode } from 'react';
import { ChevronDown, KeyRound, LogOut } from 'lucide-react';
import { api, type SessionUser } from '../../api/client';
import { say } from '../../i18n/localise';
import { setUser } from '../../utils/session';
import { PasswordForm } from '../account/PasswordForm';
import { roleName } from '../account/roles.ts';
import { RoleTable } from '../account/RoleTable';
import { useSending } from '../account/useSending';
import { clearDesk } from './deskStore.ts';

/** Who is on duty, with which rights: they come from the account and are only shown here. */
export function DutyLine({ user, numbers }: { user: SessionUser; numbers: ReactNode }) {
  const [open, setOpen] = useState<'rights' | 'password' | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, send } = useSending();
  const turn = (which: 'rights' | 'password') => {
    setSaved(false);
    setOpen(open === which ? null : which);
  };
  const link = 'inline-flex min-h-[40px] items-center gap-2 text-sm font-semibold text-mist transition-colors hover:text-foam';
  return (
    <section aria-label={say('On duty', 'দায়িত্বে আছেন')} className="mx-auto max-w-[1240px] px-5 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1 border-y border-line py-2.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
          <span className="text-sand">{say('On duty', 'দায়িত্বে')}</span>
          <strong className="text-base font-bold text-foam">{user.name}</strong>
          <span className="text-mist">
            {roleName(user.role)}
            {user.agency ? `, ${user.agency}` : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-6">
          <button type="button" aria-expanded={open === 'rights'} onClick={() => turn('rights')} className={link}>
            {say('What I may do', 'আমি কী করতে পারি')}
            <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${open === 'rights' ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          <button type="button" aria-expanded={open === 'password'} onClick={() => turn('password')} className={link}>
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {say('Change password', 'পাসওয়ার্ড বদলান')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void send(async () => {
                await api.logout();
                clearDesk();
                setUser(null);
              })
            }
            className={link}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {say('Log out', 'লগ আউট')}
          </button>
        </div>
      </div>
      <div className="border-b border-hair py-1">{numbers}</div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-loss-text">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="mt-3 text-sm font-semibold text-foam">
          {say('Your new password is saved. Other devices were logged out.', 'নতুন পাসওয়ার্ড রাখা হয়েছে। অন্য যন্ত্রগুলো থেকে লগ আউট হয়েছে।')}
        </p>
      )}
      {open === 'rights' && (
        <div className="fade-in mt-6 max-w-3xl">
          <RoleTable mine={user.role} />
        </div>
      )}
      {open === 'password' && (
        <div className="fade-in mt-6 max-w-md">
          <h2 className="mb-5 text-xl font-extrabold tracking-[-0.01em] text-foam">{say('Change password', 'পাসওয়ার্ড বদলান')}</h2>
          <PasswordForm
            user={user}
            onDone={(changed) => {
              setOpen(null);
              setSaved(changed);
            }}
          />
        </div>
      )}
    </section>
  );
}
