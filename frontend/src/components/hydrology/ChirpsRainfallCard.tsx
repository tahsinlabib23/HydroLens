import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronDown, CloudRain, Download, RefreshCw } from 'lucide-react';
import { api } from '../../api/client';
import type { RegionItem } from '../../types/canalwatch';
import { InfoTip } from '../common/InfoTip';

interface ChirpsDay {
  date_utc: string;
  center_cell_mm_day: number | null;
  neighborhood_mean_mm_day: number | null;
  neighborhood_min_mm_day: number | null;
  neighborhood_max_mm_day: number | null;
}

interface ChirpsSummary {
  status: 'available' | 'not_cached' | string;
  available_days: number;
  requested_days: number;
  missing_days: number;
  coverage_percent: number;
  start_date_utc: string | null;
  end_date_utc: string | null;
  latest_date_utc: string | null;
  center_total_mm: number | null;
  center_mean_mm_day: number | null;
  neighborhood_mean_mm_day: number | null;
  days: ChirpsDay[];
  notice: string;
  attribution: string;
  license_url: string;
  dataset_url: string;
}

function defaultImportRange() {
  const now = new Date();
  const firstDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 0));
  return { start: firstDay.toISOString().slice(0, 10), end: lastDay.toISOString().slice(0, 10) };
}

function isValidRange(start: string, end: string) {
  return Boolean(start && end && start <= end);
}

