import { say } from '../../i18n/localise';
import { errorText } from '../../utils/errors';
import type { ServerJob } from './jobStore';

/** The server reports its steps and refusals in technical English. These are the plain words for them. */

const STEPS: Array<[RegExp, () => string]> = [
  [/^(queued|waiting to start)/i, () => say('Waiting for its turn on the server', 'সার্ভারে পালার অপেক্ষায়')],
  [/^(downloading satellite|reading selected)/i, () => say('Reading both pictures and comparing them', 'দুটি ছবি পড়ে তুলনা করা হচ্ছে')],
  [/^(running .*(u-net|inference)|ai is checking)/i, () => say('The AI is looking at the pictures', 'এআই ছবিগুলো দেখছে')],
  [/^(computing osm|counting homes)/i, () => say('Counting houses, schools and roads nearby', 'কাছের ঘরবাড়ি, স্কুল ও রাস্তা গোনা হচ্ছে')],
  [/^(preparing aoi|preparing candidate|catalog search)/i, () => say('Looking for a clear picture of every month', 'প্রতি মাসের পরিষ্কার ছবি খোঁজা হচ্ছে')],
];

export function stepWords(message: string): string {
  const month = /processed .*?(\d+) of (\d+)/i.exec(message);
  if (month) return say(`Read month ${month[1]} of ${month[2]}`, `${month[2]} মাসের মধ্যে ${month[1]}টি পড়া হয়েছে`);
  return STEPS.find(([known]) => known.test(message))?.[1]() ?? (message || say('Working on the server', 'সার্ভারে কাজ চলছে'));
}

const REFUSALS: Array<[RegExp, () => string]> = [
  [/no usable sentinel|could not find two/i, () => say('There are not two usable pictures in this period. Choose a longer period, allow more cloud, or use radar only.', 'এই সময়ে ব্যবহারযোগ্য দুটি ছবি নেই। আরও লম্বা সময় দিন, বেশি মেঘ মেনে নিন, অথবা শুধু রাডার ব্যবহার করুন।')],
  [/catalog search failed|catalog.*unavailable/i, () => say('The public satellite archive did not answer. Try again in a few minutes.', 'স্যাটেলাইট ছবির ভান্ডার থেকে সাড়া আসেনি। কয়েক মিনিট পরে আবার চেষ্টা করুন।')],
  [/could not be retrieved/i, () => say('One of the pictures could not be read from the satellite archive. Choose another one.', 'একটি ছবি ভান্ডার থেকে পড়া যায়নি। অন্য একটি বেছে নিন।')],
  [/does not overlap/i, () => say('One of the pictures does not show this place. Choose another one.', 'একটি ছবিতে এই এলাকা নেই। অন্য একটি বেছে নিন।')],
  [/24-month aoi|build a 24/i, () => say('The two years of the whole place must be read first. The history of a single spot uses the same pictures.', 'আগে পুরো এলাকার দুই বছর পড়তে হবে। একটি জায়গার ইতিহাস একই ছবি থেকে আসে।')],
  [/no (valid|usable).*pixel|no overlap|valid pixels|too little valid/i, () => say('Cloud hid the place in at least one of the pictures, so there was nothing to compare. Choose other dates or use radar.', 'অন্তত একটি ছবিতে মেঘে এলাকা ঢাকা ছিল, তাই তুলনার কিছু ছিল না। অন্য তারিখ বা রাডার বেছে নিন।')],
  [/no saved geotiff|raster output is unavailable/i, () => say('The picture file of this check is no longer on the server, so the AI has nothing to look at. A new check makes a new file.', 'এই পর্যবেক্ষণের ছবির ফাইল আর সার্ভারে নেই, তাই এআইয়ের দেখার কিছু নেই। নতুন পর্যবেক্ষণ করলে নতুন ফাইল তৈরি হবে।')],
  [/start date must be/i, () => say('The first day must come before the last day.', 'শুরুর দিন শেষ দিনের আগে হতে হবে।')],
];

export function refusalWords(error: { text: string; status?: number; code?: string }): string {
  if (error.code === 'too_many')
    return say('This connection has used all its checks for this hour. Every check takes the server several minutes, so the number is limited. Try again in an hour.', 'এই সংযোগ থেকে এই ঘণ্টার সব পর্যবেক্ষণ করা হয়ে গেছে। প্রতিটিতে সার্ভারের কয়েক মিনিট লাগে, তাই সংখ্যা সীমিত। এক ঘণ্টা পরে আবার চেষ্টা করুন।');
  const said = error.code || error.text;
  const known = REFUSALS.find(([words]) => words.test(said));
  if (known) return known[1]();
  // "RasterioIOError: …" says nothing to a reader
  if (/^[A-Z]\w*(Error|Exception)\b/.test(said)) return say('The server could not finish this. The pictures may be damaged or the archive busy. Try again, or choose other dates.', 'সার্ভার কাজটি শেষ করতে পারেনি। ছবিতে সমস্যা থাকতে পারে, বা ভান্ডার ব্যস্ত। আবার চেষ্টা করুন, অথবা অন্য তারিখ বেছে নিন।');
  return errorText(said, error.status);
}

export const isBusy = (job: ServerJob | null): boolean => job?.state === 'sending' || job?.state === 'running';
