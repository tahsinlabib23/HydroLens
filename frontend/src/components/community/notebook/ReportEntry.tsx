import { FilePlus2, MapPin } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import type { ObservationItem } from '../../../types/canalwatch';
import { longDate } from '../../../utils/format';
import { useUser } from '../../../utils/session';
import { freshDraft, fromReport } from '../../ops/cases/newCaseDraft.ts';
import { changeDesk, seenAtDesk, useDesk } from '../../ops/deskStore.ts';
import { KindPicture } from '../KindPicture';
import { inOneLanguage, kindName } from '../reportKinds';
import { SpotPicture } from '../SpotPicture';
import { pointOf } from '../ground';
import { ReviewButtons, ReviewState } from './ReviewState';

/** One report, as a running note: what, how sure, the words, and the ground it is about. */
export function ReportEntry({ report, official, onReviewed }: { report: ObservationItem; official: boolean; onReviewed: () => void }) {
  const { showOnMap, showLayer, goTo } = useWorkspace();
  const user = useUser();
  const { newCase } = useDesk();
  const at = pointOf(report.geometry_json);
  const sent = longDate(report.created_at);
  const kind = kindName(report.category);
  const zone = report.microzone_label || report.microzone_code;
  const checked = report.status === 'field_verified';
  const onMap = () => {
    if (!at) return;
    showLayer('field-reports', true);
    showOnMap(at[1], at[0]);
  };

  const openCase = () => {
    const begun = newCase && (newCase.ownTitle || newCase.notes.trim() || newCase.spot || newCase.picked);
    if (begun && !window.confirm(say('A new case that you have not saved yet is on the desk. Replace it with this report?', 'ডেস্কে একটি নতুন কেস লেখা আছে, এখনো রাখা হয়নি। এই রিপোর্ট দিয়ে সেটি বদলে দেবেন?'))) return;
    seenAtDesk(user?.id ?? null); // the desk is emptied for another person, so it has to know who comes before the case is put on it
    changeDesk({ part: 'cases', newCase: { ...fromReport({ ...freshDraft({ id: report.region_id }), from: 'report' }, report) } });
    goTo('ops');
  };

  return (
    <article className="grid gap-x-8 gap-y-4 md:grid-cols-[minmax(0,1fr)_200px] lg:grid-cols-[minmax(0,1fr)_170px] lg:gap-x-6 xl:grid-cols-[minmax(0,1fr)_200px] xl:gap-x-8">
      <div className="min-w-0">
        <div className="flex items-start gap-3.5">
          <KindPicture kind={report.category} className="-mt-1 h-9 w-[60px]" />
          <div className="min-w-0">
            <h3 className="text-[19px] font-bold leading-snug tracking-[-0.01em] text-foam">{kind}</h3>
            <ReviewState status={report.status} progress={report.progress} />
          </div>
        </div>
        {report.note !== null ? (
          <p className="mt-3 max-w-[60ch] whitespace-pre-wrap break-words text-base leading-relaxed text-foam/90">{inOneLanguage(report.note)}</p>
        ) : (
          <p className="mt-3 max-w-[52ch] text-sm leading-relaxed text-mist">{say('The note and photo are shown after an official has checked this report.', 'একজন কর্মকর্তা দেখার পরে লেখা ও ছবি দেখানো হবে।')}</p>
        )}
        {report.photo_path && (
          <a href={api.fileUrl.observationPhoto(report.id)} target="_blank" rel="noreferrer" className="mt-3.5 block min-h-[80px] w-fit min-w-[120px] max-w-full overflow-hidden rounded-xl bg-white/5" aria-label={say('Open the photo in full size', 'ছবিটি বড় করে খুলুন')}>
            <img src={api.fileUrl.observationPhoto(report.id)} alt={say(`Photo from the field: ${kind}`, `মাঠের ছবি: ${kind}`)} loading="lazy" className="max-h-[300px] w-auto max-w-full" />
          </a>
        )}
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-haze">
          {report.reporter && <span>{say('Sent by', 'পাঠিয়েছেন')} {inOneLanguage(report.reporter)}</span>}
          {sent && sent !== longDate(report.observed_at) && <span>{say(`Sent on ${sent}`, `পাঠানো হয়েছে ${sent}`)}</span>}
          {zone && <span>{say(`In watch zone ${zone}`, `নজরদারি এলাকা: ${zone}`)}</span>}
          {!at && <span>{say('No exact spot given', 'সঠিক জায়গা দেওয়া হয়নি')}</span>}
        </p>
        {official && !checked && report.note !== null && <p className="mt-1 text-xs text-haze">{say('Only officials see the note, photo and name now.', 'লেখা, ছবি ও নাম এখন শুধু কর্মকর্তারা দেখছেন।')}</p>}
        {official && <ReviewButtons status={report.status} about={kind} onSet={(status) => api.reviewObservation(report.id, status).then(onReviewed)} />}
        {official && checked && report.progress === 'verified' && (
          <button type="button" onClick={openCase} className="btn btn-sm btn-light mt-2 !min-h-[40px]">
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            {say('Open a case', 'কেস খুলুন')}
          </button>
        )}
      </div>
      {at && (
        <div>
          <SpotPicture at={[at[1], at[0]]} accuracyM={report.accuracy_m} scale className="aspect-[5/2] rounded-xl md:aspect-[4/3]" />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3">
            <button type="button" onClick={onMap} className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-accent-text hover:text-foam">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              {say('Show on the map', 'মানচিত্রে দেখুন')}
            </button>
            {report.accuracy_m ? <span className="text-xs text-haze">± {Math.round(report.accuracy_m)} m</span> : null}
          </div>
        </div>
      )}
    </article>
  );
}
