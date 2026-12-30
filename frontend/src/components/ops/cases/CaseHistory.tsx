import { say } from '../../../i18n/localise';
import { bdDateTime, longDate } from '../../../utils/format';
import { roleName } from '../../account/roles.ts';
import { stepName, type CaseEvent } from './caseSteps.ts';

/** What happened to the case, oldest first, as the server wrote it down. Lines are never changed. */
export function CaseHistory({ events }: { events: CaseEvent[] }) {
  return (
    <ol>
      {events.map((event, i) => {
        const before = events[i - 1];
        const newOfficer = event.officer && (event.officer !== before?.officer || event.agency !== before?.agency);
        return (
          <li key={event.id} className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 border-b border-hair py-3 text-[13px] leading-relaxed">
            <span className="tabular text-mist">
              {longDate(event.created_at)}
              <span className="block text-haze">{bdDateTime(event.created_at).slice(11)}</span>
            </span>
            <span className="min-w-0">
              <span className="block font-bold text-foam">{event.from_status === event.to_status ? (newOfficer ? say('Handed over', 'দায়িত্ব বদল') : say('Note', 'মন্তব্য')) : stepName(event.to_status)}</span>
              {newOfficer && (
                <span className="block break-words text-foam">
                  {event.officer}, {event.agency}
                </span>
              )}
              {event.note && <span className="block whitespace-pre-line break-words text-foam">{event.note}</span>}
              <span className="block break-words text-haze">
                {event.actor_name}, {roleName(event.actor_role)}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
