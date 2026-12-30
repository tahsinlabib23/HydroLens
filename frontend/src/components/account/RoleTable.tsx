import { Check, Minus } from 'lucide-react';
import type { Role } from '../../api/client';
import { say } from '../../i18n/localise';
import { duties, roleName, ROLES } from './roles.ts';

/** Who may do what. `mine` marks the column of the person who is logged in. */
export function RoleTable({ mine }: { mine?: Role }) {
  const head = 'px-2 pb-2.5 align-bottom text-center text-xs font-semibold leading-tight';
  return (
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">{say('What each role may do', 'কোন ভূমিকায় কী করা যায়')}</caption>
      <thead>
        <tr>
          <th scope="col" className="pb-2.5 pr-3 text-left align-bottom text-xs font-semibold text-sand">
            {say('Duty', 'কাজ')}
          </th>
          {ROLES.map((role) => (
            <th key={role} scope="col" className={`${head} w-[19%] ${role === mine ? 'text-foam' : 'text-sand'}`}>
              {roleName(role)}
              {role === mine && <span className="block font-normal text-mist">{say('you', 'আপনি')}</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {duties().map(({ from, what }) => (
          <tr key={what} className="border-t border-hair">
            <th scope="row" className="py-2.5 pr-3 text-left font-normal leading-snug text-foam">
              {what}
            </th>
            {ROLES.map((role) => {
              const may = ROLES.indexOf(role) >= ROLES.indexOf(from);
              return (
                <td key={role} className={`px-2 text-center ${role === mine ? 'bg-sand-soft' : ''}`}>
                  {may ? <Check className="mx-auto h-4 w-4 text-foam" strokeWidth={2.6} aria-hidden="true" /> : <Minus className="mx-auto h-4 w-4 text-white/25" aria-hidden="true" />}
                  <span className="sr-only">{may ? say('yes', 'হ্যাঁ') : say('no', 'না')}</span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
