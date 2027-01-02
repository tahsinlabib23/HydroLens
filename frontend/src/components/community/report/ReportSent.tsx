import { useEffect, useRef, type ReactNode } from 'react';
import { NotebookPen, RotateCw } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { Waiting } from '../../ui/Notes';
import { SpotPicture } from '../SpotPicture';
import { kindName } from '../reportKinds';
import { PhotoPicker } from './PhotoStep';
import { finishWithoutPhoto, startAgain, type SentReport } from './reportStore';

/** Puts the reading position on the answer when it takes the place of the form. */
function Answer({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} role="status" className="outline-none">
      {children}
    </div>
  );
}

function Next({ when, children, now }: { when: string; children: ReactNode; now?: boolean }) {
  return (
    <li className="relative pb-4 pl-6 last:pb-0 before:absolute before:left-[5px] before:top-3 before:h-full before:w-px before:bg-line last:before:hidden">
      <span aria-hidden="true" className={`absolute left-0 top-[5px] h-[11px] w-[11px] rounded-full border-2 ${now ? 'border-accent bg-accent' : 'border-haze bg-tide'}`} />
      <p className="text-sm font-bold leading-snug text-foam">{when}</p>
      <p className="mt-0.5 text-[13px] leading-relaxed text-mist">{children}</p>
    </li>
  );
}

/** Shown only after the server has said that it has the report. */
export function ReportSent({ report }: { report: SentReport }) {
  const { regions, closeDialog, selectPlace } = useWorkspace();
  const place = regions.find((r) => r.id === report.regionId)?.label;
  return (
    <>
      <Answer>
        {report.at && <SpotPicture at={report.at} accuracyM={report.accuracyM} scale className="mb-4 aspect-[2/1] rounded-xl" />}
        <p className="text-[15px] font-semibold leading-snug text-foam">
          {kindName(report.category)}
          {place && <span className="font-medium text-mist"> · {place}</span>}
        </p>
        <p className="mt-1 text-[13px] text-mist">
          {report.photo === 'sent'
            ? say('With your photo.', 'আপনার ছবিসহ।')
            : report.photo === 'left-out'
              ? say('Without the photo.', 'ছবি ছাড়া।')
              : ''}
        </p>
        {report.code && (
          <div className="mt-4 border-l-2 border-sand pl-4">
            <p className="text-xs font-semibold text-mist">{say('Code of your report', 'আপনার রিপোর্টের কোড')}</p>
            <p translate="no" className="select-all font-mono text-[26px] font-bold leading-tight tracking-[0.06em] text-foam">
              {report.code}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-mist">{say('Write it down. With it you can see in the field notebook what became of your report.', 'লিখে রাখুন। এই কোড দিয়ে মাঠের খাতায় দেখতে পারবেন আপনার রিপোর্টের কী হলো।')}</p>
          </div>
        )}
      </Answer>
      <ol className="mt-5">
        <Next now when={say('Now', 'এখন')}>
          {say('Everybody can see what kind of report it is, the spot and the date.', 'রিপোর্টের ধরন, জায়গা ও তারিখ সবাই দেখতে পাচ্ছেন।')}
        </Next>
        <Next when={say('Then an official checks it', 'এরপর একজন কর্মকর্তা দেখবেন')}>
          {report.photo === 'sent' ? say('Until then your note and photo stay hidden.', 'তার আগ পর্যন্ত আপনার লেখা ও ছবি গোপন থাকে।') : say('Until then your note stays hidden.', 'তার আগ পর্যন্ত আপনার লেখা গোপন থাকে।')}
        </Next>
        <Next when={say('After that', 'তারপর')}>
          {report.photo === 'sent' ? say('Note and photo appear for everybody. Your name never does.', 'লেখা ও ছবি সবাই দেখতে পাবেন। আপনার নাম কখনো দেখানো হয় না।') : say('The note appears for everybody. Your name never does.', 'লেখাটি সবাই দেখতে পাবেন। আপনার নাম কখনো দেখানো হয় না।')}
        </Next>
      </ol>
      <div className="mt-6 grid gap-2">
        <button
          type="button"
          onClick={() => {
            startAgain();
            closeDialog();
            selectPlace(report.regionId, 'community');
          }}
          className="btn btn-primary w-full"
        >
          <NotebookPen className="h-[18px] w-[18px]" aria-hidden="true" />
          {say('See reports of this place', 'এই এলাকার রিপোর্ট দেখুন')}
        </button>
        <button type="button" onClick={startAgain} className="btn btn-quiet w-full">
          {say('Send another', 'আরেকটি পাঠান')}
        </button>
      </div>
    </>
  );
}

