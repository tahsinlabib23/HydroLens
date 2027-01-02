/** What the public is told about a citizen report (canalwatchai/cases.py PROGRESS). */
export const REPORT_STEPS: Record<string, { text: [string, string]; tone: 'waiting' | 'good' | 'quiet' }> = {
  received: { text: ['Received, not checked yet', 'পাওয়া গেছে, এখনো দেখা হয়নি'], tone: 'waiting' },
  verified: { text: ['Checked by an official', 'কর্মকর্তা দেখেছেন'], tone: 'good' },
  case_opened: { text: ['Officials are working on it', 'কর্মকর্তারা কাজ করছেন'], tone: 'good' },
  resolved: { text: ['Resolved', 'সমাধান হয়েছে'], tone: 'good' },
  no_problem: { text: ['Checked, no problem found', 'দেখা হয়েছে, সমস্যা পাওয়া যায়নি'], tone: 'quiet' },
  not_accepted: { text: ['Not accepted', 'গ্রহণ করা হয়নি'], tone: 'quiet' },
};
