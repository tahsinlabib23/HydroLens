// The simple answer for one place: how bad it is, who lives there, what to do. Used by the card, the voice and the picture.
import { peopleRange, roundPeople } from '../components/map/peopleRange.ts';
import { areaLike, inTen, lengthLike } from './everyday.ts';
import { toBnDigits } from './format.ts';

type Lang = 'en' | 'bn';
export type AnswerTone = 'danger' | 'warn' | 'watch' | 'ok' | 'unknown';

export interface PlaceFacts {
  module: string;
  banks: null | {
    level: 'low' | 'moderate' | 'high' | 'very_high';
    chance_pct: number;
    worst: { lat: number; lon: number };
    stretches: number;
    high_stretches: number;
    people_low: number | null;
    people_high: number | null;
    last_year: number;
    less_sure: boolean;
  };
  ponds: null | {
    strong: number;
    weaker: number;
    more_not_shown: boolean;
    strong_right_in_10: number | null;
    weaker_right_in_10: number | null;
    before: string | null;
    after: string | null;
  };
}

/** What the newest satellite check says, for places without a score and for the people near a canal. */
export interface CheckFacts {
  before?: string;
  after?: string;
  waterToLandHa?: number | null;
  landToWaterHa?: number | null;
  /** people near the changes (OpenStreetMap buildings); null when no building is drawn there */
  peopleNearChanges?: number | null;
}

export interface PlaceAnswer {
  tone: AnswerTone;
  title: string;
  lines: string[];
  todo: string;
  note: string;
}

