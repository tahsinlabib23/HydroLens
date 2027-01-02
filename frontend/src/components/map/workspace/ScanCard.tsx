import { LocateFixed, X } from 'lucide-react';
import { say } from '../../../i18n/localise';
import type { ScanAnywhereTarget, ScanJob, ScanMode, ScanProblem } from '../../../state/useScanAnywhere';
import { useWorkspace } from '../../../state/Workspace';
import { refusalWords, stepWords } from '../../review/serverWords';
import { Choice } from '../../ui/Choice';
import { JobProgress } from '../../ui/Data';
import { Waiting } from '../../ui/Notes';
import { NearbyCounts } from './Nearby';

const RADII = [1.5, 2.5, 4];

/** The server says "Bangladesh" where it finds no upazila: at sea, on a new char, or beyond the border. */
const NO_UPAZILA = 'Bangladesh';
const nameOf = (spot: ScanAnywhereTarget): string => {
  const upazila = spot.upazila === NO_UPAZILA ? '' : spot.upazila;
  return say(upazila && spot.suggested_label, spot.suggested_label_bn || spot.upazila_bn || '') || say('Spot on the map', 'মানচিত্রের একটি জায়গা');
};

const stepOf = (job: ScanJob) => (job.message ? stepWords(job.message) : say('Looking for clear satellite images', 'পরিষ্কার স্যাটেলাইট ছবি খোঁজা হচ্ছে'));

/** Why it did not work. This card has no dates to choose, so the advice differs from the review screen's. */
function whyNot({ text, code, spot }: ScanProblem): string {
  if (!spot)
    return code === 'bad_form'
      ? say('This spot lies outside the area that HydroLens covers. Press a spot inside Bangladesh.', 'এই জায়গা হাইড্রোলেন্সের এলাকার বাইরে। বাংলাদেশের ভেতরে কোথাও চাপ দিন।')
      : (text && refusalWords({ text, code })) || say('This spot could not be looked up.', 'এই জায়গার তথ্য পাওয়া যায়নি।');
  if (/no usable sentinel|could not find two/i.test(text)) return say('There are not two usable satellite pictures of this spot. Try another kind of picture, or another spot.', 'এই জায়গার ব্যবহারযোগ্য দুটি স্যাটেলাইট ছবি নেই। অন্য ধরনের ছবি বা অন্য জায়গা দিয়ে চেষ্টা করুন।');
  if (/too little valid/i.test(text)) return say('Cloud hid too much of this spot, so there was nothing to compare. Choose radar and try again.', 'মেঘে জায়গাটির বেশির ভাগ ঢাকা ছিল, তাই তুলনার কিছু ছিল না। রাডার বেছে নিয়ে আবার চেষ্টা করুন।');
  // "RasterioIOError: …" says nothing to a reader
  if (/^[A-Z]\w*(Error|Exception)\b/.test(text)) return say('The server could not finish this check. The picture archive may be busy. Try again in a few minutes.', 'সার্ভার পর্যবেক্ষণটি শেষ করতে পারেনি। ছবির ভান্ডার ব্যস্ত থাকতে পারে। কয়েক মিনিট পরে আবার চেষ্টা করুন।');
  return (text && refusalWords({ text, code })) || say('The check could not be made.', 'পর্যবেক্ষণটি করা যায়নি।');
}

