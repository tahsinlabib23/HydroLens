import { say } from '../../i18n/localise';

/** What went wrong, by the server's short code. */
const PROBLEMS: Record<string, [string, string]> = {
  not_configured: ['The assistant is not switched on yet.', 'সহকারী এখনো চালু করা হয়নি।'],
  bad_setup: ['The assistant is not set up correctly. Please tell the site owner.', 'সহকারীর সেটিং ঠিক নেই। সাইটের মালিককে জানান।'],
  too_fast: ['Too many questions at once. Wait a minute and try again.', 'একসঙ্গে অনেক প্রশ্ন এসেছে। এক মিনিট পরে আবার চেষ্টা করুন।'],
  daily_limit: ["Today's questions are used up. Please come back tomorrow.", 'আজকের প্রশ্নের সীমা শেষ। আগামীকাল আবার আসুন।'],
  visitor_limit: ['You have asked many questions today. Please come back tomorrow.', 'আজ আপনি অনেক প্রশ্ন করেছেন। আগামীকাল আবার আসুন।'],
  too_many: ['Too many requests. Wait a minute and try again.', 'অনেকবার অনুরোধ এসেছে। এক মিনিট পরে আবার চেষ্টা করুন।'],
  busy: ['The assistant is busy. Try again in a minute.', 'সহকারী এখন ব্যস্ত। এক মিনিট পরে আবার চেষ্টা করুন।'],
  server_error: ['The assistant had a problem and gave no answer. Try again in a few minutes.', 'সহকারীতে সমস্যা হয়েছে, উত্তর আসেনি। কয়েক মিনিট পরে আবার চেষ্টা করুন।'],
  no_answer: ['No answer came back. Try asking in another way.', 'উত্তর পাওয়া যায়নি। অন্যভাবে জিজ্ঞেস করুন।'],
};
const OFFLINE: [string, string] = ['Could not reach the assistant. Check the connection and try again.', 'সহকারীর সঙ্গে যোগাযোগ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'];

export const problemText = (code: string): string => say(...(PROBLEMS[code] || (code === 'offline' || code === 'timeout' ? OFFLINE : PROBLEMS.server_error)));

export const examples = (): string[] => [
  say('Which riverbanks are most at risk?', 'কোন নদীতীর সবচেয়ে ঝুঁকিতে?'),
  say('What changed in Ramchandrapur Khal?', 'রামচন্দ্রপুর খালে কী বদলেছে?'),
  say('How do I report a filled pond?', 'পুকুর ভরাটের খবর কীভাবে জানাব?'),
];
