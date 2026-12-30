import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { api, type Account, type SessionUser } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { WhenReady } from '../ui/Notes';
import { AccountRow } from './AccountRow';
import { NewAccount } from './NewAccount';
import { TemporaryPassword } from './TemporaryPassword';

/** A password the server has just made: it is shown once and kept nowhere. */
export interface GivenPassword {
  username: string;
  password: string;
}

/** Who may work at the desk. Only agency admins get here, and the server checks that again. */
export function AccountBook({ me }: { me: SessionUser }) {
  const accounts = useRemote<Account[]>('desk-accounts', api.getAccounts);
  const [adding, setAdding] = useState(false);
  const [given, setGiven] = useState<GivenPassword | null>(null);
  const working = accounts.data?.filter((a) => a.active).length ?? 0;

  return (
    <section aria-labelledby="accounts-title" className="mx-auto max-w-[1240px] px-5 pt-9 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="min-w-0 max-w-xl">
          <h2 id="accounts-title" className="text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
            {accounts.data ? say(`${working} ${working === 1 ? 'person' : 'people'} may work at this desk`, `${working} জন এই ডেস্কে কাজ করতে পারেন`) : say('Accounts', 'অ্যাকাউন্ট')}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-mist">
            {say('Give every person their own account: the log shows who did what. Block an account when somebody leaves.', 'প্রত্যেককে আলাদা অ্যাকাউন্ট দিন: খাতায় লেখা থাকে কে কী করেছেন। কেউ চলে গেলে তাঁর অ্যাকাউন্ট বন্ধ করুন।')}
          </p>
        </div>
        {!adding && (
          <button
            type="button"
            onClick={() => {
              setGiven(null);
              setAdding(true);
            }}
            className="btn btn-primary"
          >
            <UserPlus className="h-[18px] w-[18px]" aria-hidden="true" />
            {say('Add an account', 'নতুন অ্যাকাউন্ট')}
          </button>
        )}
      </div>

      {given && <TemporaryPassword given={given} onHide={() => setGiven(null)} />}
      {adding && (
        <NewAccount
          onClose={() => setAdding(false)}
          onMade={(made) => {
            setAdding(false);
            setGiven(made);
            accounts.reload();
          }}
        />
      )}

      <div className="mt-8">
        <WhenReady of={accounts} waiting={say('Fetching the accounts…', 'অ্যাকাউন্ট আনা হচ্ছে…')}>
          {(all) => (
            <ul className="border-t-2 border-sand-deep">
              {all.map((account) => (
                <AccountRow key={account.id} account={account} mine={account.id === me.id} onGiven={setGiven} onChanged={accounts.reload} />
              ))}
            </ul>
          )}
        </WhenReady>
      </div>
    </section>
  );
}
