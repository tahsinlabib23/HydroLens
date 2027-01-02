import { useState } from 'react';
import { api, type Account, type Role } from '../../api/client';
import { say } from '../../i18n/localise';
import { bdDateTime, longDate } from '../../utils/format';
import type { GivenPassword } from './AccountBook';
import { roleName, ROLES } from './roles.ts';
import { useSending } from './useSending';

/** One account: who it belongs to, its role, and what an admin can do with it. Your own cannot be changed here. */
export function AccountRow({ account, mine, onGiven, onChanged }: { account: Account; mine: boolean; onGiven: (given: GivenPassword) => void; onChanged: () => void }) {
  const [asking, setAsking] = useState<'reset' | 'block' | 'role' | null>(null);
  /** chosen in the list but not confirmed: arrow keys pass over every role */
  const [role, setRole] = useState<Role | null>(null);
  const ask = (what: typeof asking) => {
    setRole(null);
    setAsking(what);
  };
  const { busy, error, send } = useSending();
  const { id, name, username, active } = account;
  const change = (body: { role?: Role; active?: boolean }) =>
    void send(async () => {
      ask(null);
      await api.changeAccount(id, body);
      onChanged();
    });
  const reset = () =>
    void send(async () => {
      ask(null);
      const { temporary_password } = await api.resetPassword(id);
      onGiven({ username, password: temporary_password });
      onChanged();
    });
  const press = 'btn btn-sm btn-quiet min-h-[40px]';

  return (
    <li className="border-b border-hair py-4">
      <div className="grid items-center gap-x-8 gap-y-3 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_210px] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_210px_minmax(290px,auto)]">
        <div className="min-w-0">
          <p className={`break-words text-base font-bold leading-snug ${active ? 'text-foam' : 'text-mist'}`}>{name}</p>
          <p className="break-words text-[13px] leading-relaxed text-mist">
            <code className="font-sans">{username}</code>
            {account.agency ? `, ${account.agency}` : ''}
          </p>
        </div>
        <div className="text-[13px] leading-snug">
          <p className={active ? 'text-foam' : 'font-semibold text-place-text'}>
            {!active ? say('Blocked', 'বন্ধ') : account.must_change_password ? say('Has a temporary password', 'সাময়িক পাসওয়ার্ড আছে') : say('Working', 'চালু')}
          </p>
          <p className="tabular text-haze">
            {account.last_login_at ? say(`Last login ${longDate(account.last_login_at)}, ${bdDateTime(account.last_login_at).slice(11)}`, `শেষ লগইন ${longDate(account.last_login_at)}, ${bdDateTime(account.last_login_at).slice(11)}`) : say('Has not logged in yet', 'এখনো লগইন করেননি')}
          </p>
        </div>
        {mine ? (
          <p className="text-sm font-semibold text-foam">
            {roleName(account.role)} <span className="font-normal text-mist">({say('you', 'আপনি')})</span>
          </p>
        ) : (
          <>
            <select aria-label={say(`Role of ${name}`, `${name} এর ভূমিকা`)} value={role ?? account.role}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.value as Role;
                const other = next !== account.role;
                setRole(other ? next : null);
                setAsking(other ? 'role' : null);
              }}
              className="control !text-sm">
              {ROLES.map((one) => (
                <option key={one} value={one}>
                  {roleName(one)}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap items-center gap-2 md:col-span-3 lg:col-span-1 lg:justify-end">
              <button type="button" disabled={busy} aria-expanded={asking === 'reset'} onClick={() => ask(asking === 'reset' ? null : 'reset')} className={press}>
                {say('Reset password', 'পাসওয়ার্ড বদলে দিন')}
              </button>
              <button type="button" disabled={busy} aria-expanded={active ? asking === 'block' : undefined} onClick={() => (active ? ask(asking === 'block' ? null : 'block') : change({ active: true }))} className={press}>
                {active ? say('Block', 'বন্ধ করুন') : say('Unblock', 'চালু করুন')}
              </button>
            </div>
          </>
        )}
      </div>
      {asking && (
        <div className="fade-in mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 border-l-2 border-place py-1 pl-4">
          <p className="max-w-xl text-sm leading-relaxed text-foam">
            {asking === 'role' && role
              ? say(`${name} gets another role: ${roleName(role)}, instead of ${roleName(account.role)}. It counts at once.`, `${name} এর ভূমিকা হবে ${roleName(role)}, এখন আছে ${roleName(account.role)}। সঙ্গে সঙ্গে কার্যকর হবে।`)
              : asking === 'reset'
              ? say(`${name} will be logged out and gets a temporary password. The old one stops working.`, `${name} লগ আউট হয়ে যাবেন এবং একটি সাময়িক পাসওয়ার্ড পাবেন। আগেরটি আর চলবে না।`)
              : say(`${name} will be logged out and cannot log in until you unblock the account.`, `${name} লগ আউট হয়ে যাবেন। অ্যাকাউন্ট আবার চালু না করা পর্যন্ত লগইন করতে পারবেন না।`)}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => (asking === 'reset' ? reset() : change(asking === 'role' ? { role: role! } : { active: false }))} className="btn btn-sm btn-light min-h-[40px]">
              {asking === 'role' ? say('Yes, change the role', 'হ্যাঁ, ভূমিকা বদলান') : asking === 'reset' ? say('Yes, make a new password', 'হ্যাঁ, নতুন পাসওয়ার্ড দিন') : say('Yes, block it', 'হ্যাঁ, বন্ধ করুন')}
            </button>
            <button type="button" onClick={() => ask(null)} className={press}>
              {say('Cancel', 'বাতিল')}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold leading-relaxed text-loss-text">
          {error}
        </p>
      )}
    </li>
  );
}
