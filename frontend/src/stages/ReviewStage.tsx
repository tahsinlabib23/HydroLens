import { useCallback, useEffect } from 'react';
import { AiReview } from '../components/review/AiReview';
import { History } from '../components/review/History';
import { NewCheck } from '../components/review/NewCheck';
import { OpenCheck } from '../components/review/OpenCheck';
import { Section } from '../components/review/Section';
import { MarkedSpots } from '../components/map/workspace/MarkedSpots';
import { StageHeader } from '../components/shell/StageHeader';
import { say } from '../i18n/localise';
import { useWorkspace } from '../state/Workspace';

type Part = 'review-open' | 'review-new' | 'review-ai' | 'review-spots' | 'review-history';

/** The list of the map workspace is one column wide; on a wide page two columns are easier to look through. */
const TWO_COLUMNS =
  'lg:[&_ol]:grid lg:[&_ol]:grid-cols-2 lg:[&_ol]:gap-x-14 lg:[&_li]:!border-b lg:[&_li]:!border-t-0 lg:[&_li]:!border-hair lg:[&_li>div]:block lg:[&_li>div>div:last-child]:mt-2';

const smooth = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/** The light table: the pictures the satellites took of a place, laid side by side, and what can be asked of them. */
export default function ReviewStage() {
  const { spotHistoryOf, showOnMap, stage } = useWorkspace();
  const goToPart = useCallback((part: Part) => {
    const target = document.getElementById(part);
    target?.scrollIntoView({ behavior: smooth(), block: 'start' });
    target?.focus({ preventScroll: true });
  }, []);

  // the history of a spot was asked for, here or on the map: bring it into view once the page stands
  const onScreen = stage === 'review';
  useEffect(() => {
    if (spotHistoryOf === null || !onScreen) return;
    const timer = window.setTimeout(() => goToPart('review-history'), 120);
    return () => window.clearTimeout(timer);
  }, [spotHistoryOf, onScreen, goToPart]);

  const parts: Array<[Part, string]> = [
    ['review-open', say('Before and after', 'আগে ও পরে')],
    ['review-new', say('New check', 'নতুন পর্যবেক্ষণ')],
    ['review-ai', say('AI second look', 'এআইয়ের মত')],
    ['review-spots', say('Marked spots', 'চিহ্নিত জায়গা')],
    ['review-history', say('Two years', 'দুই বছর')],
  ];

  return (
    <>
      <StageHeader
        title={say('Satellite and AI review', 'স্যাটেলাইট ও এআই যাচাই')}
        intro={say('Lay two satellite pictures side by side and see where water and land changed places. Every mark is a reason to go and look, not proof.', 'দুটি স্যাটেলাইট ছবি পাশাপাশি রেখে দেখুন কোথায় পানি ও মাটির জায়গা বদলেছে। প্রতিটি চিহ্ন গিয়ে দেখার কারণ, প্রমাণ নয়।')}
      />
      <nav aria-label={say('Parts of this page', 'এই পাতার অংশ')} className="relative mx-auto max-w-[1240px] px-5 sm:px-8">
        <ul className="-mx-5 flex gap-x-7 overflow-x-auto border-b border-line px-5 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {parts.map(([id, name]) => (
            <li key={id} className="shrink-0">
              <a
                href={`#${id}`}
                onClick={(e) => {
                  e.preventDefault(); // the address belongs to the screens
                  goToPart(id);
                }}
                className="flex min-h-[44px] items-center text-sm font-semibold text-mist transition-colors hover:text-foam"
              >
                {name}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="relative space-y-16 pt-9 sm:space-y-24 sm:pt-12">
        <Section id="review-open" title={say('Before and after', 'আগে ও পরে')} intro={say('The two pictures of the open check, as the satellites took them.', 'খোলা পর্যবেক্ষণের দুটি ছবি, স্যাটেলাইট যেমন তুলেছে।')}>
          <OpenCheck onNew={() => goToPart('review-new')} />
        </Section>
        <Section
          id="review-new"
          className="bg-deep py-14 sm:py-20"
          title={say('Compare new pictures', 'নতুন ছবি তুলনা করুন')}
          intro={say('A satellite passes over every few days. Pick two days, and the server finds out where the river, the canal or the land has moved.', 'কয়েক দিন পরপর স্যাটেলাইট ওপর দিয়ে যায়। দুটি দিন বাছুন, সার্ভার খুঁজে বের করবে নদী, খাল বা জমি কোথায় বদলেছে।')}
        >
          <NewCheck />
        </Section>
        <Section id="review-ai" title={say('A second look by the AI', 'এআইয়ের দ্বিতীয় মত')} intro={say('A computer model sorts the ground in the later picture. Use it to find spots worth a visit, never as the last word.', 'একটি কম্পিউটার মডেল পরের ছবির মাটি আলাদা করে। দেখার মতো জায়গা খুঁজতে ব্যবহার করুন, শেষ কথা হিসেবে নয়।')}>
          <AiReview />
        </Section>
        <Section id="review-spots" title={say('Marked spots', 'চিহ্নিত জায়গা')} intro={say('Where the open check saw water and land change places. Go to the largest first, or ask what happened there over two years.', 'খোলা পর্যবেক্ষণে যেখানে পানি ও মাটির জায়গা বদলেছে। আগে বড়গুলোতে যান, অথবা দুই বছরে সেখানে কী হয়েছে দেখুন।')}>
          <div className={TWO_COLUMNS}>
            <MarkedSpots onShow={(lat, lng) => showOnMap(lat, lng)} />
          </div>
        </Section>
        <Section id="review-history" className="pb-8" title={say('Two years, month by month', 'দুই বছর, মাসে মাসে')} intro={say('A dry canal in March can be full in August. Look at two whole years before you call it filled.', 'মার্চে শুকনো খাল আগস্টে ভরা থাকতে পারে। ভরাট বলার আগে পুরো দুই বছর দেখুন।')}>
          <History />
        </Section>
      </div>
    </>
  );
}
