import { useState } from 'react';
import { Lock } from 'lucide-react';
import { api, ApiError } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useCan } from '../../../utils/session';
import { needsRole } from '../../account/roles.ts';
import { useSending } from '../../account/useSending';
import { Field } from '../../ui/Field';
import { AgencySelect } from '../AgencySelect';
import { changeDesk, draftOf, useDesk, writeDraft, type CaseDraft } from '../deskStore.ts';
import { fileNumber, isClosed, roleForStep, stepAction, type CaseStep, type OpsCase } from './caseSteps.ts';

const whatNow = (step: CaseStep, officer: string | null): string =>
  ({
    open: say('Somebody has to go and look. Name the officer.', 'কাউকে গিয়ে দেখতে হবে। কর্মকর্তার নাম লিখুন।'),
    assigned: say(`${officer || 'The officer'} goes there. Then write down what was found.`, `${officer || 'কর্মকর্তা'} সেখানে যাবেন। তারপর কী পাওয়া গেছে লিখুন।`),
    field_verified: say('Somebody has been there. Decide how it goes on.', 'মাঠে দেখা হয়েছে। এখন কী হবে ঠিক করুন।'),
    resolved: say('The case is closed. Open it again if something has changed.', 'কেসটি বন্ধ। কিছু বদলালে আবার খুলুন।'),
    false_alarm: say('The case is closed as a false alarm. Open it again if something has changed.', 'ভুল সতর্কতা বলে কেসটি বন্ধ। কিছু বদলালে আবার খুলুন।'),
  })[step];

