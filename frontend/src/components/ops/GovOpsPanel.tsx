import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  ChevronDown,
  Database,
  GitCommit,
  Plus,
  RefreshCw,
  ScrollText,
  Shield,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api } from '../../api/client';
import type { AnalysisSummary, RegionItem } from '../../types/canalwatch';

interface GovOpsPanelProps {
  region: RegionItem | null;
  analysis: AnalysisSummary | null;
}

const CASE_STATUSES = ['flagged', 'field_inspected', 'notice_issued', 'cleared', 'dismissed'] as const;
const AGENCIES = ['BWDB', 'DNCC', 'DSCC', 'CCC', 'BIWTA', 'Upazila Parishad', 'Department of Environment'];

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  flagged: { label: 'Flagged', cls: 'bg-red-50 text-red-700 border-red-200' },
  field_inspected: { label: 'Field Inspected', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  notice_issued: { label: 'Notice Issued', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  cleared: { label: 'Cleared', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  dismissed: { label: 'Dismissed', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

function friendlyAction(action: string, targetType: string) {
  const a = String(action || '').toLowerCase();
  if (a.includes('create') && targetType.includes('case')) return 'opened a new watch case';
  if (a.includes('update') && targetType.includes('case')) return 'updated case status';
  if (a.includes('ingest')) return 'ran 5-pilot satellite check';
  if (a.includes('retrain')) return 'checked AI retrain readiness';
  return `${a.replaceAll('_', ' ')} (${targetType.replaceAll('_', ' ')})`;
}

export function GovOpsPanel({ region, analysis }: GovOpsPanelProps) {
  const [overview, setOverview] = useState<any>(null);
  const [cases, setCases] = useState<Array<Record<string, any>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, any>>>([]);
  const [actorRole, setActorRole] = useState('upazila_reviewer');
  const [actorName, setActorName] = useState('Upazila Engineer');
  const [adminToken, setAdminToken] = useState('');
  const [title, setTitle] = useState('');
  const [agency, setAgency] = useState('BWDB');
  const [notes, setNotes] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = {
      'X-Actor-Role': actorRole,
      'X-Actor-Name': actorName || 'Officer',
    };
    if (adminToken.trim()) h['X-API-Admin-Token'] = adminToken.trim();
    return h;
  }, [actorRole, actorName, adminToken]);

  // the place currently shown: case lists for an earlier place are dropped
  const regionIdRef = useRef<string | undefined>(region?.id);
  regionIdRef.current = region?.id;
  const loadAll = useCallback(() => {
    api.getOpsOverview().then(setOverview).catch(() => {});
    const rid = region?.id;
    api.getOpsCases(rid).then((d) => { if (regionIdRef.current === rid) setCases(d); }).catch(() => {});
    api.getAuditLogs().then(setAuditLogs).catch(() => {});
  }, [region?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const counts = useMemo(() => {
    const out = { flagged: 0, field_inspected: 0, notice_issued: 0, cleared: 0 };
    for (const c of cases) {
      const s = String(c.status || 'flagged');
      if (s in out) (out as any)[s] += 1;
    }
    return out;
  }, [cases]);

  const handleIngestionCheck = async () => {
    setStatusMsg('Checking latest satellite data across all 5 pilots…');
    try {
      const res = await api.runIngestionCheck(authHeaders());
      setStatusMsg(`Sync check complete (${res.status}) · ${res.summary_json?.pilots_checked ?? 5} pilots verified.`);
      loadAll();
    } catch (err: any) {
      setStatusMsg(err.message || 'Sync check failed.');
    }
  };

  const handleRetrainCheck = async () => {
    setStatusMsg('Checking 2026 verified label count & AI model readiness…');
    try {
      const res = await api.runRetrainCycle(authHeaders());
      setStatusMsg(res.summary_json?.status_note || `Readiness check: ${res.status}`);
      loadAll();
    } catch (err: any) {
      setStatusMsg(err.message || 'Retrain check failed.');
    }
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!region || !title.trim()) return;
    try {
      await api.createOpsCase(
        {
          region_id: region.id,
          analysis_id: analysis?.id || null,
          title: title.trim(),
          area_ha: analysis?.metrics?.water_to_land_change?.area_hectares ?? null,
          assigned_agency: agency,
          notes: notes.trim() || null,
        },
        authHeaders()
      );
      setTitle('');
      setNotes('');
      setStatusMsg('Case created and added to the agency tracking timeline.');
      loadAll();
    } catch (err: any) {
      setStatusMsg(err.message || 'Could not create case.');
    }
  };

  const handleTransitionCase = async (caseId: string, nextStatus: string) => {
    try {
      await api.updateOpsCase(caseId, { status: nextStatus }, authHeaders());
      setStatusMsg(`Case status updated to “${nextStatus.replaceAll('_', ' ')}”.`);
      loadAll();
    } catch (err: any) {
      setStatusMsg(err.message || 'Your current role is not permitted to change to this status.');
    }
  };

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
                Follow-up by officials: {region?.label || 'All Pilots'}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Assign satellite-detected sites to BWDB, City Corporations, or Upazila officers and track action through resolution.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-brand-600" />
              Role:
              <select
                value={actorRole}
                onChange={(e) => setActorRole(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold bg-white text-slate-900"
              >
                <option value="public_viewer">Public Viewer (Read-only)</option>
                <option value="field_inspector">Field Inspector</option>
                <option value="upazila_reviewer">Upazila Reviewer / UNO</option>
                <option value="agency_admin">BWDB / City Corp Admin</option>
              </select>
            </label>
            <input
              type="text"
              value={actorName}
              onChange={(e) => setActorName(e.target.value)}
              placeholder="Officer name"
              className="h-8 w-36 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
            />
          </div>
        </div>

        {/* Live Status Pipeline Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-white border border-red-200/80 p-3 flex items-center justify-between">
            <span className="text-xs font-bold text-red-700">Flagged</span>
            <span className="text-lg font-extrabold text-slate-900 tabular-nums">{counts.flagged}</span>
          </div>
          <div className="rounded-xl bg-white border border-amber-200/80 p-3 flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800">Field Inspected</span>
            <span className="text-lg font-extrabold text-slate-900 tabular-nums">{counts.field_inspected}</span>
          </div>
          <div className="rounded-xl bg-white border border-indigo-200/80 p-3 flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-800">Notice Issued</span>
            <span className="text-lg font-extrabold text-slate-900 tabular-nums">{counts.notice_issued}</span>
          </div>
          <div className="rounded-xl bg-white border border-emerald-200/80 p-3 flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-800">Cleared</span>
            <span className="text-lg font-extrabold text-slate-900 tabular-nums">{counts.cleared}</span>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900">
          {statusMsg}
        </div>
      )}

      {/* Main 2-Column Workspace: Open/Track Cases + Recent activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <h3 className="text-base font-bold text-ink">
              Open and track cases
            </h3>
            <p className="text-xs text-slate-500">
              Flagged → Field Inspected → Notice Issued → Cleared.
            </p>
          </div>

          <form onSubmit={handleCreateCase} className="space-y-2.5 bg-slate-50/80 border border-slate-200/70 rounded-xl p-3.5">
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
              <button
                type="submit"
                className="h-8 px-3.5 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 inline-flex items-center gap-1 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Open Case
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {cases.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-6 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                No cases opened for {region?.label || 'this site'} yet. Open a case above to track action.
              </div>
            ) : (
              cases.map((c) => {
                const stInfo = STATUS_STYLE[String(c.status)] || {
                  label: String(c.status || 'flagged').replaceAll('_', ' '),
                  cls: 'bg-slate-100 text-slate-700 border-slate-200',
                };
                return (
                  <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-slate-900">{c.title}</strong>
                          <span className={`px-2 py-0.5 rounded-full text-2xs font-bold border ${stInfo.cls}`}>
                            {stInfo.label}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {c.assigned_agency} · Opened by {c.created_by}
                          {c.area_ha != null ? ` · ${Number(c.area_ha).toFixed(2)} ha` : ''}
                        </div>
                      </div>
                      <select
                        value={c.status}
                        onChange={(e) => handleTransitionCase(c.id, e.target.value)}
                        aria-label="Update case status"
                        className="h-7 px-2 rounded-md border border-slate-300 bg-white text-xs font-bold text-slate-800"
                      >
                        {CASE_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st.replaceAll('_', ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                    {c.notes && <p className="text-slate-600">{c.notes}</p>}
                  </div>
                );
              })
            )}
          </div>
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
                    <span className="text-2xs font-mono text-slate-500">{String(log.created_at).slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <div className="text-slate-600 mt-0.5">
                    {friendlyAction(log.action, log.target_type)}{' '}
                    <span className="text-2xs text-slate-500">({String(log.actor_role).replaceAll('_', ' ')})</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Admin & Technical System Status */}
      <details className="group bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-2 select-none">
          <div>
            <div className="text-sm font-extrabold text-slate-900">
              Admin &amp; Technical System Status (Connectors, AI Learning &amp; Server)
            </div>
            <p className="text-xs text-slate-500">
              Optional admin token, DLRS/FFWC integration readiness, 2026 active-learning controls, and PostGIS/MinIO deployment info.
            </p>
          </div>
          <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180 shrink-0" />
        </summary>

        <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-slate-700">Admin Token (for protected actions):</label>
            <input
              type="password"
              value={adminToken}
              onChange={(e) => setAdminToken(e.target.value)}
              placeholder="Optional API_ADMIN_TOKEN"
              className="h-8 w-60 px-2.5 rounded-lg border border-slate-200 text-xs bg-slate-50"
            />
          </div>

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
              <div className="text-xs text-slate-600">
                FFWC/BWDB Gauges: <strong>{connectors.ffwc_bwdb_gauge?.status || 'api_key_required'}</strong>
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
                  Run 5-Pilot Sync
                </button>
                <button
                  type="button"
                  onClick={handleRetrainCheck}
                  className="px-2.5 py-1 rounded-lg bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 inline-flex items-center gap-1"
                >
                  <GitCommit className="w-3 h-3" />
                  Check retraining readiness (no training)
                </button>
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
