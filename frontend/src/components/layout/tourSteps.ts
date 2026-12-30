import { say } from '../../i18n/localise';
import type { StageId } from '../../state/route.ts';

export interface TourStep {
  title: string;
  body: string;
  /** the screen it is about, and the place it needs; without that place on this server the step is left out */
  stage: StageId;
  place?: string;
  /** the dates of the open check belong to what is explained */
  dates?: boolean;
  /** where the card stands on wide screens, so that it leaves free what it explains: left, lower right, or right below the date and the buttons */
  stands: 'left' | 'right' | 'beside';
}

/** Five stops: the country, a river, a canal, the two pictures, and the people on the bank. */
export const tourSteps = (known: (placeId: string) => boolean): TourStep[] =>
  (
    [
      {
        stage: 'map',
        stands: 'left',
        title: say('The map of Bangladesh', 'বাংলাদেশের মানচিত্র'),
        body: say('The rivers and canals of the whole country. Amber dots are the places HydroLens watches. Search for your upazila or a river at the top.', 'সারা দেশের নদী ও খাল। কমলা বিন্দুগুলো হাইড্রোলেন্সের নজরদারির এলাকা। উপরে আপনার উপজেলা বা নদী খুঁজুন।'),
      },
      {
        stage: 'map',
        place: 'sariakandi',
        dates: true,
        stands: 'left',
        title: say('A river: Sariakandi on the Jamuna', 'একটি নদী: যমুনার সারিয়াকান্দি'),
        body: say('Red lines: water became land, such as a new sandbar. Blue waves: land became water, such as a bank washed away.', 'লাল দাগ: পানি থেকে মাটি, যেমন নতুন চর। নীল ঢেউ: মাটি থেকে পানি, যেমন তীর ভাঙন।'),
      },
      {
        stage: 'map',
        place: 'chaktai',
        stands: 'left',
        title: say('A canal: Chaktai Khal, Chattogram', 'একটি খাল: চাক্তাই খাল, চট্টগ্রাম'),
        body: say('Red shows where water was seen before but not later. Season, plants or filling can be the cause. Check on the ground before acting.', 'লাল দেখায় কোথায় আগে পানি ছিল, পরে দেখা যায়নি। কারণ হতে পারে ঋতু, জলজ উদ্ভিদ বা ভরাট। ব্যবস্থা নেওয়ার আগে মাঠে যাচাই করুন।'),
      },
      {
        stage: 'compare',
        stands: 'beside',
        title: say('Before and after', 'আগে ও পরে'),
        body: say('Drag the white line to see the earlier picture on its left and the later one on its right.', 'সাদা দাগটি টানুন: বাঁয়ে আগের ছবি, ডানে পরের ছবি।'),
      },
      {
        stage: 'community',
        stands: 'right',
        title: say('Tell others what you see', 'যা দেখছেন তা জানান'),
        body: say('Send a photo and a short note from the bank. “Reports” at the top right has a one-page summary to print and the files to download.', 'নদীর পাড় থেকে ছবি ও ছোট লেখা পাঠান। উপরে ডানে “রিপোর্টসমূহ” থেকে এক পাতার সারাংশ প্রিন্ট করুন বা ফাইল নামান।'),
      },
    ] satisfies TourStep[]
  ).filter((step: TourStep) => !step.place || known(step.place));
