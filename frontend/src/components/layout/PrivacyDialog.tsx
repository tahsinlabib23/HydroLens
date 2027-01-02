import { say } from '../../i18n/localise';
import { api } from '../../api/client';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { Sheet } from '../ui/Sheet';

const parts = (): Array<{ title: string; lines: string[] }> => [
  {
    title: say('Looking around', 'সাইট দেখা'),
    lines: [
      say('You need no account. There are no adverts and nobody follows you to other websites.', 'কোনো অ্যাকাউন্ট লাগে না। বিজ্ঞাপন নেই, আর অন্য ওয়েবসাইটে কেউ আপনাকে অনুসরণ করে না।'),
      say('Your browser remembers your language, text size and view, which hints and panels you closed, the places you scanned, an unfinished report, reports waiting for a connection, and the codes of reports you sent. That stays on your own device.', 'আপনার ভাষা, লেখার আকার ও ভিউ, কোন পরামর্শ ও প্যানেল বন্ধ করেছেন, আপনার স্ক্যান করা জায়গা, অসমাপ্ত রিপোর্ট, সংযোগের অপেক্ষায় থাকা রিপোর্ট ও পাঠানো রিপোর্টের কোড আপনার ব্রাউজার মনে রাখে। তা আপনার নিজের যন্ত্রেই থাকে।'),
      say('The server uses your network address to stop misuse, such as too many requests. It is not saved with a report.', 'অতিরিক্ত অনুরোধের মতো অপব্যবহার থামাতে সার্ভার আপনার নেটওয়ার্ক ঠিকানা দেখে। রিপোর্টের সঙ্গে তা রাখা হয় না।'),
    ],
  },
  {
    title: say('Finding your area', 'আমার এলাকা খোঁজা'),
    lines: [
      say('If you choose “Use where I am now”, your position is used once to find the union. It is not saved and nobody else gets it.', '“আমি এখন যেখানে আছি” বাছলে ইউনিয়ন খুঁজতে আপনার অবস্থান একবার ব্যবহার হয়। তা জমা রাখা হয় না, অন্য কাউকে দেওয়াও হয় না।'),
    ],
  },
  {
    title: say('Sending a field report', 'মাঠের রিপোর্ট পাঠানো'),
    lines: [
      say('We keep what you send: the type, note, date, and the place, photo and name if you give them.', 'আপনি যা পাঠান তা রাখা হয়: ধরন, লেখা, তারিখ, এবং দিলে জায়গা, ছবি ও নাম।'),
      say('Everyone can see the type, place and date at once. The note and photo appear only after an official has checked them.', 'ধরন, জায়গা ও তারিখ সবাই সঙ্গে সঙ্গে দেখতে পান। লেখা ও ছবি দেখা যায় শুধু একজন কর্মকর্তা দেখার পরে।'),
      say('Only officials can see your name, and you may leave it out. Details hidden inside a photo, such as the phone model, are removed.', 'আপনার নাম শুধু কর্মকর্তারা দেখেন, নাম না দিলেও চলে। ছবির ভেতরে লুকানো তথ্য, যেমন ফোনের মডেল, মুছে ফেলা হয়।'),
      say('If you speak instead of typing, your browser may send the sound to its maker to turn it into text.', 'মুখে বলে লিখলে, লেখায় বদলাতে আপনার ব্রাউজার শব্দটি তার নির্মাতার কাছে পাঠাতে পারে।'),
      say('Anyone who has a report’s code can see how far it is, but not its note, photo or name.', 'রিপোর্টের কোড যার কাছে আছে, তিনি এর অগ্রগতি দেখতে পারেন, কিন্তু লেখা, ছবি বা নাম নয়।'),
    ],
  },
  {
    title: say('Asking the assistant', 'সহকারীকে প্রশ্ন'),
    lines: [
      say('Your question and the last few messages of the chat are sent to Google, whose AI writes the answer. Do not write names, phone numbers or other private details.', 'আপনার প্রশ্ন ও চ্যাটের শেষ কয়েকটি বার্তা গুগলে যায়, গুগলের এআই উত্তর লেখে। নাম, ফোন নম্বর বা ব্যক্তিগত কিছু লিখবেন না।'),
      say('This site does not save the chat. It is gone when you close the page.', 'এই সাইট চ্যাট জমা রাখে না। পাতা বন্ধ করলে তা মুছে যায়।'),
    ],
  },
  {
    title: say('Officials', 'কর্মকর্তা'),
    lines: [
      say('We keep the name, agency and role of each account, and a scrambled password that nobody can read back.', 'প্রতিটি অ্যাকাউন্টের নাম, সংস্থা ও ভূমিকা রাখা হয়। পাসওয়ার্ড এমনভাবে রাখা হয় যে কেউ পড়তে পারে না।'),
      say('For a field visit we keep the spot, result, date, note and account. Everyone sees only the counts.', 'মাঠে দেখার জায়গা, ফল, তারিখ, মন্তব্য ও অ্যাকাউন্ট রাখা হয়। সবাই দেখেন শুধু মোট সংখ্যা।'),
      say('Logins and every change to a case or report are recorded with the account name. A cookie keeps you logged in until you log out, for at most 7 days.', 'লগইন এবং কেস বা রিপোর্টের প্রতিটি বদল অ্যাকাউন্টের নামসহ লেখা থাকে। লগ আউট না করা পর্যন্ত একটি কুকি আপনাকে লগইন রাখে, সর্বোচ্চ ৭ দিন।'),
    ],
  },
];