/** There was no connection: the report has not been sent, and nothing here may look as if it had. */
export function ReportWaiting({ report }: { report: SentReport }) {
  const { regions, closeDialog, selectPlace } = useWorkspace();
  const place = regions.find((r) => r.id === report.regionId)?.label;
  return (
    <>
      <Answer>
        <p className="text-[15px] font-semibold leading-snug text-foam">
          {kindName(report.category)}
          {place && <span className="font-medium text-mist"> · {place}</span>}
        </p>
        {report.code ? (
          <p className="mt-3 text-sm leading-relaxed text-foam">
            {say('Your report has arrived. Only the photo could not be sent yet. Code of the report:', 'আপনার রিপোর্ট পৌঁছেছে। শুধু ছবিটি এখনো পাঠানো যায়নি। রিপোর্টের কোড:')}{' '}
            <strong translate="no" className="select-all font-mono">{report.code}</strong>
          </p>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-foam">{say('The server cannot be reached, so your report has not been sent yet.', 'সার্ভারে পৌঁছানো যাচ্ছে না, তাই আপনার রিপোর্ট এখনো পাঠানো হয়নি।')}</p>
        )}
        <p className="mt-2 text-sm leading-relaxed text-mist">
          {say('It goes out by itself when you open HydroLens here with a connection. Until then only this device has it.', 'এখানে সংযোগসহ HydroLens খুললে এটি নিজেই চলে যাবে। তার আগ পর্যন্ত এটি শুধু এই যন্ত্রে আছে।')}
        </p>
      </Answer>
      <div className="mt-6 grid gap-2">
        <button
          type="button"
          onClick={() => {
            startAgain();
            closeDialog();
            selectPlace(report.regionId, 'community');
          }}
          className="btn btn-primary w-full"
        >
          <NotebookPen className="h-[18px] w-[18px]" aria-hidden="true" />
          {say('See what is waiting', 'কী অপেক্ষায় আছে দেখুন')}
        </button>
        <button type="button" onClick={startAgain} className="btn btn-quiet w-full">
          {say('Write another', 'আরেকটি লিখুন')}
        </button>
      </div>
    </>
  );
}

/** The server's reasons for refusing a photo are in English only; anything else is already in the reader's language. */
function photoReason(message = '', code = ''): string {
  const said = code || message;
  if (/8 MB|too many pixels/i.test(said)) return say('The photo is too large for the server. Choose a smaller one.', 'ছবিটি সার্ভারের জন্য বেশি বড়। ছোট একটি ছবি বেছে নিন।');
  if (/format|empty/i.test(said)) return say('The server could not open this photo. Choose another one.', 'সার্ভার ছবিটি খুলতে পারেনি। অন্য একটি ছবি বেছে নিন।');
  return message;
}

/** The server has the report, but not its photo yet. */
export function PhotoMissing({ photo, sending, reason, code, onRetry }: { photo: File | null; sending: boolean; reason?: string; code?: string; onRetry: () => void }) {
  return (
    <Answer>
      <p className="text-sm leading-relaxed text-foam">{say('Your report has arrived. Only the photo is still missing.', 'আপনার রিপোর্ট পৌঁছেছে। শুধু ছবিটি বাকি।')}</p>
      {sending ? (
        <Waiting className="mt-4">{say('Sending the photo…', 'ছবি পাঠানো হচ্ছে…')}</Waiting>
      ) : (
        <>
          <p role="alert" className="mb-4 mt-2 text-[13px] leading-relaxed text-loss-text">
            {photoReason(reason, code)}
          </p>
          <PhotoPicker photo={photo} />
          <div className="mt-5 grid gap-2">
            <button type="button" disabled={!photo} onClick={onRetry} className="btn btn-primary w-full">
              <RotateCw className="h-[18px] w-[18px]" aria-hidden="true" />
              {say('Send the photo again', 'ছবি আবার পাঠান')}
            </button>
            <button type="button" onClick={finishWithoutPhoto} className="btn btn-quiet w-full">
              {say('Finish without the photo', 'ছবি ছাড়াই শেষ করুন')}
            </button>
          </div>
        </>
      )}
    </Answer>
  );
}
