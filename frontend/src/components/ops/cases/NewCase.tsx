import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { errorText } from '../../../utils/errors';
import { dateRange } from '../../../utils/format';
import { useSending } from '../../account/useSending';
import { spotsOf } from '../../map/workspace/spotRows.ts';
import { Choice } from '../../ui/Choice';
import { Field } from '../../ui/Field';
import { Problem } from '../../ui/Notes';
import { AgencySelect } from '../AgencySelect';
import { ALL_CASES, changeDesk, type NewCaseDraft } from '../deskStore.ts';
import { kindChoices } from './caseKinds.ts';
import type { OpsCase } from './caseSteps.ts';
import { GroundPicture } from './GroundPicture';
import { startFrom } from './newCaseDraft.ts';
import { PickMark } from './PickMark';
import { PickReport } from './PickReport';
import { kmBetween, readSpot } from './spotText.ts';

const CLOSE = 1_800;
const WIDE = 9_000;
/** Farther from the middle of the place than this, a typed spot is probably a slip. */
const FAR_KM = 40;

/** An empty line of the register: what the case is about, where, and who is responsible. */
export function NewCase({ draft, onOpened }: { draft: NewCaseDraft; onOpened: (made: OpsCase) => void }) {
  const { activeRegion, activeRegionId, analyses, analysisGeoJson, selectedAnalysisId, shapesState, reloadChecks, reloadObservations } = useWorkspace();
  const { busy, error, send } = useSending();
  const [checked, setChecked] = useState(false); // errors show after the first try, not while typing
  const change = (next: Partial<NewCaseDraft>) => changeDesk(({ newCase }) => ({ newCase: newCase && { ...newCase, ...next } }));

  // another place was chosen above: marks and reports of the place before do not belong here
  useEffect(() => {
    if (activeRegionId && draft.regionId !== activeRegionId) changeDesk({ newCase: startFrom(draft, draft.from, activeRegionId) });
  }, [activeRegionId, draft]);

  const marks = useMemo(() => spotsOf(analysisGeoJson, 'all'), [analysisGeoJson]);
  const spot = readSpot(draft.spot);
  const place = activeRegion ? { lat: activeRegion.center[0], lon: activeRegion.center[1] } : null;
  const exact = spot !== null && typeof spot === 'object';
  const titleError = checked && draft.title.trim().length < 3 ? errorText('short_title') : undefined;
  const spotError = !checked || spot === null || exact ? undefined : spot === 'outside' ? errorText('spot_outside') : say('Write the spot as two numbers, for example 22.3352, 91.8475.', 'জায়গাটি দুটি সংখ্যায় লিখুন, যেমন 22.3352, 91.8475।');
  const far = exact && place ? Math.round(kmBetween(spot, place)) : 0;
  // a marked spot belongs to the check it was chosen from, also when another check has been opened since
  const checkId = draft.from === 'mark' && draft.picked ? draft.checkId : selectedAnalysisId;
  const ofCheck = analyses.find((a) => a.id === checkId);
  const check = dateRange(ofCheck?.before?.datetime, ofCheck?.after?.datetime);
  const shown = exact ? spot : place;

  // the report is the evidence then, so the satellite check stays out
  const reportId = draft.from === 'report' ? draft.picked : null;

  const submit = () =>
    void send(async () => {
      setChecked(true);
      if (draft.title.trim().length < 3 || (spot !== null && !exact)) return;
      const made = (await api.createOpsCase({
        region_id: draft.regionId,
        analysis_id: draft.withCheck && !reportId ? checkId : null,
        observation_id: reportId,
        title: draft.title.trim(),
        category: draft.category,
        area_ha: draft.areaHa,
        assigned_agency: draft.agency,
        notes: draft.notes.trim() || null,
        latitude: exact ? spot.lat : null,
        longitude: exact ? spot.lon : null,
      })) as OpsCase;
      changeDesk({ ...ALL_CASES, newCase: null, openCase: made.id });
      if (reportId) reloadObservations(); // it has a case now, and must not be offered for a second one
      onOpened(made);
    });

  return (
    <section aria-labelledby="new-case" className="fade-in desk-rule bg-deep px-4 pb-8 pt-7 sm:px-7">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 id="new-case" className="text-xl font-extrabold tracking-[-0.01em] text-foam">
            {say('New case', 'নতুন কেস')}
          </h3>
          <p className="mt-1 text-sm text-mist">{say(`For ${activeRegion?.label}. Choose another place at the top of the page.`, `${activeRegion?.label}-এর জন্য। অন্য এলাকা পাতার উপরে বাছুন।`)}</p>
        </div>
        <button type="button" onClick={() => changeDesk({ newCase: null })} aria-label={say('Close without opening a case', 'কেস না খুলে বন্ধ করুন')} className="btn-icon -mr-2 -mt-2">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <form
        noValidate
        className="mt-6 grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_340px]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="min-w-0">
          <p className="field-label">{say('What does it start from?', 'কী থেকে শুরু?')}</p>
          <Choice
            label={say('What the case starts from', 'কেসটি কী থেকে শুরু')}
            value={draft.from}
            onChange={(from) => changeDesk({ newCase: startFrom(draft, from) })}
            options={[
              { value: 'mark', label: say('Marked spot', 'চিহ্নিত জায়গা') },
              { value: 'report', label: say('Field report', 'রিপোর্ট') },
              { value: 'other', label: say('Other', 'অন্য') },
            ]}
          />
          {draft.from === 'mark' &&
            (selectedAnalysisId && !analysisGeoJson && (shapesState === 'error' || shapesState === 'missing') ? (
              <Problem message={say('The marked spots could not be fetched.', 'চিহ্নিত জায়গাগুলো আনা যায়নি।')} onRetry={reloadChecks} className="mt-5" />
            ) : (
              <PickMark draft={draft} marks={marks} waiting={!analysisGeoJson && !!selectedAnalysisId} />
            ))}
          {draft.from === 'report' && <PickReport draft={draft} />}

          <div className="mt-7 grid gap-x-5 gap-y-5 sm:grid-cols-2">
            <Field label={say('Case title', 'কেসের শিরোনাম')} error={titleError} className="sm:col-span-2">
              {(ids) => (
                <input {...ids} value={draft.title} maxLength={240} placeholder={say('For example: canal filled beside the market', 'যেমন: বাজারের পাশে খাল ভরাট')} onChange={(e) => change({ title: e.target.value, ownTitle: e.target.value.trim() !== '' })} className="control" />
              )}
            </Field>
            <Field label={say('What was seen', 'কী দেখা গেছে')}>
              {(ids) => (
                <select {...ids} value={draft.category} onChange={(e) => change({ category: e.target.value })} className="control">
                  {kindChoices().map((kind) => (
                    <option key={kind.id} value={kind.id}>
                      {kind.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={say('Responsible agency', 'দায়িত্বপ্রাপ্ত সংস্থা')}>{(ids) => <AgencySelect {...ids} value={draft.agency} onChange={(agency) => change({ agency })} />}</Field>
            <Field
              label={say('Exact spot', 'নির্দিষ্ট জায়গা')}
              optional={say('optional', 'না দিলেও চলবে')}
              error={spotError}
              hint={
                far > FAR_KM
                  ? say(`This spot is ${far} km from ${activeRegion?.label}. Check the numbers.`, `জায়গাটি ${activeRegion?.label} থেকে ${far} কিমি দূরে। সংখ্যাগুলো দেখে নিন।`)
                  : say('Latitude, then longitude', 'আগে অক্ষাংশ, পরে দ্রাঘিমাংশ')
              }
            >
              {(ids) => <input {...ids} value={draft.spot} inputMode="text" autoComplete="off" placeholder="24.86000, 89.60000" onChange={(e) => change({ spot: e.target.value })} className="control tabular" />}
            </Field>
            <Field label={say('Note', 'মন্তব্য')} optional={say('optional', 'না দিলেও চলবে')}>
              {(ids) => (
                <textarea {...ids} rows={2} value={draft.notes} maxLength={2000} placeholder={say('How urgent, or a landmark nearby', 'কতটা জরুরি, বা কাছের চেনা জায়গা')} onChange={(e) => change({ notes: e.target.value })} className="control resize-y leading-relaxed" />
              )}
            </Field>
          </div>

          {checkId && !reportId && (
            <label className="mt-5 flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-foam">
              <input type="checkbox" checked={draft.withCheck} onChange={(e) => change({ withCheck: e.target.checked })} className="h-5 w-5 shrink-0 accent-accent" />
              <span>
                {say('Put the open satellite check into the file', 'খোলা স্যাটেলাইট পর্যবেক্ষণটি ফাইলে রাখুন')}
                {check && <span className="block text-xs text-mist">{check}</span>}
              </span>
            </label>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className="btn btn-primary">
              {busy ? say('Opening the case…', 'কেস খোলা হচ্ছে…') : say('Open the case', 'কেস খুলুন')}
            </button>
            <button type="button" onClick={() => changeDesk({ newCase: null })} className="btn btn-quiet">
              {say('Cancel', 'বাতিল')}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-4 border-l-2 border-loss py-0.5 pl-3.5 text-sm leading-relaxed text-foam">
              {error}
            </p>
          )}
        </div>

        {shown && (
          <div className="order-first lg:order-none">
            <GroundPicture lat={shown.lat} lon={shown.lon} metres={exact ? CLOSE : WIDE} exact={exact} shapes={draft.withCheck && !reportId && checkId === selectedAnalysisId ? analysisGeoJson : null} />
            <p className="mt-2 text-[13px] leading-relaxed text-mist">
              {exact ? say('The ring shows the spot of the case.', 'গোল চিহ্নটি কেসের জায়গা।') : say('No exact spot yet: the picture shows the whole place.', 'নির্দিষ্ট জায়গা এখনো নেই: ছবিতে পুরো এলাকা।')}
            </p>
          </div>
        )}
      </form>
    </section>
  );
}
