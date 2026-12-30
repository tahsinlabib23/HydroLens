import { X } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { useWorkspace } from '../../../state/Workspace';
import { LegendMark } from './LegendMark';
import { LOSS_AND_GAIN } from './spotLook';

/** Once, for a first visitor: how to read the two colours. */
export function FirstVisitNote() {
  const { setGuideSeen, openDialog } = useWorkspace();
  return (
    <section aria-label={say('How to read the map', 'মানচিত্র কীভাবে পড়বেন')} className="glass sheet-in rounded-[18px] !bg-[rgba(6,20,23,0.88)] px-4 py-3.5 text-[13px] leading-relaxed text-mist shadow-dock">
      <p className="flex items-start gap-2.5">
        <span className="mt-0.5"><LegendMark {...LOSS_AND_GAIN.loss} /></span>
        <span>{say('Red: water became land.', 'লাল: পানি থেকে মাটি হয়েছে।')}</span>
      </p>
      <p className="mt-1 flex items-start gap-2.5">
        <span className="mt-0.5"><LegendMark {...LOSS_AND_GAIN.gain} /></span>
        <span>{say('Blue: land became water.', 'নীল: মাটি থেকে পানি হয়েছে।')}</span>
      </p>
      <p className="mt-2 text-foam">{say('Press a coloured area to read about it.', 'রঙিন জায়গায় চাপ দিলে তার কথা পড়তে পারবেন।')}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" onClick={() => setGuideSeen(true)} className="btn btn-sm btn-light max-[720px]:min-h-[40px]">
          {say('Got it', 'বুঝেছি')}
        </button>
        <button type="button" onClick={() => openDialog('guide')} className="btn-text text-xs font-semibold">
          {say('How to read the map', 'মানচিত্র কীভাবে পড়বেন')}
        </button>
      </div>
    </section>
  );
}

/** On the country map: how to go on, or what can be done for a searched place without saved checks. */
export function CountryNote() {
  const { viewedPlace, viewPlace, selectPlace, startDrawing } = useWorkspace();
  if (!viewedPlace)
    return (
      <p className="px-5 py-3 text-center text-sm text-mist">
        {say('Press an amber place to open it, or check any other river or canal.', 'খুলতে কমলা চিহ্নের একটি জায়গায় চাপ দিন, অথবা অন্য যেকোনো নদী বা খাল দেখুন।')}
      </p>
    );
  const near = viewedPlace.nearestPilot;
  return (
    <div className="relative py-3 pl-5 pr-12">
      <p className="text-sm leading-relaxed text-mist">
        <strong className="font-bold text-foam">{viewedPlace.name}</strong>
        {viewedPlace.subtitle ? ` · ${viewedPlace.subtitle}` : ''}. {say('No saved satellite check here yet.', 'এখানে এখনো কোনো সংরক্ষিত স্যাটেলাইট পর্যবেক্ষণ নেই।')}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <button type="button" onClick={() => startDrawing('scan-anywhere')} className="btn btn-sm btn-primary max-[720px]:min-h-[40px]">
          {say('Check a spot here', 'এখানে একটি জায়গা দেখুন')}
        </button>
        {near && (
          <button type="button" onClick={() => selectPlace(near.id)} className="btn-text text-left text-xs font-semibold">
            {say(`Open the nearest watched place: ${near.label} (${near.km} km)`, `কাছের নজরদারির জায়গা খুলুন: ${near.label} (${near.km} কিমি)`)}
          </button>
        )}
      </div>
      <button type="button" onClick={() => viewPlace(null)} aria-label={say('Close', 'বন্ধ করুন')} className="btn-icon absolute right-1.5 top-1.5 !h-10 !w-10">
        <X className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    </div>
  );
}
