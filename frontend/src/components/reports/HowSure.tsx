import { Check } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import type { AnalysisSummary } from '../../types/canalwatch';
import { CheckNotes, CheckWarnings } from '../review/CheckWarnings';
import { WhenReady } from '../ui/Notes';
import { fieldTestOf, type FieldTest, type NotUsed } from './fieldTest.ts';

/** What speaks for and against the result: the pictures, visits on the ground, and what no satellite can tell. */
export function HowSure({ check }: { check: AnalysisSummary }) {
  const test = useRemote(`validation:${check.id}`, () => api.getAnalysisValidation(check.id));
  const part = 'text-sm font-bold text-foam';
  return (
    <section aria-labelledby="how-sure" className="border-t border-hair pt-7">
      <h3 id="how-sure" className="text-lg font-extrabold tracking-[-0.01em] text-foam">
        {say('How sure is this?', 'এটি কতটা নিশ্চিত?')}
      </h3>
      <div className="mt-5 grid gap-x-10 gap-y-8 md:grid-cols-2">
        <div>
          <h4 className={`mb-3 ${part}`}>{say('The two pictures', 'দুটি ছবি')}</h4>
          <CheckWarnings check={check} />
        </div>
        <div>
          <h4 className={`mb-3 ${part}`}>{say('Visits on the ground', 'মাঠে গিয়ে দেখা')}</h4>
          <WhenReady of={test} waiting={say('Looking for visits at this place…', 'এই এলাকায় মাঠ পরিদর্শন খোঁজা হচ্ছে…')}>
            {(answer) => <Visits test={fieldTestOf(answer)} />}
          </WhenReady>
        </div>
      </div>
      <details className="mt-6 text-sm leading-relaxed text-mist">
        <summary className="w-fit font-semibold text-foam/90 hover:text-foam max-[720px]:py-2.5">{say('What this check cannot tell you', 'এই পর্যবেক্ষণ থেকে যা জানা যায় না')}</summary>
        <div className="mt-2.5 max-w-prose">
          <CheckNotes check={check} />
        </div>
      </details>
    </section>
  );
}

function Visits({ test }: { test: FieldTest }) {
  const { visits, used, agree, notUsed, days } = test;
  return (
    <div className="text-sm leading-relaxed text-mist">
      {visits > 0 && <VisitDots test={test} />}
      <p className="font-semibold text-foam">
        {visits === 0
          ? say('No official has confirmed a visit at this place yet, so nothing tells how often the satellite is right here.', 'এই এলাকায় এখনো কোনো কর্মকর্তা মাঠ পরিদর্শন নিশ্চিত করেননি। তাই এখানে স্যাটেলাইট কতবার ঠিক বলে, তা জানা নেই।')
          : used === 0
            ? say(`${visits} confirmed ${visits === 1 ? 'visit' : 'visits'} at this place, but none can test this check.`, `এই এলাকায় ${visits}টি নিশ্চিত পরিদর্শন আছে, কিন্তু কোনোটি দিয়ে এই পর্যবেক্ষণ যাচাই করা যায় না।`)
            : say(`The satellite and the visit agreed at ${agree} of ${used} places.`, `${used}টির মধ্যে ${agree}টি জায়গায় স্যাটেলাইট ও মাঠের দেখা মিলেছে।`)}
      </p>
      {used > 0 && used < 30 && <p className="mt-1">{say('That is too few for a percentage you could rely on.', 'ভরসা করার মতো শতাংশ বলতে এই সংখ্যা খুব কম।')}</p>}
      {notUsed.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-4">
          {notUsed.map(({ why, count }) => (
            <li key={why}>{whyNot(why, count, days)}</li>
          ))}
        </ul>
      )}
      <p className="mt-3">
        {say(
          `To make this surer: visit a marked spot within ${days} days of a new picture and send a report with a photo and the exact place. It counts once an official has checked it.`,
          `আরও নিশ্চিত হতে: নতুন ছবির ${days} দিনের মধ্যে চিহ্নিত জায়গায় যান, আর ছবি ও সঠিক স্থানসহ রিপোর্ট পাঠান। কর্মকর্তা যাচাই করলে সেটি গোনা হয়।`,
        )}
      </p>
    </div>
  );
}

/** One dot for every visit: ticked where it agreed, filled where it did not, hollow where it could not be used. */
function VisitDots({ test: { visits, used, agree } }: { test: FieldTest }) {
  const MOST = 40;
  return (
    <div aria-hidden="true" className="mb-3 flex flex-wrap gap-1.5">
      {Array.from({ length: Math.min(visits, MOST) }, (_, i) => (
        <span key={i} className={`grid h-5 w-5 place-items-center rounded-full border-2 ${i < used ? 'border-foam bg-foam text-accent-ink' : 'border-dashed border-haze/70'}`}>
          {i < agree && <Check className="h-3 w-3" strokeWidth={3.5} />}
        </span>
      ))}
    </div>
  );
}

const whyNot = (why: NotUsed, n: number, days: number): string =>
  ({
    'other-day': () => say(`${n} on a day more than ${days} days from the later picture, or without a date`, `${n}টি পরের ছবির ${days} দিনের বেশি আগে বা পরে, অথবা তারিখ নেই`),
    'not-seen': () => say(`${n} where one of the pictures shows only cloud or nothing`, `${n}টি এমন জায়গায়, যেখানে কোনো একটি ছবিতে শুধু মেঘ বা কিছুই নেই`),
    'other-kind': () => say(`${n} about something a satellite cannot be tested with, such as plants`, `${n}টি এমন বিষয়ে, যা দিয়ে স্যাটেলাইট যাচাই করা যায় না, যেমন গাছপালা`),
    'place-unsure': () => say(`${n} with a place that is not exact enough`, `${n}টির স্থান যথেষ্ট সঠিক নয়`),
    'for-tuning': () => say(`${n} kept for adjusting the method, not for testing it`, `${n}টি পদ্ধতি ঠিক করার জন্য রাখা, যাচাইয়ের জন্য নয়`),
    'too-near': () => say(`${n} too close to a visit that was used for adjusting`, `${n}টি এমন পরিদর্শনের খুব কাছে, যা পদ্ধতি ঠিক করতে ব্যবহার হয়েছে`),
  })[why]();