export function placeAnswer(facts: PlaceFacts, check: CheckFacts | null, lang: Lang): PlaceAnswer {
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);
  const num = (v: number | string) => (bn ? toBnDigits(v) : String(v));
  const warning = tt('Early warning from satellites, not an official warning.', 'স্যাটেলাইটের প্রাথমিক সতর্কতা, সরকারি সতর্কবার্তা নয়।');

  const b = facts.banks;
  if (b) {
    const few = b.high_stretches > 0 && b.high_stretches / b.stretches < 0.25;
    const highTitle = b.level === 'very_high' ? tt('Very high risk of erosion', 'ভাঙনের ঝুঁকি খুব বেশি') : tt('High risk of erosion', 'ভাঙনের ঝুঁকি বেশি');
    const high = b.level === 'high' || b.level === 'very_high';
    const half = lengthLike(50, lang);
    const odds = inTen(b.chance_pct, lang);
    return {
      tone: high ? (b.level === 'very_high' ? 'danger' : 'warn') : b.level === 'moderate' ? 'watch' : 'ok',
      title: high
        ? few ? `${highTitle}${tt(' in a few spots', ' (কয়েকটি জায়গায়)')}` : highTitle
        : b.level === 'moderate' ? tt('Medium risk of erosion', 'ভাঙনের ঝুঁকি মাঝারি') : tt('Low risk of erosion', 'ভাঙনের ঝুঁকি কম'),
      lines: [
        high
          ? tt(`At the worst spot, the river may take more than 50 m of land within a year (${half}). ${odds[0].toUpperCase()}${odds.slice(1)} banks like this lose that much.`,
            `সবচেয়ে ঝুঁকির জায়গায় নদী এক বছরের মধ্যে ৫০ মিটারের বেশি জমি ভাঙতে পারে (${half})। এমন ${odds} পাড়ে এতটা ভাঙে।`)
          : tt(`Even at the worst spot, only ${odds} banks like this lose more than 50 m of land in a year (${half}).`,
            `সবচেয়ে ঝুঁকির জায়গাতেও এমন ${odds} পাড়ে এক বছরে ৫০ মিটারের বেশি জমি ভাঙে (${half})।`),
        ...(high
          ? [b.people_high == null
              ? tt('We do not know how many people live near the high-risk banks.', 'উচ্চ ঝুঁকির পাড়গুলোর কাছে কত মানুষ থাকে তা জানা নেই।')
              : roundPeople(b.people_high) === 0
                ? tt('Almost no homes were counted near the high-risk banks.', 'উচ্চ ঝুঁকির পাড়গুলোর কাছে প্রায় কোনো বাড়ি গোনা হয়নি।')
                : tt(`Near all the high-risk banks here: ${peopleRange(b.people_low, b.people_high)}.`, `এখানকার উচ্চ ঝুঁকির সব পাড়ের কাছে থাকে ${peopleRange(b.people_low, b.people_high, 'bn')}।`)]
          : []),
      ],
      todo: high
        ? tt('Go and look at the bank. If it is breaking, tell the union council or the Water Development Board (BWDB).', 'গিয়ে পাড় দেখুন। ভাঙতে থাকলে ইউনিয়ন পরিষদ বা পানি উন্নয়ন বোর্ডকে (পাউবো) জানান।')
        : tt('Look at the bank after each monsoon. The river can still change.', 'প্রতি বর্ষার পর পাড় দেখুন। নদী এরপরও বদলাতে পারে।'),
      note: [
        tt(`${b.high_stretches} of the ${b.stretches} stretches of bank checked here are high risk. Newest picture: ${b.last_year}.`,
          `এখানে দেখা ${num(b.stretches)}টি পাড়-অংশের মধ্যে ${num(b.high_stretches)}টি উচ্চ ঝুঁকির। সর্বশেষ ছবি: ${num(b.last_year)}।`),
        b.less_sure ? tt('On this river the score is less sure.', 'এই নদীতে হিসাবটি কম নিশ্চিত।') : '',
        warning,
      ].filter(Boolean).join(' '),
    };
  }

  const near = check?.peopleNearChanges;
  const peopleLine = near == null || near < 1
    ? []
    : [tt(`About ${roundPeople(near).toLocaleString('en-US')} people live close to the changes seen here.`, `এখানে দেখা পরিবর্তনের কাছে প্রায় ${num(roundPeople(near).toLocaleString('en-US'))} জন মানুষ থাকে।`)];
  const tell = tt('Go and look. If someone is filling it, tell the municipality or the Department of Environment.', 'গিয়ে দেখুন। কেউ ভরাট করলে পৌরসভা/সিটি কর্পোরেশন বা পরিবেশ অধিদপ্তরকে জানান।');

  const p = facts.ponds;
  if (p) {
    const narrow = tt('Canals narrower than about 30 m are too thin for these satellites to check.', 'প্রায় ৩০ মিটারের কম চওড়া খাল এই স্যাটেলাইটে ভালো দেখা যায় না।');
    const count = p.strong || p.weaker;
    const right = p.strong ? p.strong_right_in_10 : p.weaker_right_in_10;
    const oddsLine = right == null ? '' : tt(` About ${right} in 10 signs like this were real filling or plants.`, ` এমন ১০টি চিহ্নের মধ্যে প্রায় ${num(right)}টি সত্যিই ভরাট বা গাছপালা ছিল।`);
    if (count) {
      const one = count === 1;
      const atLeast = p.more_not_shown && !p.strong;
      return {
        tone: p.strong ? 'warn' : 'watch',
        title: p.strong ? tt('Ponds may be filled here', 'এখানে পুকুর ভরাট হয়ে থাকতে পারে') : tt('Some signs, not sure', 'কিছু চিহ্ন আছে, নিশ্চিত নয়'),
        lines: [
          (p.strong
            ? tt(`${count} pond${one ? '' : 's'} or wetland${one ? '' : 's'} here lost most of the water, and the sign is strong.`, `এখানে ${num(count)}টি পুকুর বা জলাভূমির বেশির ভাগ পানি হারিয়েছে, চিহ্নটি জোরালো।`)
            : tt(`${atLeast ? 'At least ' : ''}${count} pond${one ? '' : 's'} or wetland${one ? '' : 's'} here may have lost water, but the signs are weak.`, `এখানে ${atLeast ? 'অন্তত ' : ''}${num(count)}টি পুকুর বা জলাভূমি পানি হারিয়ে থাকতে পারে, তবে চিহ্ন দুর্বল।`)) + oddsLine,
          ...peopleLine,
        ],
        todo: tell,
        note: `${narrow} ${warning}`,
      };
    }
    return {
      tone: 'unknown',
      title: tt('No clear warning now', 'এখন স্পষ্ট কোনো সতর্কতা নেই'),
      lines: [tt('We found no pond or wetland that lost its water last year. That does not prove all is well.', 'গত বছর পানি হারিয়েছে এমন কোনো পুকুর বা জলাভূমি পাওয়া যায়নি। এতে সব ঠিক আছে তা প্রমাণ হয় না।'), narrow, ...peopleLine],
      todo: tt('If you see filling or rubbish in a canal, send a citizen report.', 'খালে ভরাট বা ময়লা দেখলে নাগরিক রিপোর্ট পাঠান।'),
      note: warning,
    };
  }

  const canal = facts.module === 'canalwatch';
  const ha = canal ? check?.waterToLandHa : check?.landToWaterHa;
  const size = areaLike(ha, lang);
  return {
    tone: 'unknown',
    title: tt('No risk level for this place', 'এই জায়গার ঝুঁকির মাত্রা নেই'),
    lines: [
      check?.before && check?.after
        ? size
          ? canal
            ? tt(`Between ${check.before} and ${check.after}, water was no longer seen on ${size}. The cause is not known.`, `${num(check.before)} থেকে ${num(check.after)}: ${size} জায়গায় আর পানি দেখা যায়নি। কারণ জানা নেই।`)
            : tt(`Between ${check.before} and ${check.after}, land turned into water on ${size}. Some of this can be higher river water, not erosion.`, `${num(check.before)} থেকে ${num(check.after)}: ${size} জায়গা মাটি থেকে পানি হয়েছে। এর কিছুটা ভাঙন নয়, নদীর পানি বাড়াও হতে পারে।`)
          : tt(`Between ${check.before} and ${check.after}, satellites saw no such change.`, `${num(check.before)} থেকে ${num(check.after)}: স্যাটেলাইটে এমন পরিবর্তন দেখা যায়নি।`)
        : tt('There is no satellite check here yet.', 'এখানে এখনো কোনো স্যাটেলাইট পর্যবেক্ষণ নেই।'),
      ...peopleLine,
    ],
    todo: canal ? tell : tt('Go and look at the bank, and ask people who live there.', 'গিয়ে পাড় দেখুন, সেখানকার মানুষকে জিজ্ঞেস করুন।'),
    note: warning,
  };
}

/** The whole answer as one text, for reading aloud. */
export const answerSpeech = (place: string, a: PlaceAnswer, lang: Lang) =>
  [`${place}.`, `${a.title}.`, ...a.lines, lang === 'bn' ? `কী করবেন: ${a.todo}` : `What to do: ${a.todo}`, a.note].join(' ').replace(/\.(?=\s)/g, lang === 'bn' ? '।' : '.');
