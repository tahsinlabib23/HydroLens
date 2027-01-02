import { say } from '../../i18n/localise.ts';

export type ReportKind = 'bank_erosion' | 'bare_fill' | 'built_surface' | 'vegetation_covered_waterway' | 'flood_condition' | 'open_water';

type Words = readonly [en: string, bn: string];

interface KindText {
  id: ReportKind;
  name: Words;
  /** One tap instead of typing. */
  phrases: readonly Words[];
  /** Sent when the reporter writes nothing: the server needs a line of text. In both languages, for officials who read only one. */
  plainNote: string;
}

/** What people can report. The names say what was seen, never whether it is allowed. */
export const REPORT_KINDS: readonly KindText[] = [
  {
    id: 'bank_erosion',
    name: ['The bank is breaking', 'নদী ভাঙছে'],
    phrases: [
      ['Homes are close to the edge', 'ঘরবাড়ি ভাঙনের কাছে'],
      ['It broke in the last few days', 'গত কয়েক দিনে ভেঙেছে'],
      ['There are new cracks', 'নতুন ফাটল দেখা যাচ্ছে'],
    ],
    plainNote: 'নদী ভাঙছে · Riverbank cracking or collapse reported here.',
  },
  {
    id: 'bare_fill',
    name: ['Soil or sand is being dumped', 'মাটি বা বালু ফেলা হচ্ছে'],
    phrases: [
      ['Trucks bring soil', 'ট্রাকে মাটি আনা হচ্ছে'],
      ['Half the canal is filled', 'খালের অর্ধেক ভরে গেছে'],
      ['Water no longer passes', 'পানি আর যেতে পারছে না'],
    ],
    plainNote: 'খাল ভরাট বা মাটি ফেলা হচ্ছে · Earth/sand filling reported here.',
  },
  {
    id: 'built_surface',
    name: ['A wall or building in the water', 'পানিতে দেয়াল বা ঘর'],
    phrases: [
      ['Being built now', 'এখন তৈরি হচ্ছে'],
      ['It narrows the canal', 'খাল সরু হয়ে গেছে'],
      ['It was not there last year', 'গত বছর ছিল না'],
    ],
    plainNote: 'খালে বা তীরে দেয়াল বা ঘর · Wall or building in the canal or on the bank reported here.',
  },
  {
    id: 'vegetation_covered_waterway',
    name: ['Weeds block the water', 'কচুরিপানায় পানি বন্ধ'],
    phrases: [
      ['Boats cannot pass', 'নৌকা চলতে পারছে না'],
      ['The water smells', 'পানিতে দুর্গন্ধ'],
      ['Rubbish is stuck in it', 'ময়লা আটকে আছে'],
    ],
    plainNote: 'কচুরিপানা বা আগাছায় খাল বন্ধ · Waterway blocked by vegetation.',
  },
  {
    id: 'flood_condition',
    name: ['Water is rising, or a flood', 'পানি বাড়ছে, বা বন্যা'],
    phrases: [
      ['Rising fast', 'দ্রুত বাড়ছে'],
      ['Water is on the road', 'রাস্তায় পানি উঠেছে'],
      ['Fields are under water', 'ফসলের জমি ডুবে গেছে'],
    ],
    plainNote: 'পানি দ্রুত বাড়ছে / জলাবদ্ধতা · Rising water or flooding reported.',
  },
  {
    id: 'open_water',
    name: ['Water looks normal', 'পানি স্বাভাবিক'],
    phrases: [
      ['Boats pass as usual', 'নৌকা ঠিকমতো চলছে'],
      ['Nothing has changed here', 'এখানে কিছু বদলায়নি'],
    ],
    plainNote: 'পানি প্রবাহ স্বাভাবিক আছে · Waterway flow looks normal.',
  },
];

export const kindText = (id: string) => REPORT_KINDS.find((k) => k.id === id);

/** Kinds that come in another way: with field records an official uploads, or from the light version. */
const RECORD_KINDS: Record<string, Words> = {
  seasonal_waterway: ['Water only part of the year', 'বছরের কিছু সময় পানি থাকে'],
  unchanged_reference: ['Nothing has changed', 'কিছু বদলায়নি'],
  // sent from the light version of the site
  bank_or_channel_change: ['Bank or river change', 'তীর বা নদীর পরিবর্তন'],
  blockage_or_dumping: ['Blocked or dumped on', 'খাল বন্ধ বা মাটি ফেলা'],
  flooding: ['Flood', 'বন্যা'],
  other: ['Other', 'অন্যান্য'],
};

export function kindName(id: string): string {
  const words = kindText(id)?.name || RECORD_KINDS[id];
  return words ? say(...words) : id.replace(/_/g, ' ');
}

/** Used when the reporter leaves the name out. */
export const NO_NAME = 'স্থানীয় নাগরিক · Local Citizen';

/** Lines the app writes itself hold both languages, "বাংলা · English": show the half of the page's language. */
export function inOneLanguage(text: string): string {
  const pair = /^([^A-Za-z]*[\u0980-\u09ff][^A-Za-z]*) · ([A-Z][ -~]*)$/.exec(text);
  return pair ? say(pair[2], pair[1]) : text;
}
