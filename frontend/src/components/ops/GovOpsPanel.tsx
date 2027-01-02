import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  ChevronDown,
  Database,
  GitCommit,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api, type Role } from '../../api/client';
import { say } from '../../i18n/localise';
import { errorText } from '../../utils/errors';
import { setUser, useCan, useSession } from '../../utils/session';
import { AccountsPanel, ROLE_NAMES } from '../account/AccountsPanel';
import { LoginBox, PasswordBox } from '../account/LoginBox';
import { bdDateTime } from '../../utils/format';
import { CASE_STEPS } from './CaseCard';
import { CaseList } from './CaseList';
import { PublicSummary } from './PublicSummary';
import { SystemHealth } from './SystemHealth';
import { spotInBangladesh, splitSpot } from '../../utils/numbers';
import { FieldChecks } from './FieldChecks';
import { ScannedPlaces } from './ScannedPlaces';
import type { AnalysisSummary, CaseDraft, RegionItem } from '../../types/canalwatch';

interface GovOpsPanelProps {
  region: RegionItem | null;
  analysis: AnalysisSummary | null;
  onPlacesChanged: () => void;
  /** a case to open from a citizen report: fills the form */
  draft: CaseDraft | null;
  onDraftUsed: () => void;
}

const AGENCIES = ['BWDB', 'DNCC', 'DSCC', 'CCC', 'BIWTA', 'Upazila Parishad', 'Department of Environment'];

const LOG_TEXT: Record<string, [string, string]> = {
  login: ['logged in', 'লগইন করেছেন'],
  change_password: ['changed their password', 'নিজের পাসওয়ার্ড বদলেছেন'],
  add_account: ['added an account', 'একটি অ্যাকাউন্ট দিয়েছেন'],
  change_account: ['changed an account', 'একটি অ্যাকাউন্ট বদলেছেন'],
  reset_password: ['reset a password', 'একটি পাসওয়ার্ড বদলে দিয়েছেন'],
  list_place: ['put a scanned place on the public list', 'স্ক্যান করা একটি জায়গা সবার তালিকায় রেখেছেন'],
  remove_place: ['took a scanned place off the list', 'স্ক্যান করা একটি জায়গা তালিকা থেকে সরিয়েছেন'],
  review_report: ['checked a citizen report', 'একটি নাগরিক রিপোর্ট দেখেছেন'],
  field_check: ['entered a field visit', 'মাঠে দেখার ফল লিখেছেন'],
  save_watch_zones: ['saved a watch zone', 'নজরদারি এলাকা রেখেছেন'],
};

function friendlyAction(action: string, targetType: string) {
  const a = String(action || '').toLowerCase();
  if (a.includes('create') && targetType.includes('case')) return 'opened a new watch case';
  if (a.includes('update') && targetType.includes('case')) return 'updated a case';
  if (LOG_TEXT[a]) return say(...LOG_TEXT[a]);
  if (a.includes('ingest')) return 'checked the satellite data of every watched place';
  if (a.includes('retrain')) return 'checked AI retrain readiness';
  return `${a.replaceAll('_', ' ')} (${targetType.replaceAll('_', ' ')})`;
}

