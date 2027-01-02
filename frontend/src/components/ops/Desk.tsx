import { api, type SessionUser } from '../../api/client';
import { useRemote } from '../../state/useRemote';
import { AccountBook } from '../account/AccountBook';
import { CaseBook } from './cases/CaseBook';
import { DeskNumbers } from './DeskNumbers';
import { useDesk } from './deskStore.ts';
import { DeskTabs } from './DeskTabs';
import { DutyLine } from './DutyLine';
import { Duties } from './duties/Duties';
import { FieldChecks } from './FieldChecks';
import { LogBook } from './log/LogBook';

/** The desk of one official: who is on duty, the numbers of the day, then the part of the work that is open. */
export function Desk({ user }: { user: SessionUser }) {
  const { part } = useDesk();
  const overview = useRemote<any>('desk-overview', api.getOpsOverview, 'desk');
  const admin = user.role === 'agency_admin';
  // an admin who lost that role while the accounts were open is shown the cases
  const shown = part === 'accounts' && !admin ? 'cases' : part;
  return (
    <>
      <DutyLine user={user} numbers={<DeskNumbers overview={overview} />} />
      <DeskTabs admin={admin} part={shown} />
      <div role="tabpanel" id="desk-panel" aria-labelledby={`desk-tab-${shown}`}>
        {shown === 'cases' && <CaseBook onChanged={overview.reload} />}
        {shown === 'visits' && <FieldChecks />}
        {shown === 'log' && <LogBook />}
        {shown === 'duties' && <Duties overview={overview} />}
        {shown === 'accounts' && <AccountBook me={user} />}
      </div>
    </>
  );
}
