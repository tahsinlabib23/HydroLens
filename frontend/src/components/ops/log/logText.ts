import { say } from '../../../i18n/localise.ts';
import { roleName } from '../../account/roles.ts';
import { agencyName } from '../agencies.ts';
import { stepName } from '../cases/caseSteps.ts';
import { reportState } from '../reportState.ts';

/** One line of the server's log. Lines are only ever added. */
export interface LogEntry {
  id: string;
  actor_role: string;
  actor_name: string;
  actor_username: string | null;
  action: string;
  target_type: string;
  target_id: string;
  detail_json: Record<string, any> | null;
  created_at: string;
}

export type LogKind = 'cases' | 'data' | 'accounts';

/** Under which heading an entry is found. Whatever is new on the server counts as work on data. */
export function kindOf({ target_type }: Pick<LogEntry, 'target_type'>): LogKind {
  if (target_type === 'encroachment_case') return 'cases';
  return target_type === 'account' ? 'accounts' : 'data';
}

const count = (n: unknown, one: string, many: string) => `${n} ${Number(n) === 1 ? one : many}`;

/** What the person did, in one sentence without the person's name. */
export function whatHappened(entry: LogEntry): string {
  const d = entry.detail_json ?? {};
  const login = d.username ?? '';
  switch (entry.action) {
    case 'login':
      return say('Logged in', 'লগইন করেছেন');
    case 'change_password':
      return say('Changed their own password', 'নিজের পাসওয়ার্ড বদলেছেন');
    case 'add_account':
      return say(`Gave ${login} an account as ${roleName(d.role ?? '')}`, `${login}-কে অ্যাকাউন্ট দিয়েছেন: ${roleName(d.role ?? '')}`);
    case 'change_account':
      if (d.active === false) return say(`Blocked the account ${login}`, `${login} অ্যাকাউন্টটি বন্ধ করেছেন`);
      if (d.active === true) return say(`Unblocked the account ${login}`, `${login} অ্যাকাউন্টটি আবার চালু করেছেন`);
      if (d.role) return say(`Changed the role of ${login} to ${roleName(d.role)}`, `${login}-এর ভূমিকা বদলে দিয়েছেন: ${roleName(d.role)}`);
      return say(`Changed the account ${login}`, `${login} অ্যাকাউন্টটি বদলেছেন`);
    case 'reset_password':
      return say(`Gave ${login} a new temporary password`, `${login}-কে নতুন সাময়িক পাসওয়ার্ড দিয়েছেন`);
    case 'create_case':
      return say('Opened a case', 'একটি কেস খুলেছেন');
    case 'update_case': {
      const officer = [d.assigned_officer, d.assigned_agency && agencyName(d.assigned_agency)].filter(Boolean).join(', ');
      if (d.status === 'open') return say('Opened the case again', 'কেসটি আবার খুলেছেন');
      if (d.status) return `${stepName(d.status)}${officer ? `: ${officer}` : ''}`;
      if (officer) return say(`Handed the case over: ${officer}`, `দায়িত্ব বদলেছেন: ${officer}`);
      return say('Wrote a note', 'মন্তব্য লিখেছেন');
    }
    case 'review_report':
      return say(`Checked a field report: ${reportState(d.status ?? '')}`, `মাঠের রিপোর্ট দেখেছেন: ${reportState(d.status ?? '')}`);
    case 'save_watch_zones':
      return d.zones === undefined ? say('Saved the watch zones', 'নজরদারি এলাকা রেখেছেন') : say(`Saved ${count(d.zones, 'watch zone', 'watch zones')}`, `${d.zones}টি নজরদারি এলাকা রেখেছেন`);
    case 'run_ingestion_check':
      return d.pilots_checked === undefined
        ? say('Counted the satellite checks of all places', 'সব এলাকার স্যাটেলাইট পর্যবেক্ষণ গুনে দেখেছেন')
        : say(`Counted the satellite checks of ${count(d.pilots_checked, 'place', 'places')}`, `${d.pilots_checked}টি এলাকার স্যাটেলাইট পর্যবেক্ষণ গুনে দেখেছেন`);
    case 'retrain_cycle_check':
      return say('Checked whether there are enough reports to train the AI', 'এআই শেখানোর মতো যথেষ্ট রিপোর্ট আছে কি না দেখেছেন');
    case 'train_model':
      return say('Trained a trial AI model', 'একটি পরীক্ষামূলক এআই মডেল শিখিয়েছেন');
    case 'send_sms':
      return say('Sent an SMS alert', 'এসএমএস সতর্কবার্তা পাঠিয়েছেন');
    case 'phone_call':
      return say('Started a phone alert', 'ফোনে সতর্কবার্তা দিয়েছেন');
    case 'import_baseline':
      return say(`Added official map lines (${d.features ?? 0})`, `সরকারি মানচিত্রের রেখা যোগ করেছেন (${d.features ?? 0})`);
    case 'import_field_labels':
      return say(`Added ${count(d.count ?? 0, 'checked place', 'checked places')} from a file`, `ফাইল থেকে ${d.count ?? 0}টি যাচাই করা জায়গা যোগ করেছেন`);
    case 'import_measurements':
      return say(`Added ${count(d.count ?? 0, 'measurement', 'measurements')} from a file`, `ফাইল থেকে ${d.count ?? 0}টি মাপ যোগ করেছেন`);
    case 'list_place':
      return say('Approved a scanned place for the public list', 'স্ক্যান করা একটি জায়গা সবার তালিকায় দিয়েছেন');
    case 'remove_place':
      return say('Took a scanned place off the public list', 'স্ক্যান করা একটি জায়গা তালিকা থেকে সরিয়েছেন');
    case 'field_check':
      return say('Wrote down what was found at a spot', 'মাঠে গিয়ে কী পেয়েছেন লিখেছেন');
    case 'review_measurement':
      return say('Checked a measurement', 'একটি মাপ যাচাই করেছেন');
    default:
      return entry.action.replaceAll('_', ' ');
  }
}
