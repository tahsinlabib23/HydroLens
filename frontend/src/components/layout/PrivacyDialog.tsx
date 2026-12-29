import { X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { say } from '../../i18n/localise';

const PARTS: Array<{ title: [string, string]; lines: Array<[string, string]> }> = [
  {
    title: ['Looking around', 'সাইট দেখা'],
    lines: [
      ['You need no account. There are no adverts and nobody follows you to other websites.', 'কোনো অ্যাকাউন্ট লাগে না। বিজ্ঞাপন নেই, আর অন্য ওয়েবসাইটে কেউ আপনাকে অনুসরণ করে না।'],
      ['Your browser remembers your language and an unfinished report. That stays on your own device.', 'আপনার ভাষা ও অসমাপ্ত রিপোর্ট আপনার ব্রাউজার মনে রাখে। তা আপনার নিজের যন্ত্রেই থাকে।'],
      ['The server uses your network address to stop misuse, such as too many requests. It is not saved with a report.', 'অতিরিক্ত অনুরোধের মতো অপব্যবহার থামাতে সার্ভার আপনার নেটওয়ার্ক ঠিকানা দেখে। রিপোর্টের সঙ্গে তা রাখা হয় না।'],
    ],
  },
  {
    title: ['Asking the assistant', 'সহকারীকে প্রশ্ন'],
    lines: [
      ['Your question and the last few messages of the chat are sent to Google, whose AI writes the answer. Do not write names, phone numbers or other private details.', 'আপনার প্রশ্ন ও চ্যাটের শেষ কয়েকটি বার্তা গুগলে যায়, গুগলের এআই উত্তর লেখে। নাম, ফোন নম্বর বা ব্যক্তিগত কিছু লিখবেন না।'],
      ['This site does not save the chat. It is gone when you close the page.', 'এই সাইট চ্যাট জমা রাখে না। পাতা বন্ধ করলে তা মুছে যায়।'],
    ],
  },
  {
    title: ['Sending a report', 'রিপোর্ট পাঠানো'],
    lines: [
      ['We keep what you send: the type, note, date, and the place, photo and name if you give them.', 'আপনি যা পাঠান তা রাখা হয়: ধরন, লেখা, তারিখ, এবং দিলে জায়গা, ছবি ও নাম।'],
      ['Everyone can see the type, place and date at once. The note and photo appear only after an official has checked them.', 'ধরন, জায়গা ও তারিখ সবাই সঙ্গে সঙ্গে দেখতে পান। লেখা ও ছবি দেখা যায় শুধু একজন কর্মকর্তা দেখার পরে।'],
      ['Only officials can see your name, and you may leave it out. Details hidden inside a photo, such as the phone model, are removed.', 'আপনার নাম শুধু কর্মকর্তারা দেখেন, নাম না দিলেও চলে। ছবির ভেতরে লুকানো তথ্য, যেমন ফোনের মডেল, মুছে ফেলা হয়।'],
      ['If you speak instead of typing, your browser may send the sound to its maker to turn it into text.', 'মুখে বলে লিখলে, লেখায় বদলাতে আপনার ব্রাউজার শব্দটি তার নির্মাতার কাছে পাঠাতে পারে।'],
    ],
  },
  {
    title: ['Officials', 'কর্মকর্তা'],
    lines: [
      ['We keep the name, agency and role of each account, and a scrambled password that nobody can read back.', 'প্রতিটি অ্যাকাউন্টের নাম, সংস্থা ও ভূমিকা রাখা হয়। পাসওয়ার্ড এমনভাবে রাখা হয় যে কেউ পড়তে পারে না।'],
      ['Logins and every change to a case or report are recorded with the account name. A cookie keeps you logged in until you log out, for at most 7 days.', 'লগইন এবং কেস বা রিপোর্টের প্রতিটি বদল অ্যাকাউন্টের নামসহ লেখা থাকে। লগ আউট না করা পর্যন্ত একটি কুকি আপনাকে লগইন রাখে, সর্বোচ্চ ৭ দিন।'],
    ],
  },
];

export function PrivacyDialog({ onClose }: { onClose: () => void }) {
  const boxRef = useDialogFocus<HTMLDivElement>(true, onClose);
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 grid place-items-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={boxRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="privacy-title"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[85dvh] flex flex-col focus:outline-none">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 id="privacy-title" className="text-lg font-bold text-ink">{say('Privacy: what happens to your information', 'গোপনীয়তা: আপনার তথ্যের কী হয়')}</h2>
          <button type="button" onClick={onClose} className="w-10 h-10 rounded-xl hover:bg-surface-sunk grid place-items-center text-ink-muted" aria-label={say('Close', 'বন্ধ করুন')}>
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto text-sm text-ink-soft leading-relaxed" tabIndex={0}>
          {PARTS.map((part) => (
            <section key={part.title[0]}>
              <h3 className="font-bold text-ink">{say(...part.title)}</h3>
              <ul className="list-disc pl-5 mt-1 space-y-1">{part.lines.map((l) => <li key={l[0]}>{say(...l)}</li>)}</ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
