import { say } from '../i18n/localise';

/** What the server's short codes mean, in English and Bangla. Any other message is shown as it came. */
const WORDS: Record<string, [string, string]> = {
  offline: ['Cannot reach the HydroLens server. Check your connection and try again.', 'HydroLens সার্ভারে পৌঁছানো যাচ্ছে না। সংযোগ দেখে আবার চেষ্টা করুন।'],
  server_error: ['The server had a problem and gave no answer. Please try again.', 'সার্ভারে সমস্যা হয়েছে, উত্তর আসেনি। আবার চেষ্টা করুন।'],
  login_required: ['Please log in first.', 'আগে লগইন করুন।'],
  role_too_low: ['Your account cannot do this. Ask an admin or a reviewer.', 'আপনার অ্যাকাউন্টে এটি করা যায় না। অ্যাডমিন বা পর্যালোচককে বলুন।'],
  wrong_login: ['Wrong login name or password, or the account is blocked.', 'লগইন নাম বা পাসওয়ার্ড ভুল, অথবা অ্যাকাউন্টটি বন্ধ।'],
  too_many_logins: ['Too many wrong tries. Wait 15 minutes and try again.', 'অনেকবার ভুল হয়েছে। ১৫ মিনিট পরে আবার চেষ্টা করুন।'],
  too_many: ['Too many requests. Please try again later.', 'অনেকবার অনুরোধ এসেছে। পরে আবার চেষ্টা করুন।'],
  busy: ['Several satellite checks are running. Try again in a few minutes.', 'এখন কয়েকটি স্যাটেলাইট পরীক্ষা চলছে। কয়েক মিনিট পরে আবার চেষ্টা করুন।'],
  wrong_password: ['The current password is wrong.', 'এখনকার পাসওয়ার্ড ভুল।'],
  same_password: ['The new password must be different from the old one.', 'নতুন পাসওয়ার্ড আগেরটির মতো হতে পারবে না।'],
  password_length: ['Use 10 to 128 characters.', 'পাসওয়ার্ড ১০ থেকে ১২৮ অক্ষরের হতে হবে।'],
  password_easy: ['That password is too easy to guess. Try three or four unrelated words.', 'এই পাসওয়ার্ড সহজে আন্দাজ করা যায়। তিন-চারটি আলাদা শব্দ দিন।'],
  bad_username: ['Login name: 3 to 40 English letters, digits, dot, dash or underscore.', 'লগইন নাম: ৩ থেকে ৪০টি ইংরেজি অক্ষর, সংখ্যা, ডট বা ড্যাশ।'],
  bad_name: ['Write the full name.', 'পুরো নাম লিখুন।'],
  username_taken: ['That login name is already used.', 'এই লগইন নাম আগে থেকেই আছে।'],
  own_account: ['You cannot do this to your own account.', 'নিজের অ্যাকাউন্টে এটি করা যায় না।'],
  last_admin: ['There must be at least one working admin account.', 'অন্তত একটি অ্যাডমিন অ্যাকাউন্ট চালু থাকতে হবে।'],
  spot_outside: ['That spot is not in Bangladesh. Write the latitude first (20 to 27), then the longitude (88 to 93).',
    'এই স্থানটি বাংলাদেশে নয়। আগে অক্ষাংশ (২০ থেকে ২৭), পরে দ্রাঘিমাংশ (৮৮ থেকে ৯৩) লিখুন।'],
  short_title: ['Write a longer title, at least 3 letters.', 'শিরোনাম অন্তত ৩ অক্ষরের লিখুন।'],
  job_slow: ['This is taking longer than usual. It continues on the server: come back to this place in a few minutes.',
    'স্বাভাবিকের চেয়ে বেশি সময় লাগছে। কাজটি সার্ভারে চলছে: কয়েক মিনিট পরে এই এলাকায় ফিরে আসুন।'],
  bad_form: ['Something in the form is not right. Check what you wrote and try again.', 'ফর্মে কিছু ভুল আছে। লেখাগুলো দেখে আবার চেষ্টা করুন।'],
};

export const errorText = (code: string) => (WORDS[code] ? say(...WORDS[code]) : code);