/** What can be done with the case now: exactly the steps the server offers, with exactly what it asks for. */
export function NextStep({ item, onChanged }: { item: OpsCase; onChanged: () => void }) {
  useDesk(); // what is typed lives on the desk, so that it survives a look at the map or a login that ran out
  const draft = draftOf(item.id);
  const reviewer = useCan('upazila_reviewer');
  const { busy, error, send } = useSending();
  const [result, setResult] = useState<'saved' | 'conflict' | null>(null);

  const closed = isClosed(item.status);
  const officer = draft.officer ?? item.assigned_officer ?? '';
  const agency = draft.agency ?? item.assigned_agency;
  const note = draft.note.trim();
  const handedOver = !closed && reviewer && ((officer.trim() !== '' && officer.trim() !== (item.assigned_officer ?? '')) || agency !== item.assigned_agency);
  const write = (change: Partial<CaseDraft>) => {
    setResult(null);
    writeDraft(item.id, { ...draft, ...change });
  };

  const save = (to?: CaseStep) =>
    void send(async () => {
      setResult(null);
      // the server only refuses two changes at the same moment; this also finds one made since the file was opened
      const latest = (await api.getOpsCase(item.id)) as OpsCase;
      if (latest.updated_at !== item.updated_at) {
        setResult('conflict');
        onChanged();
        return;
      }
      try {
        await api.updateOpsCase(item.id, {
          ...(to ? { status: to } : {}),
          ...(note ? { note } : {}),
          // only what was changed here: the officer a colleague has just named must not be overwritten
          ...(handedOver && officer.trim() ? { assigned_officer: officer.trim() } : {}),
          ...(handedOver ? { assigned_agency: agency } : {}),
        });
      } catch (problem) {
        if (!(problem instanceof ApiError && problem.status === 409)) throw problem;
        setResult('conflict');
        onChanged();
        return;
      }
      writeDraft(item.id, null);
      setResult('saved');
      if (to) changeDesk({ step: null }); // a list of only one step would lose the case that has just left it
      onChanged();
    });

  const mine = item.next_steps.filter((to) => reviewer || roleForStep(to) === 'field_inspector');
  const others = item.next_steps.filter((to) => !mine.includes(to));
  const ready = (to: CaseStep) => (to === 'assigned' ? officer.trim() !== '' : note !== '');
  const missing = mine.some((to) => !ready(to));

  return (
    <div>
      <h4 className="border-b border-sand-deep/60 pb-2 text-sm font-bold text-sand">{closed ? say('Closed', 'বন্ধ') : say('What comes next', 'এরপর কী')}</h4>
      <p className="mt-3 text-[15px] leading-relaxed text-foam">{whatNow(item.status, item.assigned_officer)}</p>

      {!closed && reviewer && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 md:grid-cols-1">
          <Field label={say('Officer in charge', 'দায়িত্বপ্রাপ্ত কর্মকর্তা')}>
            {(ids) => <input {...ids} readOnly={busy} value={officer} maxLength={120} autoComplete="off" onChange={(e) => write({ officer: e.target.value })} className="control" />}
          </Field>
          <Field label={say('Responsible agency', 'দায়িত্বপ্রাপ্ত সংস্থা')}>{(ids) => <AgencySelect {...ids} disabled={busy} value={agency} now={item.assigned_agency} onChange={(next) => write({ agency: next })} />}</Field>
        </div>
      )}
      <Field label={say('What was seen or decided', 'কী দেখা গেছে বা কী সিদ্ধান্ত হয়েছে')} className="mt-4">
        {(ids) => <textarea {...ids} readOnly={busy} value={draft.note} maxLength={2000} rows={4} onChange={(e) => write({ note: e.target.value })} className="control resize-y leading-relaxed" />}
      </Field>

      <div className="mt-4 flex flex-wrap gap-2.5">
        {mine.map((to, i) => (
          <button key={to} type="button" disabled={busy || !ready(to)} onClick={() => save(to)} className={`btn ${i === 0 ? 'btn-primary' : 'btn-quiet'}`}>
            {stepAction(to, item.status)}
          </button>
        ))}
        {(note || handedOver) && (
          <button type="button" disabled={busy} onClick={() => save()} className="btn btn-quiet">
            {say('Save without changing the step', 'ধাপ না বদলে রাখুন')}
          </button>
        )}
      </div>
      {missing && !busy && (
        <p className="mt-2.5 text-xs text-haze">
          {item.status === 'open' ? say('Enter the officer’s name to assign the case.', 'দায়িত্ব দিতে কর্মকর্তার নাম লিখুন।') : say('Write a note before moving to the next step.', 'পরের ধাপে যাওয়ার আগে একটি মন্তব্য লিখুন।')}
        </p>
      )}
      {others.length > 0 && (
        <p className="mt-4 flex gap-2.5 border-t border-hair pt-3.5 text-[13px] leading-relaxed text-mist">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-sand" aria-hidden="true" />
          <span>
            {needsRole('upazila_reviewer')}: {others.map((to) => stepAction(to, item.status)).join(', ')}. {say('You can leave a note for them here.', 'আপনি এখানে তাঁদের জন্য মন্তব্য লিখে রাখতে পারেন।')}
          </span>
        </p>
      )}

      <div aria-live="polite">
        {busy && <p className="mt-4 text-sm text-mist">{say('Saving…', 'রাখা হচ্ছে…')}</p>}
        {result === 'saved' && <p className="mt-4 text-sm font-semibold text-foam">{say(`Saved in case ${fileNumber(item.id)}.`, 'কেসে লেখা হয়েছে।')}</p>}
        {result === 'conflict' && (
          <p className="mt-4 border-l-2 border-place py-0.5 pl-3.5 text-sm leading-relaxed text-foam">
            {say(
              'A colleague changed this case in the meantime. The file now shows the newest state. Read it, then save again: your text is still here.',
              'এর মধ্যে একজন সহকর্মী কেসটি বদলেছেন। এখন নতুন অবস্থা দেখানো হচ্ছে। পড়ে নিয়ে আবার রাখুন: আপনার লেখা এখানেই আছে।',
            )}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-4 border-l-2 border-loss py-0.5 pl-3.5 text-sm leading-relaxed text-foam">
          {error}
        </p>
      )}
    </div>
  );
}
