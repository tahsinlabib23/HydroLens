import { useState } from 'react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { formatHectares } from '../../../utils/format';
import { LegendMark } from '../../map/workspace/LegendMark';
import { kindName, LOSS_AND_GAIN } from '../../map/workspace/spotLook';
import { insideOf, type Spot } from '../../map/workspace/spotRows.ts';
import { SpotPicture } from '../../map/workspace/SpotPicture';
import { Nothing, Waiting } from '../../ui/Notes';
import { changeDesk, type NewCaseDraft } from '../deskStore.ts';
import { fromMark } from './newCaseDraft.ts';

const FIRST = 6;
const MORE = 12;

/** The marked spots of the open satellite check, largest first. Choosing one fills in place, area and kind. */
export function PickMark({ draft, marks, waiting }: { draft: NewCaseDraft; marks: Spot[]; waiting: boolean }) {
  const { goTo, selectedAnalysisId } = useWorkspace();
  const [most, setMost] = useState(FIRST);
  if (waiting) return <Waiting className="mt-5">{say('Fetching the marked spots…', 'চিহ্নিত জায়গা আনা হচ্ছে…')}</Waiting>;
  if (!marks.length)
    return (
      <Nothing title={say('No marked spots here.', 'এখানে কোনো চিহ্নিত জায়গা নেই।')} className="mt-5">
        {say('This place has no saved satellite check, or the check marked nothing.', 'এই এলাকার কোনো সংরক্ষিত পর্যবেক্ষণ নেই, অথবা তাতে কিছু চিহ্নিত হয়নি।')}{' '}
        <button type="button" onClick={() => goTo('review')} className="font-semibold text-accent-text underline underline-offset-2 hover:text-foam">
          {say('Start a check', 'পর্যবেক্ষণ চালান')}
        </button>
      </Nothing>
    );
  return (
    <fieldset className="mt-5">
      <legend className="sr-only">{say('Marked spot', 'চিহ্নিত জায়গা')}</legend>
      <div className="grid grid-cols-1 gap-x-5 sm:grid-cols-2">
        {marks.slice(0, most).map((mark) => {
          const on = draft.picked === String(mark.index) && draft.checkId === selectedAnalysisId;
          return (
            <label key={mark.index} className={`flex cursor-pointer items-center gap-3 border-b py-2 transition-colors duration-200 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-text ${on ? 'border-sand bg-sand-soft' : 'border-hair hover:bg-white/[0.04]'}`}>
              <input type="radio" name="marked-spot" checked={on} onChange={() => changeDesk({ newCase: fromMark(draft, mark, insideOf(mark), selectedAnalysisId) })} className="sr-only" />
              <SpotPicture spot={mark} size={56} />
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-xs text-mist">
                  <LegendMark {...LOSS_AND_GAIN[mark.kind]} />
                  {kindName(mark.kind)}
                </span>
                <span className="tabular mt-0.5 block text-[15px] font-bold text-foam">{formatHectares(mark.areaM2 === null ? null : mark.areaM2 / 10_000)}</span>
              </span>
            </label>
          );
        })}
      </div>
      {marks.length > most && (
        <button type="button" onClick={() => setMost(most + MORE)} className="btn-text mt-2 text-sm font-semibold">
          {say(`Show more (${marks.length - most} left)`, `আরও দেখান (বাকি ${marks.length - most}টি)`)}
        </button>
      )}
    </fieldset>
  );
}
