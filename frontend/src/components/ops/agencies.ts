import { say } from '../../i18n/localise.ts';

/** The agencies a case can be given to. The server stores the short name as it is written here. */
export const AGENCIES = ['BWDB', 'DNCC', 'DSCC', 'CCC', 'BIWTA', 'Upazila Parishad', 'Department of Environment'] as const;

/** The full name for people who do not know the short one. */
export function agencyName(agency: string): string {
  const names: Record<string, string> = {
    BWDB: say('Water Development Board (BWDB)', 'পানি উন্নয়ন বোর্ড (BWDB)'),
    DNCC: say('Dhaka North City (DNCC)', 'ঢাকা উত্তর সিটি (DNCC)'),
    DSCC: say('Dhaka South City (DSCC)', 'ঢাকা দক্ষিণ সিটি (DSCC)'),
    CCC: say('Chattogram City (CCC)', 'চট্টগ্রাম সিটি (CCC)'),
    BIWTA: say('Inland Water Transport Authority (BIWTA)', 'বিআইডব্লিউটিএ (BIWTA)'),
    'Upazila Parishad': say('Upazila Parishad', 'উপজেলা পরিষদ'),
    'Department of Environment': say('Department of Environment', 'পরিবেশ অধিদপ্তর'),
  };
  return names[agency] ?? agency;
}