/** Check any spot: what the server knows about the pressed place, and the start of a new satellite check there. */
export function ScanCard() {
  const work = useWorkspace();
  const { scanTarget, scanRadiusKm, changeScanRadius, scanMode, setScanMode, scanLooking, scanJob, scanRunning, scanError, launchScan, clearScan, cancelDrawing, lang } = work;
  const modes: Record<ScanMode, { name: string; what: string }> = {
    fusion: { name: say('Photo + radar', 'ছবি + রাডার'), what: say('Best choice. Photos show colours, radar helps where there is cloud.', 'সবচেয়ে ভালো। ছবিতে রং দেখা যায়, মেঘ থাকলে রাডার সাহায্য করে।') },
    sar: { name: say('Radar', 'রাডার'), what: say('Radar sees through cloud. Good in the monsoon, but it shows less detail.', 'রাডার মেঘ ভেদ করে দেখে। বর্ষায় ভালো, তবে খুঁটিনাটি কম দেখায়।') },
    optical: { name: say('Photo', 'ছবি'), what: say('Photos only. They need a clear sky on both dates.', 'শুধু ছবি। দুই তারিখেই আকাশ পরিষ্কার থাকতে হবে।') },
  };
  const sizes: Record<string, string> = {
    '1.5': say('Enough for a canal in a town.', 'শহরের একটি খালের জন্য যথেষ্ট।'),
    '2.5': say('Good for most rivers and wetlands.', 'বেশির ভাগ নদী ও জলাভূমির জন্য ভালো।'),
    '4': say('For a wide river such as the Jamuna or Padma.', 'যমুনা বা পদ্মার মতো চওড়া নদীর জন্য।'),
  };
  if (!scanTarget)
    return scanLooking ? (
      <div className="glass rounded-[20px] px-5 py-4">
        <Waiting>{say('Looking up this spot…', 'জায়গাটির তথ্য খোঁজা হচ্ছে…')}</Waiting>
      </div>
    ) : scanError ? (
      <div role="alert" className="glass flex items-start gap-3 rounded-[20px] py-3 pl-5 pr-2">
        <p className="min-w-0 flex-1 py-1.5 text-sm leading-relaxed text-foam">{whyNot(scanError)}</p>
        <button type="button" onClick={clearScan} aria-label={say('Close', 'বন্ধ করুন')} className="btn-icon !h-10 !w-10">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
    ) : null;

  const waters = scanTarget.waterways.slice(0, 4);
  const placed = scanTarget.upazila !== NO_UPAZILA;
  const other = scanJob && scanJob.spot !== scanTarget ? scanJob.spot : null; // the server is busy with another spot
  const failed = scanError?.spot && scanError.spot !== scanTarget ? scanError.spot : null;
  const label = 'mb-1.5 text-xs font-semibold text-foam';
  return (
    <section aria-label={say('Check this spot', 'এই জায়গাটি দেখুন')} className="glass sheet-in flex max-h-full flex-col overflow-hidden rounded-[20px] !bg-[rgba(6,20,23,0.88)] shadow-dock">
      <header className="flex items-start justify-between gap-2 pl-5 pr-2.5 pt-4">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold leading-snug tracking-[-0.01em] text-foam">{nameOf(scanTarget)}</h2>
          <p className="tabular mt-0.5 text-xs text-mist">
            {placed && `${say(scanTarget.upazila, scanTarget.upazila_bn || scanTarget.upazila)} · `}
            {scanTarget.lat.toFixed(4)}°N, {scanTarget.lon.toFixed(4)}°E
          </p>
        </div>
        <button type="button" onClick={cancelDrawing} aria-label={say('Close this check', 'বন্ধ করুন')} className="btn-icon -mt-1 !h-10 !w-10">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </header>
      <div aria-busy={scanLooking} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-1 pt-3 transition-opacity ${scanLooking ? 'opacity-50' : ''}`}>
        <p className="text-[13px] leading-relaxed text-mist">
          {waters.length > 0
            ? say(`In this area: ${waters.map((w) => w.name).join(', ')}.`, `এই এলাকায় আছে: ${waters.map((w) => (lang === 'bn' && w.name_bn) || w.name).join(', ')}।`)
            : say('No river or canal with a name is mapped here. You can still check the spot.', 'এখানে মানচিত্রে নামসহ কোনো নদী বা খাল নেই। তবু জায়গাটি দেখা যাবে।')}
        </p>
        {!placed && (
          <p className="mt-2 text-[13px] leading-relaxed text-foam">
            {say('This spot is in no upazila that the server knows. It may be at sea or outside Bangladesh.', 'সার্ভারের জানা কোনো উপজেলায় এই জায়গা নেই। এটি সমুদ্রে বা বাংলাদেশের বাইরে হতে পারে।')}
          </p>
        )}
        <div className="mt-4">
          <p className={label}>{say('How far around the spot', 'জায়গাটির চারপাশে কত দূর')}</p>
          <Choice
            label={say('How far around the spot', 'জায়গাটির চারপাশে কত দূর')}
            size="small"
            value={String(scanRadiusKm)}
            onChange={(km) => changeScanRadius(Number(km))}
            options={RADII.map((km) => ({ value: String(km), label: say(`${km} km`, `${km} কিমি`), disabled: scanRunning }))}
          />
          <p className="mt-1.5 text-xs text-haze">{sizes[String(scanRadiusKm)]}</p>
        </div>
        <div className="mt-4">
          <p className={label}>{say('Which pictures', 'কোন ছবি')}</p>
          <Choice
            label={say('Which pictures', 'কোন ছবি')}
            size="small"
            value={scanMode}
            onChange={setScanMode}
            options={(Object.keys(modes) as ScanMode[]).map((mode) => ({ value: mode, label: modes[mode].name, disabled: scanRunning }))}
          />
          <p className="mt-1.5 text-xs leading-relaxed text-haze">{modes[scanMode].what}</p>
        </div>
        {scanTarget.exposure?.available && (
          <div className="mt-4 border-t border-line pt-3">
            <h3 className="mb-1.5 text-sm font-bold text-foam">{say('Who and what is nearby', 'আশেপাশে কারা ও কী আছে')}</h3>
            <NearbyCounts counts={scanTarget.exposure} scope={say(`Within ${scanTarget.radius_km} km of the spot.`, `জায়গাটির ${scanTarget.radius_km} কিমির মধ্যে।`)} />
          </div>
        )}
      </div>
      <footer className="px-5 pb-4 pt-3">
        {scanError && (
          <p role="alert" className="mb-2.5 border-l-2 border-loss pl-3 text-[13px] leading-relaxed text-foam">
            {failed && say(`The check of ${nameOf(failed)} failed. `, `${nameOf(failed)}: পর্যবেক্ষণ করা যায়নি। `)}
            {whyNot(scanError)}
          </p>
        )}
        {scanJob ? (
          <>
            {other && <p className="mb-2.5 text-[13px] leading-relaxed text-foam">{say(`First the server finishes the check of ${nameOf(other)}. After that you can check this spot.`, `আগে সার্ভার ${nameOf(other)}-এর পর্যবেক্ষণ শেষ করবে। তারপর এই জায়গা দেখতে পারবেন।`)}</p>}
            <JobProgress percent={scanJob.percent} message={stepOf(scanJob)} />
            <p className={`mt-1.5 text-xs text-haze ${other ? 'hidden' : ''}`}>{say('It takes a few minutes. You can close this and look around; the result opens when it is ready.', 'কয়েক মিনিট লাগে। এটি বন্ধ করে অন্য কিছু দেখতে পারেন; তৈরি হলে ফল খুলে যাবে।')}</p>
          </>
        ) : (
          <button type="button" disabled={scanLooking} onClick={() => void launchScan()} className="btn btn-primary w-full">
            <LocateFixed className="h-4 w-4" aria-hidden="true" />
            {scanError?.spot === scanTarget ? say('Try again', 'আবার চেষ্টা করুন') : say('Check this spot now', 'এখনই দেখুন')}
          </button>
        )}
      </footer>
    </section>
  );
}

/** A check goes on when its card is closed: this shows how far it is. */
export function ScanRunning() {
  const { scanJob } = useWorkspace();
  if (!scanJob) return null;
  return (
    <div className="glass rounded-[16px] px-4 py-3">
      <p className="mb-2 text-xs font-semibold text-foam">{say('Your satellite check is being made', 'আপনার স্যাটেলাইট পর্যবেক্ষণ তৈরি হচ্ছে')}</p>
      <JobProgress percent={scanJob.percent} message={stepOf(scanJob)} />
    </div>
  );
}
