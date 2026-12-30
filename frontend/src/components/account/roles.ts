import type { Role } from '../../api/client';
import { say } from '../../i18n/localise.ts';

export const ROLES: readonly Role[] = ['field_inspector', 'upazila_reviewer', 'agency_admin'];

/** The same names as in the case file (PDF) the server makes. */
export function roleName(role: string): string {
  const names: Record<string, string> = {
    field_inspector: say('Field inspector', 'মাঠ পরিদর্শক'),
    upazila_reviewer: say('Upazila reviewer', 'উপজেলা পর্যালোচক'),
    agency_admin: say('Agency admin', 'সংস্থার অ্যাডমিন'),
    public_viewer: say('Visitor', 'দর্শক'),
    system: say('System', 'সিস্টেম'),
  };
  return names[role] ?? role.replaceAll('_', ' ');
}

/** For "needs an upazila reviewer". A higher role may do it too. */
export const needsRole = (role: Role): string =>
  ({
    field_inspector: say('Needs a login', 'লগইন লাগবে'),
    upazila_reviewer: say('Needs an upazila reviewer', 'উপজেলা পর্যালোচক লাগবে'),
    agency_admin: say('Needs an agency admin', 'সংস্থার অ্যাডমিন লাগবে'),
  })[role];

/** What each role may do, as the server checks it. `from` is the lowest role that may. */
export const duties = (): Array<{ from: Role; what: string }> => [
  { from: 'field_inspector', what: say('See the cases, the log, and who sent a field report', 'কেস, কাজের খাতা আর কে রিপোর্ট পাঠিয়েছেন তা দেখা') },
  { from: 'field_inspector', what: say('Open a case, write notes, mark it as field checked', 'কেস খোলা, মন্তব্য লেখা, মাঠে দেখা হয়েছে লেখা') },
  { from: 'upazila_reviewer', what: say('Name the officer, close a case or open it again', 'কর্মকর্তা ঠিক করা, কেস বন্ধ করা বা আবার খোলা') },
  { from: 'upazila_reviewer', what: say('Confirm field reports and save watch zones', 'মাঠের রিপোর্ট যাচাই করা, নজরদারি এলাকা রাখা') },
  { from: 'upazila_reviewer', what: say('Look after the server and the AI models', 'সার্ভার ও এআই মডেলের খোঁজ রাখা') },
  { from: 'agency_admin', what: say('Give, change and block accounts', 'অ্যাকাউন্ট দেওয়া, বদলানো ও বন্ধ করা') },
];
