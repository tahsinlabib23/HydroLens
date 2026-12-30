import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { longDate } from '../../../utils/format';
import { Problem, Waiting } from '../../ui/Notes';
import { StepRiver } from '../river/StepRiver';
import { CaseHistory } from './CaseHistory';
import { CasePlace } from './CasePlace';
import { NextStep } from './NextStep';
import { STEPS, wayOf, type OpsCase } from './caseSteps.ts';

/** One open case file: its way so far, where it is on the ground, what can be done next, and its history. */
export function CaseFile({ item, place, onChanged }: { item: OpsCase; place: string; onChanged: () => void }) {
  const file = useRemote<OpsCase>(`case:${item.id}`, () => api.getOpsCase(item.id) as Promise<OpsCase>);
  // until the history is there the line of the register says where the case stands
  const known = file.data ?? item;
  const { reached, rounds } = wayOf(file.data?.events ?? []);
  const lines = Object.fromEntries(
    STEPS.map((step) => {
      const event = reached[step];
      return [
        step,
        event && (
          <>
            <span className="tabular block text-foam">{longDate(event.created_at)}</span>
            <span className="block break-words">{step === 'assigned' && event.officer ? event.officer : event.actor_name}</span>
          </>
        ),
      ];
    }),
  );
  const refresh = () => {
    file.reload();
    onChanged();
  };
  return (
    <div className="fade-in px-4 pb-9 pt-5 sm:px-7">
      <StepRiver label={say('The way of this case', 'এই কেসের পথ')} now={known.status} lines={lines} words={74} row={82} ground="fill-deep" />
      {rounds > 1 && <p className="mt-3 text-[13px] text-mist">{say(`This case was opened again. This is round ${rounds}.`, `কেসটি আবার খোলা হয়েছে। এটি ${rounds} নম্বর দফা।`)}</p>}
      <div className="mt-8 grid gap-x-12 gap-y-10 md:grid-cols-2 lg:grid-cols-[280px_minmax(0,1fr)_minmax(0,240px)] lg:gap-x-9 xl:grid-cols-[320px_minmax(0,1fr)_minmax(0,290px)] xl:gap-x-12">
        <CasePlace item={known} place={place} />
        <NextStep key={known.id} item={known} onChanged={refresh} />
        <div className="md:col-span-2 lg:col-span-1">
          <h4 className="border-b border-sand-deep/60 pb-2 text-sm font-bold text-sand">{say('History', 'ইতিহাস')}</h4>
          {file.data ? (
            <CaseHistory events={file.data.events ?? []} />
          ) : file.state === 'error' || file.state === 'missing' ? (
            <Problem message={file.message} onRetry={file.reload} className="mt-4" />
          ) : (
            <Waiting className="mt-4">{say('Fetching the history…', 'ইতিহাস আনা হচ্ছে…')}</Waiting>
          )}
        </div>
      </div>
    </div>
  );
}
