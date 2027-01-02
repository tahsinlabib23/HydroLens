import { useEffect, useState, type ReactNode } from 'react';
import { Eye, EyeOff, Send } from 'lucide-react';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { longDate } from '../../utils/format';
import { ListenButton } from '../common/ListenButton';
import { Sheet } from '../ui/Sheet';
import { KindPicture } from './KindPicture';
import { kindName } from './reportKinds';
import { SpotPicture } from './SpotPicture';
import { checkSpot, hasContent, stepOfError, type Draft } from './report/draft';
import { PhotoStep, usePicture } from './report/PhotoStep';
import { PlaceStep } from './report/PlaceStep';
import { PhotoMissing, ReportSent, ReportWaiting } from './report/ReportSent';
import { clearDraft, editDraft, sendReport, setPending, startAgain, useReport } from './report/reportStore';
import { Step } from './report/Step';
import { useKeyboardInset } from './report/useKeyboardInset';
import { WordsStep } from './report/WordsStep';

type StepName = 'photo' | 'place' | 'words';

const THUMB = 'h-12 w-14 shrink-0 rounded-lg';

/** The design centres the title; the empty space at the left weighs up the close button at the right. */
const Centred = ({ children }: { children: ReactNode }) => <span className="block pl-9 text-center">{children}</span>;

/** What the server said, in the reader's language where it is about the spot. */
const placeRefused = () => say('The server did not take this spot. Mark it again, near the place the report goes to.', 'সার্ভার এই জায়গাটি নেয়নি। রিপোর্ট যে এলাকায় যাচ্ছে, তার কাছে আবার চিহ্নিত করুন।');

