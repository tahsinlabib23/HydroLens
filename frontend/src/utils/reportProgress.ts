/** What the public is told about a citizen report (canalwatchai/cases.py PROGRESS). */
export const REPORT_STEPS: Record<string, { text: [string, string]; cls: string }> = {
  received: { text: ['Received, not checked yet', 'পাওয়া গেছে, এখনো দেখা হয়নি'], cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  verified: { text: ['Checked by an official', 'কর্মকর্তা দেখেছেন'], cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  case_opened: { text: ['Officials are working on it', 'কর্মকর্তারা কাজ করছেন'], cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  resolved: { text: ['Resolved', 'সমাধান হয়েছে'], cls: 'bg-emerald-600 text-white border-emerald-700' },
  no_problem: { text: ['Checked, no problem found', 'দেখা হয়েছে, সমস্যা পাওয়া যায়নি'], cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  not_accepted: { text: ['Not accepted', 'গ্রহণ করা হয়নি'], cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};
