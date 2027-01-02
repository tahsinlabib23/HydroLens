import { useEffect, useState } from 'react';
import { ChevronDown, FileDown, MapPin } from 'lucide-react';
import { api } from '../../api/client';
import { say } from '../../i18n/localise';
import { bdDateTime } from '../../utils/format';

export const CASE_STEPS: Record<string, { label: string; cls: string }> = {
  open: { label: 'Open', cls: 'bg-red-50 text-red-700 border-red-200' },
  assigned: { label: 'Assigned', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  field_verified: { label: 'Field checked', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  resolved: { label: 'Resolved', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  false_alarm: { label: 'False alarm', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

// what the button for the next step says; the server decides which steps are allowed
const ACTION: Record<string, string> = {
  assigned: 'Assign to officer',
  field_verified: 'Mark as field checked',
  resolved: 'Close as resolved',
  false_alarm: 'Close as false alarm',
  open: 'Open again',
};

type Case = Record<string, any>;

interface CaseCardProps {
  item: Case;
  agencies: string[];
  onChange: (caseId: string, payload: Record<string, string>) => Promise<boolean>;
  showPlace?: boolean;
}

export function CaseCard({ item, agencies, onChange, showPlace }: CaseCardProps) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<Case[] | null>(null);
  const [report, setReport] = useState<Case | null>(null); // the citizen report it was opened from
  const [failed, setFailed] = useState(false);
  const [officer, setOfficer] = useState<string>(item.assigned_officer || '');
  const [agency, setAgency] = useState<string>(item.assigned_agency);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const step = CASE_STEPS[item.status] || CASE_STEPS.open;
  const nextSteps: string[] = item.next_steps || [];
  const closed = item.status === 'resolved' || item.status === 'false_alarm';
  const moved = !closed && (officer.trim() !== (item.assigned_officer || '') || agency !== item.assigned_agency);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setFailed(false);
    api
      .getOpsCase(item.id)
      .then((c) => { if (live) { setEvents(c.events); setReport(c.report); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, item.id, item.updated_at]);

  useEffect(() => {
    setOfficer(item.assigned_officer || '');
    setAgency(item.assigned_agency);
  }, [item.assigned_officer, item.assigned_agency]);

  const save = async (status?: string) => {
    const payload: Record<string, string> = {};
    if (status) payload.status = status;
    if (note.trim()) payload.note = note.trim();
    if (!closed && officer.trim()) payload.assigned_officer = officer.trim();
    if (!closed) payload.assigned_agency = agency;
    setBusy(true);
    if (await onChange(item.id, payload)) setNote('');
    setBusy(false);
  };

  const field = 'mt-1 w-full min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900';
  return (
    <li className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-2 list-none">
      <div className="flex flex-wrap items-center gap-1.5">
        <strong className="text-slate-900 break-words min-w-0">{item.title}</strong>
        <span className={`px-2 py-0.5 rounded-full text-2xs font-bold border ${step.cls}`}>{step.label}</span>
        {item.days_open >= 7 && (
          <span className={`px-2 py-0.5 rounded-full text-2xs font-bold border ${item.days_open >= 14 ? 'bg-red-600 text-white border-red-700' : 'bg-amber-100 text-amber-900 border-amber-300'}`}>
            {say(`Open for ${item.days_open} days`, `${item.days_open} দিন ধরে খোলা`)}
          </span>
        )}
      </div>
      {showPlace && <div className="text-slate-700">{[say(item.label, item.label_bn || item.label), say(item.district, item.district_bn || item.district)].join(', ')}</div>}
      <div className="text-slate-600">
        <span>{item.assigned_agency}</span>
        {item.assigned_officer ? <span> · {item.assigned_officer}</span> : <span> · <em className="not-italic">No officer yet</em></span>}
      </div>
      {item.notes && <p className="text-slate-700 break-words">{item.notes}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="min-h-9 px-3 rounded-lg bg-white border border-slate-300 font-bold text-slate-800 inline-flex items-center gap-1 hover:bg-slate-100"
        >
          {open ? 'Hide' : 'Update or see history'}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        <a
          href={`/api/v1/ops/cases/${encodeURIComponent(item.id)}/dossier.pdf`}
          download
          className="min-h-9 px-3 rounded-lg bg-white border border-slate-300 font-bold text-slate-800 inline-flex items-center gap-1 hover:bg-slate-100"
        >
          <FileDown className="w-3.5 h-3.5" />
          Case file (PDF)
        </a>
        {item.latitude != null && (
          <a
            href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
            target="_blank"
            rel="noreferrer"
            className="min-h-9 px-2 inline-flex items-center gap-1 font-bold text-brand-700 underline"
          >
            <MapPin className="w-3.5 h-3.5" />
            See the spot
          </a>
        )}
      </div>

      {open && (
        <div className="pt-2 border-t border-slate-200 space-y-3">
          {report && (
            <p className="text-slate-700">
              {say('From citizen report', 'নাগরিক রিপোর্ট থেকে')} <code>{report.code}</code>
              {report.has_photo && <> · <a href={`/api/v1/observations/${encodeURIComponent(item.observation_id)}/photo`} target="_blank" rel="noreferrer" className="font-bold text-brand-700 underline">{say('See the photo', 'ছবি দেখুন')}</a></>}
            </p>
          )}
          {!closed && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="font-semibold text-slate-700">
                Officer in charge
                <input value={officer} maxLength={120} onChange={(e) => setOfficer(e.target.value)} className={field} />
              </label>
              <label className="font-semibold text-slate-700">
                Responsible Agency
                <select value={agency} onChange={(e) => setAgency(e.target.value)} className={field}>
                  {[...new Set([item.assigned_agency, ...agencies])].map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
            </div>
          )}
          <label className="block font-semibold text-slate-700">
            What was seen or decided
            <textarea value={note} maxLength={2000} rows={2} onChange={(e) => setNote(e.target.value)} className={field} />
          </label>
          <div className="flex flex-wrap gap-2">
            {nextSteps.map((s, i) => (
              <button
                key={s}
                type="button"
                disabled={busy || (s === 'assigned' ? !officer.trim() : !note.trim())}
                onClick={() => save(s)}
                className={`min-h-9 px-3 rounded-lg font-bold disabled:opacity-50 ${
                  i === 0 ? 'bg-brand-600 text-white hover:bg-brand-700' : 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-100'
                }`}
              >
                {s === 'assigned' && item.status === 'field_verified' ? 'Send back for another check' : ACTION[s] || s}
              </button>
            ))}
            {(item.status !== 'open' || note.trim()) && (
              <button
                type="button"
                disabled={busy || (!note.trim() && !moved)}
                onClick={() => save()}
                className="min-h-9 px-3 rounded-lg bg-white border border-slate-300 font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
              >
                Save without changing the step
              </button>
            )}
          </div>
          <p className="text-slate-500">
            {item.status === 'open' ? 'Enter the officer’s name to assign the case.' : 'Write a note before moving to the next step.'}
          </p>
          <div>
            <div className="font-bold text-slate-900 mb-1">History</div>
            {failed && <p className="text-red-700">Could not load</p>}
            <ol className="space-y-2 border-l-2 border-slate-200 pl-3">
              {(events || []).map((e) => (
                <li key={e.id}>
                  <div className="text-slate-900">
                    <strong>{e.from_status === e.to_status ? 'Note or change' : CASE_STEPS[e.to_status]?.label || e.to_status}</strong>
                    <span> · {e.actor_name}</span>
                    <span className="text-slate-500"> · {bdDateTime(e.created_at)}</span>
                  </div>
                  {e.officer && <div className="text-slate-600">{e.officer} · {e.agency}</div>}
                  {e.note && <p className="text-slate-700 break-words whitespace-pre-line">{e.note}</p>}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </li>
  );
}