/** Report what you see: photo, place, words. Opens over any screen. */
export function ReportSheet() {
  const work = useWorkspace();
  const { activeRegion, regions, stage: screen, reportPoint, setReportPoint, closeDialog, openDialog, selectPlace, reloadObservations } = work;
  const { draft, photo, stage, saved, sent, trouble, pending } = useReport();
  const waitingFor = pending.gps ? 'place' : pending.photo ? 'photo' : pending.voice ? 'words' : null;
  const [held, setHeld] = useState(false);
  const placeId = activeRegion?.id ?? null;
  const [open, setOpen] = useState<StepName | null>(reportPoint ? 'place' : null);
  const [kindMissing, setKindMissing] = useState(false);
  const keyboard = useKeyboardInset();
  const picture = usePicture(photo);

  const edit = (part: Partial<Draft>) => {
    if (part.category) setKindMissing(false);
    editDraft(part, placeId);
  };
  // a spot pressed on the map while this window was closed
  useEffect(() => {
    if (!reportPoint) return;
    const [lng, lat] = reportPoint;
    editDraft({ lat: lat.toFixed(6), lng: lng.toFixed(6), accuracyM: null }, placeId);
    setReportPoint(null);
    setOpen('place');
  }, [reportPoint, placeId, setReportPoint]);

  const spot = checkSpot(draft, activeRegion?.bbox);
  const begun = hasContent(draft) || Boolean(photo);
  const otherPlace = hasContent(draft) && draft.regionId !== null && placeId !== null && draft.regionId !== placeId;
  const startedFor = otherPlace ? regions.find((r) => r.id === draft.regionId)?.label : undefined;
  const sending = stage === 'sending' || stage === 'sending-photo';
  const wrongStep = trouble ? stepOfError(`${trouble.code} ${trouble.message}`) : null;
  const badSpot = spot.state === 'far' || spot.state === 'unfinished' || spot.state === 'abroad';

  // open the step the server was unhappy with
  useEffect(() => {
    if (wrongStep) setOpen(wrongStep);
  }, [wrongStep, trouble]);

  const movePlace = (id: string) => {
    selectPlace(id, screen);
    editDraft({ regionId: id }, id);
  };
  useEffect(() => {
    if (!waitingFor) setHeld(false);
  }, [waitingFor]);
  /** `anyway`: without what has not arrived yet. */
  const send = (anyway = false) => {
    if (!placeId || sending || otherPlace) return;
    if (!draft.category) {
      setKindMissing(true);
      setOpen('words');
    } else if (badSpot) setOpen('place');
    else if (waitingFor && !anyway) {
      setOpen(waitingFor);
      setHeld(true);
    }
    else void sendReport(placeId, activeRegion?.label ?? placeId, reloadObservations);
  };
  const toggle = (step: StepName) => () => setOpen(open === step ? null : step);

  if (stage === 'waiting' && sent) {
    return (
      <Sheet
        title={sent.code ? say('The photo is waiting', 'ছবিটি অপেক্ষায় আছে') : say('Kept on this device', 'এই যন্ত্রে রাখা আছে')}
        onClose={() => {
          startAgain();
          closeDialog();
        }}
      >
        <ReportWaiting report={sent} />
      </Sheet>
    );
  }
  if (stage === 'sent' && sent) {
    return (
      <Sheet
        title={say('Sent. Thank you', 'পৌঁছেছে। ধন্যবাদ')}
        onClose={() => {
          startAgain(); // the next time this opens, it is a new report
          closeDialog();
        }}
      >
        <ReportSent report={sent} />
      </Sheet>
    );
  }
  if (saved) {
    return (
      <Sheet title={stage === 'photo-failed' ? say('The photo did not get through', 'ছবিটি পৌঁছায়নি') : say('Almost done', 'প্রায় শেষ')} onClose={closeDialog}>
        <PhotoMissing photo={photo} sending={sending} reason={trouble?.message} code={trouble?.code} onRetry={() => void sendReport(saved.report.regionId, regions.find((r) => r.id === saved.report.regionId)?.label ?? saved.report.regionId, reloadObservations)} />
      </Sheet>
    );
  }

  const spotLine =
    spot.state === 'none'
      ? say('GPS or tap the map', 'জিপিএস বা মানচিত্র')
      : spot.state === 'good'
        ? draft.accuracyM != null
          ? say(`Marked, within ${draft.accuracyM}\u00a0m`, `চিহ্নিত, ভুল প্রায় ${draft.accuracyM}\u00a0মিটার`)
          : say('Marked', 'চিহ্নিত হয়েছে')
        : spot.state === 'far'
          ? say('Too far from the chosen place', 'বেছে নেওয়া এলাকা থেকে অনেক দূরে')
          : spot.state === 'abroad'
            ? say('Not in Bangladesh', 'বাংলাদেশে নয়')
            : say('One number is still missing', 'একটি সংখ্যা এখনো বাকি');
  const seenOn = longDate(`${draft.seenDate}T12:00:00+06:00`);
  const spotAt = spot.state === 'good' || spot.state === 'far' ? spot.at : null;

  return (
    <Sheet
      title={<Centred>{say('Seen something?', 'কিছু দেখেছেন?')}</Centred>}
      intro={<Centred>{say('A filled canal, a collapsing bank. Three steps, and an official can check it.', 'ভরাট খাল, ভাঙা পাড়। তিনটি ধাপ, তারপর একজন কর্মকর্তা দেখতে পারবেন।')}</Centred>}
      onClose={closeDialog}
      footer={
        <div style={{ paddingBottom: keyboard }}>
          {trouble && !wrongStep && (
            <p role="alert" className="mb-3 text-[13px] leading-snug text-loss-text">
              {trouble.message} <span className="text-mist">{say('Your report is kept here. Press Send again later.', 'আপনার রিপোর্ট এখানে রাখা আছে। পরে আবার পাঠান।')} {photo && say('The photo stays only while this page is open.', 'ছবিটি থাকবে শুধু এই পাতা খোলা থাকা পর্যন্ত।')}</span>
            </p>
          )}
          {held && waitingFor && (
            <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[13px] leading-snug text-place-text">
              <span>
                {waitingFor === 'place'
                  ? say('Your position has not been found yet.', 'আপনার অবস্থান এখনো পাওয়া যায়নি।')
                  : waitingFor === 'photo'
                    ? say('The picture is still being opened.', 'ছবিটি এখনো খোলা হচ্ছে।')
                    : say('Still listening to you.', 'এখনো আপনার কথা শোনা হচ্ছে।')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPending({ gps: false, photo: false, voice: false });
                  send(true);
                }}
                className="btn btn-sm btn-quiet !min-h-[40px]"
              >
                {say('Send without it', 'এটি ছাড়াই পাঠান')}
              </button>
            </div>
          )}
          <button type="button" onClick={() => send()} disabled={sending || !placeId || otherPlace} className="btn btn-primary min-h-[50px] w-full text-[15px] font-extrabold">
            {sending ? null : <Send className="h-4 w-4" aria-hidden="true" />}
            {sending ? say('Sending…', 'পাঠানো হচ্ছে…') : say('Send report', 'রিপোর্ট পাঠান')}
          </button>
          <p className="mt-2.5 text-center text-xs leading-snug text-haze">
            {draft.category
              ? say(`Goes to ${activeRegion?.label ?? ''}`, `যাবে: ${activeRegion?.label ?? ''}`)
              : say('Only step 3 is needed. A photo and the exact spot help officials find it.', 'শুধু ৩ নম্বর ধাপটি লাগবেই। ছবি ও সঠিক জায়গা থাকলে কর্মকর্তারা সহজে খুঁজে পান।')}
          </p>
        </div>
      }
    >
      <fieldset disabled={sending} className="min-w-0">
        {otherPlace && (
          <div role="alert" className="mb-3 rounded-2xl bg-place-soft p-4 text-[13px] leading-relaxed text-foam">
            <p>
              {say(
                `You began this report for ${startedFor || 'another place'}. Now ${activeRegion?.label} is open.`,
                `এই রিপোর্ট শুরু করেছিলেন ${startedFor || 'অন্য এলাকার'}${startedFor ? '-এর' : ''} জন্য। এখন খোলা আছে ${activeRegion?.label}।`,
              )}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {startedFor && (
                <button type="button" onClick={() => movePlace(draft.regionId!)} className="btn btn-sm btn-light !min-h-[40px]">
                  {say(`Go back to ${startedFor}`, `${startedFor} এলাকায় ফিরুন`)}
                </button>
              )}
              <button type="button" onClick={() => editDraft({ regionId: placeId }, placeId)} className="btn btn-sm btn-quiet !min-h-[40px]">
                {say('Use it for this place', 'এই এলাকার জন্য রাখুন')}
              </button>
              <button type="button" onClick={clearDraft} className="btn btn-sm btn-quiet !min-h-[40px]">
                {say('Delete it', 'মুছে ফেলুন')}
              </button>
            </div>
          </div>
        )}

        <ol className="grid gap-2">
          <Step
            number={1}
            title={say('Add a photo', 'একটি ছবি দিন')}
            line={photo ? say('Ready to send', 'পাঠানোর জন্য তৈরি') : say('From the bank, if it is safe', 'পাড় থেকে, নিরাপদ হলে')}
            done={Boolean(photo)}
            open={open === 'photo'}
            onToggle={toggle('photo')}
            picture={picture && <img src={picture} alt="" className={`${THUMB} object-cover`} />}
          >
            <PhotoStep photo={photo} />
          </Step>
          <Step
            number={2}
            title={say('Mark the place', 'জায়গাটি দেখান')}
            line={spotLine}
            done={spot.state === 'good'}
            trouble={wrongStep === 'place' || badSpot}
            open={open === 'place'}
            onToggle={toggle('place')}
            picture={spotAt && <SpotPicture at={spotAt} small className={THUMB} />}
          >
            <PlaceStep draft={draft} spot={spot} error={wrongStep === 'place' ? placeRefused() : null} edit={edit} movePlace={movePlace} />
          </Step>
          <Step
            number={3}
            title={say('Say what happened', 'কী হয়েছে বলুন')}
            line={draft.category ? <>{kindName(draft.category)} <span className="whitespace-nowrap text-haze">{seenOn}</span></> : kindMissing ? say('Choose what you see', 'কী দেখছেন বেছে নিন') : say('One line is enough', 'এক লাইনই যথেষ্ট')}
            done={Boolean(draft.category)}
            trouble={wrongStep === 'words' || kindMissing}
            open={open === 'words'}
            onToggle={toggle('words')}
            picture={draft.category && <KindPicture kind={draft.category} className="h-8 w-[52px]" />}
          >
            <WordsStep
              draft={draft}
              edit={edit}
              error={kindMissing ? say('Choose one of these first.', 'আগে একটি বেছে নিন।') : wrongStep === 'words' ? say('The server did not take this step. Check the date and the text, then send again.', 'সার্ভার এই ধাপটি নেয়নি। তারিখ ও লেখা দেখে আবার পাঠান।') : null}
            />
          </Step>
        </ol>
      </fieldset>

      <div className="mt-5 space-y-2.5 text-[13px] leading-relaxed text-mist">
        <p className="flex gap-2.5">
          <Eye className="mt-[3px] h-4 w-4 shrink-0 text-accent-text" aria-hidden="true" />
          <span>{say('Everybody sees at once: the kind of report, the spot and the date.', 'সবাই সঙ্গে সঙ্গে দেখবেন: রিপোর্টের ধরন, জায়গা ও তারিখ।')}</span>
        </p>
        <p className="flex gap-2.5">
          <EyeOff className="mt-[3px] h-4 w-4 shrink-0 text-place-text" aria-hidden="true" />
          <span>{say('Your note and photo appear only after an official has checked them. Only officials see your name.', 'আপনার লেখা ও ছবি দেখা যাবে কর্মকর্তা দেখার পরে। আপনার নাম শুধু কর্মকর্তারা দেখেন।')}</span>
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 text-[13px] font-semibold">
        <button type="button" onClick={() => openDialog('privacy')} className="min-h-[40px] text-accent-text underline decoration-accent/50 underline-offset-4 hover:text-foam">
          {say('How we treat your data', 'আপনার তথ্য কীভাবে রাখা হয়')}
        </button>
        {begun && !otherPlace && !sending && (
          <button
            type="button"
            onClick={() => {
              clearDraft();
              setOpen(null);
            }}
            className="min-h-[40px] text-mist underline decoration-white/30 underline-offset-4 hover:text-foam"
          >
            {say('Start over', 'সব মুছে নতুন করুন')}
          </button>
        )}
      </div>
      <ListenButton
        className="mt-1.5"
        about={say('how to report', 'যেভাবে জানাবেন')}
        text={say(
          'To send a report. One: add a photo, if it is safe where you stand. Two: mark the place with your phone, or on the map. Three: choose what you see. Then press Send report.',
          'রিপোর্ট পাঠাতে: এক, নিরাপদ জায়গা থেকে একটি ছবি দিন। দুই, ফোনের লোকেশন বা মানচিত্র দিয়ে জায়গাটি দেখান। তিন, কী দেখছেন তা বেছে নিন। তারপর রিপোর্ট পাঠান বাটনে চাপ দিন।',
        )}
      />
    </Sheet>
  );
}
