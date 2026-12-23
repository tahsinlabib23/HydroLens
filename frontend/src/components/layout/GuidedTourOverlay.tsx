import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';

export interface TourStep {
  title: string;
  body: string;
  titleBn: string;
  bodyBn: string;
  actionLabel?: string;
}

// Plain-language tour. Steps match what handleTourStepChange shows on screen (country map, a river place,
// a canal place, before/after images, citizen reports and downloads).
export const TOUR_STEPS: TourStep[] = [
  {
    title: 'The map of Bangladesh',
    body: 'Every river and canal, drawn without any outside map service. Search for your upazila or a river, or choose a place from the list.',
    titleBn: 'বাংলাদেশের মানচিত্র',
    bodyBn: 'সব নদী ও খাল দেখা যায়। আপনার উপজেলা বা নদী খুঁজুন, অথবা তালিকা থেকে একটি এলাকা বাছুন।',
  },
  {
    title: 'A river place: Sariakandi on the Jamuna',
    body: 'Red patches: water became land, such as a new sandbar. Blue patches: land became water, such as a riverbank or sandbar washed away. The two image dates are shown above the map.',
    titleBn: 'নদীর এলাকা: যমুনার সারিয়াকান্দি',
    bodyBn: 'লাল: পানি থেকে মাটি, যেমন নতুন চর। নীল: মাটি থেকে পানি, যেমন তীর বা চর ভাঙন। দুই ছবির তারিখ মানচিত্রের উপরে দেখানো আছে।',
  },
  {
    title: 'A city canal: Chaktai Khal, Chattogram',
    body: 'Shows where canal water was seen before but not later. The cause is not confirmed: it can be seasonal change, plants or filling. Check on the ground before acting.',
    titleBn: 'শহরের খাল: চাক্তাই খাল, চট্টগ্রাম',
    bodyBn: 'আগে যেখানে খালে পানি দেখা গিয়েছিল কিন্তু পরে দেখা যায়নি তা দেখায়। কারণ নিশ্চিত নয়: মৌসুমি পরিবর্তন, জলজ উদ্ভিদ বা ভরাট হতে পারে। ব্যবস্থা নেওয়ার আগে মাঠে যাচাই করুন।',
  },
  {
    title: 'Before and after images',
    body: 'Slide between two satellite images to see what changed, and when.',
    titleBn: 'আগে ও পরের ছবি',
    bodyBn: 'দুই স্যাটেলাইট ছবির মধ্যে স্লাইড করে দেখুন কী বদলেছে এবং কখন।',
  },
  {
    title: 'Report what you see, and download a summary',
    body: 'Send a photo and a short note from the ground. Print a one-page summary in Bangla and English, or download the files.',
    titleBn: 'যা দেখছেন তা জানান, সারাংশ নিন',
    bodyBn: 'মাঠ থেকে ছবি ও ছোট বার্তা পাঠান। বাংলা ও ইংরেজিতে এক পাতার সারাংশ প্রিন্ট করুন, অথবা ফাইল ডাউনলোড করুন।',
  },
];

interface GuidedTourOverlayProps {
  stepIndex: number | null;
  onStepChange: (next: number) => void;
  onClose: () => void;
  lang?: 'en' | 'bn';
}

export function GuidedTourOverlay({ stepIndex, onStepChange, onClose, lang = 'en' }: GuidedTourOverlayProps) {
  const open = stepIndex !== null && !!TOUR_STEPS[stepIndex ?? -1];
  // Not modal: the page stays usable. Escape or the close button ends the tour; focus returns to the opener.
  const boxRef = useDialogFocus<HTMLDivElement>(open, onClose, false);
  if (!open || stepIndex === null) return null;
  const step = TOUR_STEPS[stepIndex];
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);
  const total = TOUR_STEPS.length;

  return (
    <div
      ref={boxRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-title"
      lang={lang}
      className="fixed bottom-5 right-5 z-50 w-[calc(100vw-2.5rem)] max-w-[420px] bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700/80 p-4 space-y-3 focus:outline-none"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold">
          <Compass className="w-4 h-4" aria-hidden="true" />
          <span>{tt(`Tour · step ${stepIndex + 1} of ${total}`, `পরিচিতি · ধাপ ${stepIndex + 1} / ${total}`)}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-9 px-2.5 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1 text-sm text-slate-200 hover:text-white"
        >
          <X className="w-4 h-4" aria-hidden="true" />
          {tt('Close tour', 'পরিচিতি বন্ধ')}
        </button>
      </div>

      <div aria-live="polite">
        <h2 id="tour-title" className="text-base font-extrabold text-white">{bn ? step.titleBn : step.title}</h2>
        <p className="text-sm text-slate-200 leading-relaxed mt-1">{bn ? step.bodyBn : step.body}</p>
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-slate-800">
        <div className="flex gap-1">
          {TOUR_STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onStepChange(idx)}
              className={`h-2.5 rounded-full transition-all ${idx === stepIndex ? 'w-6 bg-emerald-400' : 'w-2.5 bg-slate-500 hover:bg-slate-400'}`}
              aria-label={tt(`Go to step ${idx + 1}`, `ধাপ ${idx + 1}-এ যান`)}
              aria-current={idx === stepIndex ? 'step' : undefined}
            />
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => onStepChange(stepIndex - 1)}
            className="h-9 px-2.5 rounded-lg bg-slate-800 text-sm font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40 inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            {tt('Back', 'আগে')}
          </button>
          {stepIndex < total - 1 ? (
            <button
              type="button"
              onClick={() => onStepChange(stepIndex + 1)}
              className="h-9 px-3 rounded-lg bg-emerald-400 text-slate-950 text-sm font-extrabold hover:bg-emerald-300 inline-flex items-center gap-1"
            >
              {tt('Next', 'পরের')}
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-lg bg-emerald-400 text-slate-950 text-sm font-extrabold hover:bg-emerald-300"
            >
              {tt('Finish', 'শেষ')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