export function GovOpsPanel({ region, analysis, onPlacesChanged, draft, onDraftUsed }: GovOpsPanelProps) {
  const [overview, setOverview] = useState<any>(null);
  const [cases, setCases] = useState<Array<Record<string, any>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, any>>>([]);
  const { user, ready } = useSession();
  const canReview = useCan('upazila_reviewer');
  const isAdmin = useCan('agency_admin');
  const [changingPassword, setChangingPassword] = useState(false);
  const [title, setTitle] = useState('');
  const [agency, setAgency] = useState('BWDB');
  const [notes, setNotes] = useState('');
  const [spot, setSpot] = useState('');
  const [statusMsg, showStatus] = useState<string | null>(null);
  const [statusBad, setStatusBad] = useState(false);
  const setStatusMsg = (text: string | null, bad = false) => { showStatus(text); setStatusBad(bad); };
  const [creating, setCreating] = useState(false);
  const [allPlaces, setAllPlaces] = useState(true);
  const [casesFailed, setCasesFailed] = useState(false);
  const fromReport = draft && draft.regionId === region?.id ? draft : null;
  useEffect(() => {
    if (!draft) return;
    setTitle(draft.title.slice(0, 200));
    setNotes(draft.notes);
    setSpot(draft.spot);
  }, [draft]);
  const sendingRef = useRef(false); // set at once; the state above only after the next redraw

  // the list currently shown: replies for an earlier place are dropped
  const listOf = allPlaces ? undefined : region?.id;
  const listRef = useRef(listOf);
  listRef.current = listOf;
  const allowed = !!user && !user.must_change_password;
  const loadAll = useCallback(() => {
    if (!allowed) return;
    api.getOpsOverview().then(setOverview).catch(() => {});
    api.getOpsCases(listOf)
      .then((d) => { if (listRef.current === listOf) { setCases(d); setCasesFailed(false); } })
      .catch(() => { if (listRef.current === listOf) setCasesFailed(true); });
    api.getAuditLogs().then(setAuditLogs).catch(() => {});
  }, [listOf, allowed]);

  useEffect(() => setCases([]), [listOf]); // not the earlier place's cases under the new name
  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of cases) out[c.status] = (out[c.status] || 0) + 1;
    return out;
  }, [cases]);

  const handleIngestionCheck = async () => {
    setStatusMsg('Checking latest satellite data for every watched place…');
    try {
      const res = await api.runIngestionCheck();
      setStatusMsg(`Sync check complete (${res.status}) · ${res.summary_json?.pilots_checked ?? 0} places checked.`);
      loadAll();
    } catch (err: any) {
      setStatusMsg(err.message || 'Sync check failed.', true);
    }
  };

  const handleRetrainCheck = async () => {
    setStatusMsg('Checking 2026 verified label count & AI model readiness…');
    try {
      const res = await api.runRetrainCycle();
      setStatusMsg(res.summary_json?.status_note || `Readiness check: ${res.status}`);
      loadAll();
    } catch (err: any) {
      setStatusMsg(err.message || 'Retrain check failed.', true);
    }
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!region || !title.trim() || sendingRef.current) return;
    const two = splitSpot(spot);
    const at = two && spotInBangladesh(...two);
    if (spot.trim() && !two) {
      setStatusMsg('Write the spot as two numbers, for example 22.3352, 91.8475.', true);
      return;
    }
    if (two && !at) {
      setStatusMsg(errorText('spot_outside'), true);
      return;
    }
    if (title.trim().length < 3) {
      setStatusMsg(errorText('short_title'), true);
      return;
    }
    sendingRef.current = true;
    setCreating(true);
    try {
      await api.createOpsCase(
        {
          region_id: region.id,
          // a case from a citizen report is about that report, not about the satellite check on screen
          analysis_id: (!fromReport && analysis?.id) || null,
          title: title.trim(),
          area_ha: fromReport ? null : analysis?.metrics?.water_to_land_change?.area_hectares ?? null,
          assigned_agency: agency,
          notes: notes.trim() || null,
          latitude: at ? at[0] : null,
          longitude: at ? at[1] : null,
          observation_id: fromReport?.reportId ?? null,
        }
      );
      setTitle('');
      setNotes('');
      setSpot('');
      onDraftUsed();
      setStatusMsg('Case created and added to the agency tracking timeline.');
      loadAll();
    } catch (err: any) {
      setStatusMsg(err.message || 'Could not create case.', true);
    } finally {
      sendingRef.current = false;
      setCreating(false);
    }
  };

  const handleUpdateCase = async (caseId: string, payload: Record<string, string>) => {
    try {
      await api.updateOpsCase(caseId, payload);
      setStatusMsg('Case updated.');
      loadAll();
      return true;
    } catch (err: any) {
      const text = String(err.message || '');
      setStatusMsg(text || 'Could not update the case.', true);
      if (String(err.code || '').includes('Someone else')) loadAll();
      return false;
    }
  };

  if (!ready) return <div role="status">{say('Loading…', 'লোড হচ্ছে…')}</div>;
  if (!user) return <div className="space-y-5"><PublicSummary /><LoginBox /></div>;
  if (user.must_change_password) return <PasswordBox user={user} />;

  const infra = overview?.infrastructure || {};
  const connectors = overview?.gov_connectors || {};
  const registry = overview?.model_registry || {};

  return (
    <div className="space-y-5">
      {/* Cohesive Case Management Header + Officer Selector */}
      <div className="bg-gradient-to-r from-emerald-50/80 via-white to-slate-50 border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-100 text-brand-700 grid place-items-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-ink">
                Follow-up by officials: {(!allPlaces && region?.label) || say('all places', 'সব এলাকা')}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Assign satellite-detected sites to BWDB, City Corporations, or Upazila officers and track action through resolution.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-700">
              <strong className="text-slate-900">{user.name}</strong> · {say(...ROLE_NAMES[user.role])}
            </span>
            <button type="button" onClick={() => setChangingPassword(!changingPassword)} className="min-h-9 px-3 rounded-lg border border-slate-300 bg-white font-bold text-slate-800 inline-flex items-center gap-1.5 hover:bg-slate-100">
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />{say('Change password', 'পাসওয়ার্ড বদলান')}
            </button>
            <button type="button" onClick={() => api.logout().then(() => setUser(null)).catch((e) => setStatusMsg(e.message, true))} className="min-h-9 px-3 rounded-lg border border-slate-300 bg-white font-bold text-slate-800 inline-flex items-center gap-1.5 hover:bg-slate-100">
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />{say('Log out', 'লগ আউট')}
            </button>
          </div>
        </div>

        {/* Live Status Pipeline Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {Object.entries(CASE_STEPS).map(([key, step]) => (
            <div key={key} className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${step.cls}`}>
              <span className="text-xs font-bold">{step.label}</span>
              <span className="text-lg font-extrabold text-slate-900 tabular-nums">{counts[key] || 0}</span>
            </div>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div role={statusBad ? 'alert' : 'status'} className={`px-4 py-2.5 rounded-xl border text-xs font-semibold ${statusBad ? 'bg-red-50 border-red-200 text-red-800' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
          {statusMsg}
        </div>
      )}

      {changingPassword && (
        <PasswordBox user={user} onDone={() => setChangingPassword(false)} />
      )}

      {/* Main 2-Column Workspace: Open/Track Cases + Recent activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <h3 className="text-base font-bold text-ink">
              Open and track cases
            </h3>
            <p className="text-xs text-slate-500">
              Open → Assigned → Field checked → Resolved or False alarm.
            </p>
          </div>

          <form onSubmit={handleCreateCase} className="space-y-2.5 bg-slate-50/80 border border-slate-200/70 rounded-xl p-3.5">
            <p className="text-sm text-slate-700">{say('New case for:', 'নতুন কেস:')} <strong>{region?.label}</strong></p>
            {fromReport && (
              <p className="text-sm text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2 flex flex-wrap items-center gap-2">
                <span className="flex-1">{say('From citizen report', 'নাগরিক রিপোর্ট থেকে')} <code>{fromReport.reportId.slice(0, 8).toUpperCase()}</code>. {say('Its photo and progress stay linked to the case.', 'ছবি ও অগ্রগতি কেসের সঙ্গে যুক্ত থাকবে।')}</span>
                <button type="button" onClick={() => { setTitle(''); setNotes(''); setSpot(''); onDraftUsed(); }} className="min-h-[44px] px-3 rounded-lg border border-indigo-300 bg-white font-semibold">{say('Cancel', 'বাতিল')}</button>
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="text-xs font-semibold text-slate-600">
                Case Title
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Chaktai Khal Reach-3 fill"
                  className="mt-1 w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-900"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Responsible Agency
                <select
                  value={agency}
                  onChange={(e) => setAgency(e.target.value)}
                  className="mt-1 w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-900"
                >
                  {AGENCIES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2 items-end">
              <label className="flex-1 min-w-[180px] text-xs font-semibold text-slate-600">
                Notes (optional)
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Inspection priority or landmark…"
                  className="mt-1 w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-900"
                />
              </label>
              <label className="flex-1 min-w-[180px] text-xs font-semibold text-slate-600">
                Exact spot (optional)
                <input
                  type="text"
                  value={spot}
                  onChange={(e) => setSpot(e.target.value)}
                  placeholder="22.3352, 91.8475"
                  className="mt-1 w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-900"
                />
              </label>
              <button
                type="submit"
                disabled={creating}
                className="disabled:opacity-50 h-8 px-3.5 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 inline-flex items-center gap-1 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Open Case
              </button>
            </div>
          </form>

          <CaseList cases={cases} failed={casesFailed} regionId={region?.id || ''} regionLabel={region?.label || ''} allPlaces={allPlaces}
            onAllPlaces={setAllPlaces} agencies={AGENCIES} onChange={handleUpdateCase} />
        </div>

        {/* Recent activity */}
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 grid place-items-center shrink-0">
              <ScrollText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-ink">Recent activity</h3>
              <p className="text-xs text-slate-500">
                Permanent record of every case update and official review action.
              </p>
            </div>
          </div>

          <div className="space-y-2 max-h-88 overflow-y-auto pr-1">
            {auditLogs.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-6 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                No activity recorded yet. Open or update a case to log an entry.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{log.actor_name}</span>
                    <span className="text-2xs font-mono text-slate-500">{bdDateTime(log.created_at)}</span>
                  </div>
                  <div className="text-slate-600 mt-0.5">
                    {friendlyAction(log.action, log.target_type)}{' '}
                    <span className="text-2xs text-slate-500">({ROLE_NAMES[log.actor_role as Role] ? say(...ROLE_NAMES[log.actor_role as Role]) : String(log.actor_role).replaceAll('_', ' ')})</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <FieldChecks onSaved={loadAll} />

      {canReview && <ScannedPlaces onChanged={() => { onPlacesChanged(); loadAll(); }} />}

      {isAdmin && <AccountsPanel myId={user.id} onChanged={loadAll} />}

      {canReview && <SystemHealth />}
      <PublicSummary />

      {/* Collapsible Admin & Technical System Status */}
      <details className="group bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-2 select-none">
          <div>
            <div className="text-sm font-extrabold text-slate-900">
              Admin &amp; Technical System Status (Connectors, AI Learning &amp; Server)
            </div>
            <p className="text-xs text-slate-500">
              DLRS integration readiness, 2026 active-learning controls, and PostGIS/MinIO deployment info.
            </p>
          </div>
          <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Building2 className="w-4 h-4 text-brand-600" />
                Gov Data Connectors
              </div>
              <div className="text-xs text-slate-600">
                DLRS Mouza layers: <strong>{connectors.dlrs_cadastral?.authoritative_layers ?? 0}</strong> (
                {connectors.dlrs_cadastral?.status || 'awaiting'})
              </div>
              <p className="text-xs text-slate-500">{connectors.dlrs_cadastral?.note}</p>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Sparkles className="w-4 h-4 text-violet-600" />
                AI Active-Learning Pool
              </div>
              <div className="text-xs text-slate-600">
                2026 Verified Labels:{' '}
                <strong>
                  {connectors.active_learning_pool?.field_verified_2026_labels ?? 0} /{' '}
                  {connectors.active_learning_pool?.min_labels_for_finetune ?? 25}
                </strong>
              </div>
              <div className="text-xs text-slate-600">
                Active Model: <strong className="font-mono">{registry.active_checkpoint || '—'}</strong>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={handleIngestionCheck}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  Check every watched place
                </button>
                {canReview && <button
                  type="button"
                  onClick={handleRetrainCheck}
                  className="px-2.5 py-1 rounded-lg bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 inline-flex items-center gap-1"
                >
                  <GitCommit className="w-3 h-3" />
                  Check retraining readiness (no training)
                </button>}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Database className="w-4 h-4 text-canal-600" />
                Server Infrastructure
              </div>
              <div className="text-xs text-slate-600">
                Database: <strong>{infra.database_backend || 'sqlite_local'}</strong> (PostGIS ready)
              </div>
              <div className="text-xs text-slate-600">
                Storage: <strong>{infra.object_storage_backend || 'local_filesystem'}</strong> (MinIO/S3 ready)
              </div>
              <div className="text-xs text-slate-500">
                Docker stack: <code>docker compose -f docker-compose.prod.yml up -d</code>
              </div>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
