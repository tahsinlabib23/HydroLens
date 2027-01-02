import { useEffect, useMemo, useRef } from 'react';
import { FilePlus2, RotateCw } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { bdDateTime } from '../../../utils/format';
import { Choice } from '../../ui/Choice';
import { Nothing, Problem, Waiting } from '../../ui/Notes';
import { SaveFile } from '../../review/SaveFile';
import { agencyName } from '../agencies.ts';
import { changeDesk, useDesk } from '../deskStore.ts';
import { QueueRiver } from '../river/QueueRiver';
import { CaseRow } from './CaseRow';
import { daysBetween, daysInWords, isClosed, stepName, type OpsCase } from './caseSteps.ts';
import { NewCase } from './NewCase';
import { freshDraft } from './newCaseDraft.ts';

/** The server hands out at most this many cases, those changed last. */
const MOST = 500;
/** Days after which a case that is still open counts as late. */
const LATE_DAYS = 14;

/** All cases: where they stand on their way, then one line for each in the register. */
export function CaseBook({ onChanged }: { onChanged: () => void }) {
  const { activeRegion, activeRegionId, lang } = useWorkspace();
  const { everywhere, step, agency, district, openCase, newCase } = useDesk();
  const wanted = everywhere ? 'all' : activeRegionId;
  const readAt = useRef('');
  const book = useRemote<OpsCase[]>(wanted && `cases:${wanted}`, async () => {
    const cases = (await api.getOpsCases(everywhere ? undefined : activeRegionId!, MOST)) as OpsCase[];
    readAt.current = new Date().toISOString();
    return cases;
  });

  const refresh = () => {
    book.reload();
    onChanged();
  };

  // another place chosen in the head of the page: show that place's cases
  const place = useRef(activeRegionId);
  useEffect(() => {
    if (place.current && activeRegionId && place.current !== activeRegionId) changeDesk({ everywhere: false });
    place.current = activeRegionId;
  }, [activeRegionId]);

  const all = book.data;
  const agencies = useMemo(() => [...new Set((all || []).map((c) => c.assigned_agency))].sort(), [all]);
  const districts = useMemo(() => [...new Map((all || []).filter((c) => c.district).map((c) => [c.district!, say(c.district!, c.district_bn || c.district!)]))].sort((a, b) => a[1].localeCompare(b[1])), [all, lang]);
  const cases = useMemo(() => all && all.filter((c) => (!agency || c.assigned_agency === agency) && (!district || c.district === district)), [all, agency, district]);
  const sheet = new URLSearchParams({ lang, ...(everywhere ? {} : { region_id: activeRegionId ?? '' }), ...(agency && { agency }), ...(district && { district }), ...(step && { status: step }) });
  const shown = useMemo(() => (cases || []).filter((c) => !step || c.status === step), [cases, step]);
  const active = useMemo(() => (cases || []).filter((c) => !isClosed(c.status)), [cases]);
  const late = active.filter((c) => (c.days_open ?? daysBetween(c.created_at, Date.now())) >= LATE_DAYS).length;
  const oldest = active.reduce<OpsCase | null>((a, b) => (a && a.created_at <= b.created_at ? a : b), null);
  // the server gave as many as it can: cases left alone for longest may be missing
  const cut = (all?.length ?? 0) >= MOST;
  const column = 'mx-auto max-w-[1240px] px-5 sm:px-8';
  const name = activeRegion?.label ?? '';

  return (
    <section aria-labelledby="cases-title" className="pt-9">
      <div className={`${column} flex flex-wrap items-end justify-between gap-x-10 gap-y-5`}>
        <div className="min-w-0">
          <h2 id="cases-title" className="text-[26px] font-extrabold leading-[1.15] tracking-[-0.02em] text-foam sm:text-[32px]">
            {!cases
              ? say('Cases', 'কেস')
              : active.length && cut
                ? say(`At least ${active.length} cases need somebody`, `অন্তত ${active.length}টি কেসে কাজ বাকি`)
                : active.length
                ? say(`${active.length} ${active.length === 1 ? 'case needs' : 'cases need'} somebody`, `${active.length}টি কেসে কাজ বাকি`)
                : cut
                  ? say(`No case is waiting among the ${MOST} changed last`, `সর্বশেষ বদলানো ${MOST}টি কেসের কোনোটিতে কাজ বাকি নেই`)
                  : say('No case is waiting', 'কোনো কেসে কাজ বাকি নেই')}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-mist">
            {cut ? (
              late > 0 && <span className="text-place-text">{say(`At least ${late} have been open for ${LATE_DAYS} days or more.`, `অন্তত ${late}টি ${LATE_DAYS} দিন বা তার বেশি সময় খোলা।`)}</span>
            ) : oldest ? (
              <>
                {say('The oldest:', 'সবচেয়ে পুরোনো:')}{' '}
                <button type="button" onClick={() => changeDesk({ openCase: oldest.id, step: null })} className="-my-2.5 py-2.5 text-left font-semibold text-foam underline decoration-sand-deep underline-offset-4 hover:decoration-sand">
                  {oldest.title}
                </button>
                , {daysInWords(daysBetween(oldest.created_at, Date.now()))}
                {late > 0 && <span className="block text-place-text">{say(`${late} ${late === 1 ? 'has' : 'have'} been open for ${LATE_DAYS} days or more.`, `${late}টি ${LATE_DAYS} দিন বা তার বেশি সময় খোলা।`)}</span>}
              </>
            ) : cases ? (
              say('Cases start from a marked spot or a field report.', 'চিহ্নিত জায়গা বা মাঠের রিপোর্ট থেকে কেস শুরু হয়।')
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Choice
            label={say('Which places', 'কোন এলাকা')}
            value={everywhere ? 'all' : 'one'}
            onChange={(next) => changeDesk({ everywhere: next === 'all' })}
            options={[
              { value: 'all', label: say('All places', 'সব এলাকা') },
              { value: 'one', label: name || say('This place', 'এই এলাকা') },
            ]}
          />
          <button
            type="button"
            disabled={!activeRegion || !!newCase}
            onClick={() => activeRegion && changeDesk({ newCase: freshDraft(activeRegion) })}
            className="btn btn-primary"
          >
            <FilePlus2 className="h-[18px] w-[18px]" aria-hidden="true" />
            {say('Open a new case', 'নতুন কেস খুলুন')}
          </button>
        </div>
      </div>

      {newCase && (
        <div className={`${column} mt-8`}>
          <NewCase draft={newCase} onOpened={refresh} />
        </div>
      )}

      {cases ? (
        <>
          <div className="mt-16 sm:mt-4">
            <QueueRiver cases={cases} step={step} onStep={(next) => changeDesk({ step: next })} />
          </div>
          <div className={`${column} mt-9`}>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pb-3">
              <h3 className="text-base font-bold text-foam">
                {step ? `${stepName(step)} · ${shown.length}` : say(`Register · ${shown.length}`, `কেসের তালিকা · ${shown.length}`)}
                {step && (
                  <button type="button" onClick={() => changeDesk({ step: null })} className="ml-4 text-sm font-semibold text-accent-text underline decoration-accent/50 underline-offset-4 hover:text-foam">
                    {say('Show all steps', 'সব ধাপ দেখান')}
                  </button>
                )}
              </h3>
              <p className="flex items-center gap-1 text-xs text-haze">
                {say(`Read at ${bdDateTime(readAt.current).slice(11)}`, `${bdDateTime(readAt.current).slice(11)} টায় পড়া`)}
                <button type="button" onClick={book.reload} disabled={book.state === 'loading'} className="btn-icon !h-10 !w-10" aria-label={say('Read the cases again', 'কেসগুলো আবার আনুন')}>
                  <RotateCw className={`h-4 w-4 ${book.state === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
              </p>
            </div>
            {(all!.length > 0 || agency || district) && (
              <div className="flex flex-wrap items-end gap-3 pb-5">
                <Filter label={say('Agency', 'সংস্থা')} all={say('All agencies', 'সব সংস্থা')} value={agency} options={agencies.map((id) => [id, agencyName(id)])} onChange={(next) => changeDesk({ agency: next })} />
                <Filter label={say('District', 'জেলা')} all={say('All districts', 'সব জেলা')} value={district} options={districts} onChange={(next) => changeDesk({ district: next })} />
                <SaveFile key={sheet.toString()} url={`/api/v1/ops/cases.xlsx?${sheet}`} fileName={`hydrolens-cases-${lang}.xlsx`} name={say('Excel list', 'এক্সেল তালিকা')} />
              </div>
            )}
            {shown.length ? (
              <ol className="desk-rule">
                {shown.map((c) => (
                  <CaseRow key={c.id} item={c} open={openCase === c.id} onChanged={refresh} />
                ))}
              </ol>
            ) : (
              <div className="desk-rule pt-8">
                <Nothing title={agency || district ? say('No case matches this choice.', 'এই বাছাইয়ে কোনো কেস নেই।') : step ? say('No case stands at this step.', 'এই ধাপে কোনো কেস নেই।') : everywhere ? say('No cases yet.', 'এখনো কোনো কেস নেই।') : say(`No cases for ${name} yet.`, `${name}: এখনো কোনো কেস নেই।`)}>
                  {step || agency || district ? null : say('Open the first one with the button above.', 'উপরের বোতাম দিয়ে প্রথমটি খুলুন।')}
                </Nothing>
              </div>
            )}
            {all!.length >= MOST && (
              <p className="mt-4 text-xs text-haze">{say(`The ${MOST} cases changed last are shown. Choose one place to see its older ones.`, `সবশেষে বদলানো ${MOST}টি কেস দেখানো হচ্ছে। পুরোনোগুলো দেখতে একটি এলাকা বাছুন।`)}</p>
            )}
          </div>
        </>
      ) : (
        <div className={`${column} mt-10`}>{book.state === 'error' || book.state === 'missing' ? <Problem message={book.message} onRetry={book.reload} /> : <Waiting>{say('Fetching the cases…', 'কেস আনা হচ্ছে…')}</Waiting>}</div>
      )}
    </section>
  );
}

function Filter({ label, all, value, options, onChange }: { label: string; all: string; value: string; options: Array<[id: string, name: string]>; onChange: (next: string) => void }) {
  // a choice made in another list stays in this one, so that it can be taken back
  const choices = value && !options.some(([id]) => id === value) ? [...options, [value, value] as [string, string]] : options;
  return (
    <label className="block w-full text-xs font-semibold text-mist sm:w-[230px]">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="control mt-1.5">
        <option value="">{all}</option>
        {choices.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