/** What happens to people's information, set for reading: the subject on the left, plain statements on the right. */
export function PrivacyDialog() {
  const { closeDialog } = useWorkspace();
  const server = useRemote('privacy-facts', api.getHealth).data;
  const months = server ? (server.report_keep_months ?? 0) : null;
  const sections = [
    ...parts(),
    ...(months === null
      ? []
      : [
          {
            title: say('How long a report is kept', 'রিপোর্ট কত দিন রাখা হয়'),
            lines: [
              months > 0
                ? say(
                    `After ${months} months the name, note and photo are removed. The type, place and date stay. A report with an open case waits until the case is closed.`,
                    `${months} মাস পরে নাম, লেখা ও ছবি মুছে ফেলা হয়। ধরন, জায়গা ও তারিখ থাকে। কেস খোলা থাকলে তা বন্ধ হওয়া পর্যন্ত রাখা হয়।`,
                  )
                : say('No time limit has been set. Reports stay until someone asks for them to be removed.', 'কোনো সময়সীমা ঠিক করা হয়নি। কেউ মুছতে না বলা পর্যন্ত রিপোর্ট থাকে।'),
            ],
          },
        ]),
    ...(server?.privacy_contact ? [{ title: say('To see, correct or remove what you sent', 'আপনার পাঠানো তথ্য দেখতে, ঠিক করতে বা মুছতে'), lines: [server.privacy_contact] }] : []),
  ];
  return (
    <Sheet
      size="medium"
      title={say('Privacy', 'গোপনীয়তা')}
      intro={say('What happens to your information.', 'আপনার তথ্যের কী হয়।')}
      onClose={closeDialog}
    >
      {/* it only holds text, so the keyboard needs something to scroll with */}
      <div tabIndex={0} role="group" aria-label={say('Privacy', 'গোপনীয়তা')} className="rounded-md">
        {sections.map((part) => (
          <section key={part.title} className="grid gap-x-7 gap-y-2.5 border-t border-hair py-6 last:pb-1 sm:grid-cols-[150px_minmax(0,1fr)]">
            <h3 className="text-base font-extrabold leading-snug tracking-[-0.01em] text-foam">{part.title}</h3>
            <div className="space-y-3 text-[15px] leading-relaxed text-mist">
              {part.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
