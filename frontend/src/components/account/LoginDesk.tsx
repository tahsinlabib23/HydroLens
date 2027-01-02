import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { PublicSummary } from '../ops/PublicSummary';
import { StepRiver } from '../ops/river/StepRiver';
import { LoginForm } from './LoginForm';
import { RoleTable } from './RoleTable';

/** What visitors see: what happens at this desk, the way every case takes, who gets an account, and the login. */
export function LoginDesk({ ended }: { ended: boolean }) {
  const { apiOnline } = useWorkspace();
  return (
    <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
      <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label={say('Login', 'লগইন')} className="lg:order-2">
          <div className="desk-rule pt-7">
            <LoginForm ended={ended} />
            <p className="mt-5 border-t border-hair pt-4 text-sm leading-relaxed text-mist">
              {say(
                'An admin of your agency gives you the account. You cannot make one yourself. Your role comes with it.',
                'আপনার সংস্থার অ্যাডমিন অ্যাকাউন্ট দেবেন। নিজে খোলা যায় না। ভূমিকাও অ্যাকাউন্টের সঙ্গে আসে।',
              )}
            </p>
            {apiOnline === false && <p className="mt-3 text-sm font-semibold text-place-text">{say('The server does not answer at the moment, so nobody can log in.', 'এখন সার্ভার সাড়া দিচ্ছে না, তাই লগইন করা যাবে না।')}</p>}
          </div>
        </section>

        <section aria-labelledby="desk-what" className="min-w-0 lg:order-1">
          <div className="desk-rule pt-7">
            <h2 id="desk-what" className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-foam sm:text-[32px]">
              {say('From a mark to an answer', 'চিহ্ন থেকে উত্তর')}
            </h2>
            <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-mist">
              {say(
                'A satellite mark or a field report is only a sign. At this desk an official opens a case for it, somebody goes to look, and the case is closed when the answer is known. Each step is written down with its date and a name.',
                'স্যাটেলাইটের চিহ্ন বা মাঠের রিপোর্ট শুধু একটি ইঙ্গিত। এই ডেস্কে কর্মকর্তা তার জন্য কেস খোলেন, কেউ গিয়ে দেখেন, আর উত্তর জানা গেলে কেস বন্ধ হয়। প্রতিটি ধাপ তারিখ ও নামসহ লেখা থাকে।',
              )}
            </p>
          </div>
          <div className="mt-9">
            <StepRiver
              label={say('The way of a case', 'একটি কেসের পথ')}
              words={132}
              row={86}
              lines={{
                open: say('An official writes down what was seen, and where.', 'কী দেখা গেছে, কোথায়, কর্মকর্তা লেখেন।'),
                assigned: say('A reviewer names the officer who will go.', 'কে যাবেন, পর্যালোচক ঠিক করেন।'),
                field_verified: say('The officer has been there and writes what they found.', 'কর্মকর্তা দেখে এসে কী পেলেন লেখেন।'),
                resolved: say('The matter is settled.', 'বিষয়টি মিটে গেছে।'),
                false_alarm: say('There was nothing wrong.', 'কোনো সমস্যা ছিল না।'),
              }}
            />
          </div>
        </section>
      </div>

      <PublicSummary />

      <section aria-labelledby="desk-roles" className="mt-14 grid gap-x-16 gap-y-6 border-t border-line pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div>
          <h2 id="desk-roles" className="text-xl font-extrabold tracking-[-0.01em] text-foam">
            {say('Who may do what', 'কে কী করতে পারেন')}
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-mist">
            {say(
              'Cases can name people and places, so only officials can see them. Everything else in HydroLens is open to everyone, without a login.',
              'কেসে মানুষ ও জায়গার নাম থাকতে পারে, তাই শুধু কর্মকর্তারা দেখতে পারেন। হাইড্রোলেন্সের বাকি সব লগইন ছাড়াই সবার জন্য খোলা।',
            )}
          </p>
        </div>
        <RoleTable />
      </section>
    </div>
  );
}