export function ChirpsRainfallCard({ region }: { region: RegionItem | null }) {
  const initialRange = useMemo(defaultImportRange, []);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [adminToken, setAdminToken] = useState('');
  const [summary, setSummary] = useState<ChirpsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobMessage, setJobMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!region) {
      setSummary(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    api.getChirpsRainfall(region.id)
      .then((data: ChirpsSummary) => {
        if (!active) return;
        setSummary(data);
        if (data.start_date_utc && data.end_date_utc) {
          setStartDate(data.start_date_utc);
          setEndDate(data.end_date_utc);
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message || 'Could not load rainfall history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [region?.id]);

  const loadPeriod = async () => {
    if (!region || !isValidRange(startDate, endDate)) return;
    setLoading(true);
    setError(null);
    setJobMessage(null);
    try {
      const data = await api.getChirpsRainfall(region.id, startDate, endDate);
      setSummary(data);
    } catch (err: any) {
      setError(err.message || 'Could not load this date range.');
    } finally {
      setLoading(false);
    }
  };

  const importPeriod = async () => {
    if (!region || !adminToken.trim() || !isValidRange(startDate, endDate)) return;
    setLoading(true);
    setError(null);
    setJobMessage('Starting rainfall import…');
    try {
      const job = await api.startChirpsRainfallImport(region.id, startDate, endDate, adminToken.trim());
      for (let attempt = 0; attempt < 900; attempt += 1) {
        const status = await api.getJobStatus(job.job_id);
        setJobMessage(`${status.message || 'Loading rainfall data…'}${status.progress != null ? ` (${status.progress}%)` : ''}`);
        if (status.state === 'complete') {
          const data = await api.getChirpsRainfall(region.id, startDate, endDate);
          setSummary(data);
          setJobMessage(`Loaded ${data.available_days} of ${data.requested_days} requested days.`);
          return;
        }
        if (status.state === 'failed') {
          throw new Error(status.error || status.message || 'Rainfall import failed.');
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
      throw new Error('Import is still running. Check again in a moment.');
    } catch (err: any) {
      setError(err.message || 'Could not import this date range.');
      setJobMessage(null);
    } finally {
      setLoading(false);
    }
  };

  const chartData = (summary?.days || []).map((day) => ({
    ...day,
    label: day.date_utc.slice(5),
  }));
  const validRange = isValidRange(startDate, endDate);

  return (
    <section className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 grid place-items-center shrink-0">
            <CloudRain className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-1.5">
              Daily Rainfall History (5 km Satellite + Gauge)
              <InfoTip text="UCSB CHIRPS v3.0 combines 5.6 km satellite estimates with weather stations to track heavy monsoon rainfall." />
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {region?.label || 'Selected site'} · Daily rainfall near this site.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-0.5 text-[10px] font-bold text-slate-500">
            From
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
            />
          </label>
          <label className="grid gap-0.5 text-[10px] font-bold text-slate-500">
            To
            <input
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
            />
          </label>
          <button
            type="button"
            onClick={loadPeriod}
            disabled={!region || !validRange || loading}
            className="h-8 px-3 rounded-lg bg-sky-700 text-white text-xs font-bold hover:bg-sky-800 disabled:opacity-45 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Update Chart
          </button>
        </div>
      </div>

      {summary && summary.available_days > 0 ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-sky-800">Days Loaded</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.available_days} <span className="text-xs font-semibold text-slate-500">/ {summary.requested_days}</span>
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-sky-800">Total Rain</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.center_total_mm != null ? `${summary.center_total_mm.toFixed(1)} mm` : 'Partial'}
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-sky-800">Daily Average</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.neighborhood_mean_mm_day != null ? `${summary.neighborhood_mean_mm_day.toFixed(1)} mm/d` : '—'}
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-sky-800">Data Coverage</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">{summary.coverage_percent}%</div>
            </div>
          </div>

          {chartData.length > 0 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 14, left: -12, bottom: 4 }}>
                  <defs>
                    <linearGradient id="chirpsRainFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0284c7" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#0284c7" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" interval={Math.max(0, Math.floor(chartData.length / 7) - 1)} tick={{ fontSize: 10 }} />
                  <YAxis unit=" mm" width={48} tick={{ fontSize: 10 }} />
                  <Tooltip
                    labelFormatter={(_, items) => items?.[0]?.payload?.date_utc || ''}
                    formatter={(value: any) => [value == null ? 'No data' : `${Number(value).toFixed(2)} mm/day`, 'Daily rainfall']}
                  />
                  <Area type="monotone" dataKey="neighborhood_mean_mm_day" name="Daily rainfall" stroke="#0284c7" strokeWidth={2} fill="url(#chirpsRainFill)" connectNulls={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              No rainfall records cached for this date range yet.
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
          {loading ? 'Loading rainfall history…' : 'No rainfall data is cached for this date range yet.'}
        </div>
      )}

      {(jobMessage || error) && (
        <div className={`text-xs px-3 py-2 rounded-lg border ${error ? 'bg-red-50 border-red-200 text-red-800' : 'bg-slate-50 border-slate-200 text-slate-700'}`} role="status">
          {error || jobMessage}
        </div>
      )}

      {/* Collapsible Admin Import & Data Source Notes */}
      <details className="group border-t border-slate-100 pt-3">
        <summary className="cursor-pointer list-none flex items-center justify-between text-xs font-semibold text-slate-500 hover:text-slate-800 select-none">
          <span>Admin: Import more dates &amp; data source notes</span>
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-3">
          <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-3.5 space-y-2">
            <div className="text-xs font-bold text-slate-800">Fetch additional CHIRPS v3 dates (up to 366 days)</div>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={adminToken}
                onChange={(event) => setAdminToken(event.target.value)}
                autoComplete="off"
                placeholder="Admin token"
                className="h-8 min-w-[190px] flex-1 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
              <button
                type="button"
                onClick={importPeriod}
                disabled={!region || !adminToken.trim() || !validRange || loading}
                className="h-8 px-3 rounded-lg bg-sky-700 text-white text-xs font-bold hover:bg-sky-800 disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> {loading ? 'Importing…' : 'Import dates'}
              </button>
            </div>
          </div>

          {summary && (
            <div className="text-[11px] leading-relaxed text-slate-500 space-y-1">
              <p>{summary.notice}</p>
              <p>
                {summary.attribution}{' '}
                <a href={summary.license_url} target="_blank" rel="noreferrer" className="underline hover:text-slate-700">
                  CC BY 4.0 license
                </a>{' '}
                ·{' '}
                <a
                  href={summary.dataset_url || 'https://developers.google.com/earth-engine/datasets/catalog/UCSB-CHC_CHIRPS_V3_DAILY_RNL'}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-slate-700"
                >
                  Dataset page ↗
                </a>
              </p>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
