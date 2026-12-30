import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { longDate } from '../../../utils/format';
import { kindText } from '../../community/reportKinds.ts';
import { Nothing, Problem, Waiting } from '../../ui/Notes';
import { changeDesk, type NewCaseDraft } from '../deskStore.ts';
import { reportState } from '../reportState.ts';
import { fromReport, spotOfReport } from './newCaseDraft.ts';

/** The field reports of the open place, newest first. Choosing one fills in place, kind and the words of the report. */
export function PickReport({ draft }: { draft: NewCaseDraft }) {
  const { observations, observationsState, observationsMessage, reloadObservations, activeRegion } = useWorkspace();
  if (!observations.length) {
    if (observationsState === 'loading') return <Waiting className="mt-5">{say('Fetching the field reports…', 'মাঠের রিপোর্ট আনা হচ্ছে…')}</Waiting>;
    if (observationsState === 'error') return <Problem message={observationsMessage} onRetry={reloadObservations} className="mt-5" />;
    return <Nothing title={say(`No field reports from ${activeRegion?.label} yet.`, `${activeRegion?.label}: এখনো মাঠের কোনো রিপোর্ট নেই।`)} className="mt-5" />;
  }
  return (
    <fieldset className="mt-5 max-h-[340px] overflow-y-auto">
      <legend className="sr-only">{say('Field report', 'মাঠের রিপোর্ট')}</legend>
      {observations.map((report) => {
        const on = draft.picked === report.id;
        const kind = kindText(report.category);
        return (
          <label key={report.id} className={`flex cursor-pointer items-center gap-3.5 border-b py-2.5 pr-3 transition-colors duration-200 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent-text ${on ? 'border-sand bg-sand-soft' : 'border-hair hover:bg-white/[0.04]'}`}>
            <input type="radio" name="field-report" checked={on} onChange={() => changeDesk({ newCase: fromReport(draft, report) })} className="sr-only" />
            {report.photo_path ? (
              <img src={api.fileUrl.observationPhoto(report.id)} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-[10px] bg-shoal object-cover" />
            ) : (
              <span aria-hidden="true" className="grid h-14 w-14 shrink-0 place-items-center rounded-[10px] bg-shoal text-center text-2xs leading-tight text-haze">
                {say('no photo', 'ছবি নেই')}
              </span>
            )}
            <span className="min-w-0">
              <span className="block text-sm font-bold leading-snug text-foam">{kind ? say(...kind.name) : report.category.replaceAll('_', ' ')}</span>
              {report.note && <span className="mt-0.5 line-clamp-2 block break-words text-[13px] leading-snug text-mist">{report.note}</span>}
              <span className="tabular mt-0.5 block text-xs text-haze">
                {longDate(report.observed_at || report.created_at)}, {reportState(report.status)}
                {!spotOfReport(report) && `, ${say('no exact spot', 'নির্দিষ্ট জায়গা নেই')}`}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
