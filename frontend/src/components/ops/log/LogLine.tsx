import { say } from '../../../i18n/localise';
import { bdDateTime } from '../../../utils/format';
import { roleName } from '../../account/roles.ts';
import { fileNumber } from '../cases/caseSteps.ts';
import { ALL_CASES, changeDesk } from '../deskStore.ts';
import { whatHappened, type LogEntry } from './logText.ts';

const openCase = (id: string) => changeDesk({ part: 'cases', openCase: id, ...ALL_CASES, everywhere: true });

/** One line of the log. On a phone the case and the person stand under the sentence. */
export function LogLine({ entry, places, titles }: { entry: LogEntry; places: Map<string, string>; titles: Map<string, string> }) {
  const { target_type: type, target_id: id } = entry;
  const detail = entry.detail_json ?? {};
  const title = titles.get(id) ?? detail.title;
  const region = type === 'region' ? id : detail.region_id;
  // only what a person wrote: the notes of the server's own checks still speak of five places
  const note = type === 'encroachment_case' && typeof detail.note === 'string' ? detail.note : null;

  const about =
    type === 'encroachment_case' ? (
      <button type="button" onClick={() => openCase(id)} className="group max-w-full py-0.5 text-left leading-snug">
        <span className="block break-words text-foam underline decoration-sand-deep/70 underline-offset-4 group-hover:decoration-sand">{title || say('Open the case', 'কেসটি খুলুন')}</span>
        <code className="tabular mt-0.5 block font-sans text-xs font-semibold tracking-wide text-sand">{fileNumber(id)}</code>
      </button>
    ) : type === 'observation' ? (
      <span className="text-mist">
        {say('Field report', 'মাঠের রিপোর্ট')} <code className="tabular font-sans text-xs font-semibold tracking-wide text-sand">{fileNumber(id)}</code>
      </span>
    ) : region ? (
      <span className="break-words text-mist">{places.get(region) ?? region}</span>
    ) : null;
  const who = (
    <>
      <span className="break-words text-foam">{entry.actor_name}</span>
      <span className="text-haze md:block md:text-xs">
        <span className="md:hidden">, </span>
        {roleName(entry.actor_role)}
      </span>
    </>
  );

  return (
    <tr className="border-t border-hair align-top">
      <td className="tabular py-3 pl-0 pr-3 leading-snug text-mist">{bdDateTime(entry.created_at).slice(11)}</td>
      <td className="py-3 pl-0 leading-snug md:pr-5">
        <span className="block break-words font-semibold text-foam">{whatHappened(entry)}</span>
        {note && <span className="mt-1 block whitespace-pre-line break-words text-[13px] leading-relaxed text-mist">{note}</span>}
        {about && <span className="mt-1.5 block md:hidden">{about}</span>}
        <span className="mt-1 block text-[13px] md:hidden">{who}</span>
      </td>
      <td className="hidden py-3 pl-0 pr-5 leading-snug md:table-cell">{about}</td>
      <td className="hidden py-3 pl-0 leading-snug md:table-cell">{who}</td>
    </tr>
  );
}
