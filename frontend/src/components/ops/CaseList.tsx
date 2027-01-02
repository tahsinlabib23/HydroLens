import { useMemo, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { say } from '../../i18n/localise';
import { CASE_STEPS, CaseCard } from './CaseCard';

interface CaseListProps {
  cases: Array<Record<string, any>>;
  failed: boolean;
  regionId: string;
  regionLabel: string;
  allPlaces: boolean;
  onAllPlaces: (all: boolean) => void;
  agencies: string[];
  onChange: (caseId: string, payload: Record<string, string>) => Promise<boolean>;
}

export const LATE_DAYS = 14;
const field = 'mt-1 w-full min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900';

/** Cases of this place or of every place, with filters and an Excel list of what is shown. */
export function CaseList({ cases, failed, regionId, regionLabel, allPlaces, onAllPlaces, agencies, onChange }: CaseListProps) {
  const [agency, setAgency] = useState('');
  const [status, setStatus] = useState('');
  const [district, setDistrict] = useState('');
  const districts = useMemo(() => [...new Map(cases.map((c) => [c.district, c.district_bn || c.district])).entries()].sort(), [cases]);
  const inDistrict = allPlaces ? district : ''; // one place has one district
  const shown = cases.filter((c) => (!agency || c.assigned_agency === agency) && (!status || c.status === status) && (!inDistrict || c.district === inDistrict));
  const late = shown.filter((c) => c.days_open >= LATE_DAYS).length;
  const query = new URLSearchParams({ lang: say('en', 'bn') });
  if (!allPlaces) query.set('region_id', regionId);
  if (agency) query.set('agency', agency);
  if (status) query.set('status', status);
  if (inDistrict) query.set('district', inDistrict);

  return (
    <div className="space-y-3">
      <div role="group" aria-label={say('Which cases', 'কোন কেস')} className="grid grid-cols-2 rounded-xl border border-slate-300 overflow-hidden">
        {[[true, say('All places', 'সব এলাকা')], [false, regionLabel]].map(([value, name]) => (
          <button key={String(value)} type="button" aria-pressed={allPlaces === value} onClick={() => onAllPlaces(value as boolean)}
            className={`min-h-[44px] px-3 text-sm font-semibold ${allPlaces === value ? 'bg-brand-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{name}</button>
        ))}
      </div>
      <div className={`grid grid-cols-1 gap-2 ${allPlaces ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <label className="text-sm font-semibold text-slate-700">{say('Agency', 'সংস্থা')}
          <select value={agency} onChange={(e) => setAgency(e.target.value)} className={field}>
            <option value="">{say('All', 'সব')}</option>
            {[...new Set([...agencies, ...cases.map((c) => c.assigned_agency as string)])].map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold text-slate-700">{say('Step', 'ধাপ')}
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
            <option value="">{say('All', 'সব')}</option>
            {Object.entries(CASE_STEPS).map(([key, step]) => <option key={key} value={key}>{step.label}</option>)}
          </select>
        </label>
        {allPlaces && (
          <label className="text-sm font-semibold text-slate-700">{say('District', 'জেলা')}
            <select value={district} onChange={(e) => setDistrict(e.target.value)} className={field}>
              <option value="">{say('All', 'সব')}</option>
              {districts.map(([en, bn]) => <option key={en} value={en}>{say(en, bn)}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-slate-700">
          {say(`${shown.length} case${shown.length === 1 ? '' : 's'}`, `${shown.length}টি কেস`)}
          {late > 0 && <strong className="text-red-700"> · {say(`${late} open for ${LATE_DAYS} days or more`, `${late}টি ${LATE_DAYS} দিন বা তার বেশি খোলা`)}</strong>}
        </span>
        {shown.length > 0 && (
          <a href={`/api/v1/ops/cases.xlsx?${query}`} download className="min-h-[44px] px-3 rounded-lg border border-brand-600 text-brand-700 font-semibold inline-flex items-center gap-1.5 hover:bg-brand-50">
            <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />{say('This list in Excel', 'এই তালিকা এক্সেলে')}
          </a>
        )}
      </div>
      {failed ? <p role="alert" className="text-sm text-red-800">{say('The cases could not be loaded. Try again later.', 'কেসগুলো আনা যায়নি। পরে আবার চেষ্টা করুন।')}</p>
        : shown.length === 0 ? (
          <div className="text-sm text-slate-600 text-center py-6 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            {cases.length ? say('No case fits these choices.', 'এই বাছাইয়ে কোনো কেস নেই।') : say('No cases yet. Open one above.', 'এখনো কোনো কেস নেই। উপরে একটি খুলুন।')}
          </div>
        ) : (
          <ul className="space-y-2 max-h-[34rem] overflow-y-auto pr-1">
            {shown.map((c) => <CaseCard key={c.id} item={c} agencies={agencies} onChange={onChange} showPlace={allPlaces} />)}
          </ul>
        )}
    </div>
  );
}
