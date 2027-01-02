import { useEffect, useMemo, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronDown, CloudRain, Download, RefreshCw } from 'lucide-react';
import { api } from '../../api/client';
import { useCan } from '../../utils/session';
import { localise } from '../../i18n/localise';
import { errorText } from '../../utils/errors';
import type { RegionItem } from '../../types/canalwatch';
import { useSimple } from '../../utils/viewMode';
import { ListenButton } from '../common/ListenButton';
import { InfoTip } from '../common/InfoTip';
import { ChartTable } from '../common/ChartTable';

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

export function ChirpsRainfallCard({ region, lang = 'en' }: { region: RegionItem | null; lang?: 'en' | 'bn' }) {
  const tt = (en: string, b: string) => (lang === 'bn' ? b : en);
  const initialRange = useMemo(defaultImportRange, []);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const canReview = useCan('upazila_reviewer');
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
    setSummary(null);
    setError(null);
    setJobMessage(null);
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
    const rid = region.id;
    const shown = () => regionIdRef.current === rid;
    try {
      const data = await api.getChirpsRainfall(rid, startDate, endDate);
      if (shown()) setSummary(data);
    } catch (err: any) {
      if (shown()) setError(err.message || 'Could not load this date range.');
    } finally {
      if (shown()) setLoading(false);
    }
  };

  // the place currently shown: an import that finishes after a switch must not fill this card
  const regionIdRef = useRef<string | undefined>(region?.id);
  regionIdRef.current = region?.id;
  useEffect(() => () => { regionIdRef.current = undefined; }, []);

  const importPeriod = async () => {
    if (!region || !isValidRange(startDate, endDate)) return;
    setLoading(true);
    setError(null);
    setJobMessage('Starting rainfall import…');
    try {
      const rid = region.id;
      const job = await api.startChirpsRainfallImport(rid, startDate, endDate);
      for (let attempt = 0; attempt < 900; attempt += 1) {
        if (regionIdRef.current !== rid) return;  // place changed or card closed: stop polling
        const status = await api.getJobStatus(job.job_id);
        setJobMessage(`${status.message || 'Loading rainfall data…'}${status.progress != null ? ` (${status.progress}%)` : ''}`);
        if (status.state === 'complete') {
          const data = await api.getChirpsRainfall(rid, startDate, endDate);
          if (regionIdRef.current !== rid) return;
          setSummary(data);
          setJobMessage(`Loaded ${data.available_days} of ${data.requested_days} requested days.`);
          return;
        }
        if (status.state === 'failed') {
          throw new Error(errorText(status.error || status.message || 'Rainfall import failed.'));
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
  const simple = useSimple();

  return (
    <section className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 grid place-items-center shrink-0">
            <CloudRain className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
              {lang === 'bn' ? 'প্রতিদিনের বৃষ্টি (স্যাটেলাইট ও বৃষ্টিমাপক)' : 'Rain each day (satellite and rain gauges)'}
              <InfoTip text={simple ? tt('Daily rain measured from space and checked against rain gauges on the ground.', 'মহাকাশ থেকে মাপা দৈনিক বৃষ্টি, মাটির বৃষ্টিমাপক দিয়ে মেলানো।') : tt('Daily rain measured from space and checked against rain gauges (CHIRPS v3, about 5 km detail).', 'মহাকাশ থেকে মাপা দৈনিক বৃষ্টি, বৃষ্টিমাপক দিয়ে মেলানো (CHIRPS v3, প্রায় ৫ কিমি)।')} />
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {region?.label || tt('Selected site', 'বাছাই করা এলাকা')} · {tt('Daily rainfall near this site.', 'এই এলাকার কাছের দৈনিক বৃষ্টি।')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-0.5 text-2xs font-bold text-slate-500">
            {tt('From', 'থেকে')}
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
            />
          </label>
          <label className="grid gap-0.5 text-2xs font-bold text-slate-500">
            {tt('To', 'পর্যন্ত')}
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
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> {tt('Update chart', 'চার্ট হালনাগাদ')}
          </button>
        </div>
      </div>

      {summary && summary.available_days > 0 ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-2xs font-bold text-sky-800">{tt('Days with data', 'তথ্যসহ দিন')}</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.available_days} <span className="text-xs font-semibold text-slate-600">/ {summary.requested_days}</span>
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-2xs font-bold text-sky-800">{tt('Total rain', 'মোট বৃষ্টি')}</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.center_total_mm != null ? `${summary.center_total_mm.toFixed(1)} mm` : tt('Partial', 'আংশিক')}
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-2xs font-bold text-sky-800">{tt('Daily average', 'দৈনিক গড়')}</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.neighborhood_mean_mm_day != null ? `${summary.neighborhood_mean_mm_day.toFixed(1)} mm/d` : '—'}
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/60 border border-sky-200/70 p-3">
              <div className="text-2xs font-bold text-sky-800">{tt('Days covered', 'দিনের তথ্য আছে')}</div>
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 tabular-nums">{summary.coverage_percent}%</div>
            </div>
          </div>
          <ListenButton
            lang={lang === 'bn' ? 'bn' : 'en'}
            about={tt('rain', 'বৃষ্টি')}
            text={tt(`Rain from ${startDate} to ${endDate}. ${summary.center_total_mm != null ? `Total: ${summary.center_total_mm.toFixed(0)} millimetres. ` : 'Some days are missing. '}${summary.neighborhood_mean_mm_day != null ? `On average ${summary.neighborhood_mean_mm_day.toFixed(1)} millimetres a day.` : ''}`,
              `${startDate} থেকে ${endDate} পর্যন্ত বৃষ্টি। ${summary.center_total_mm != null ? `মোট ${summary.center_total_mm.toFixed(0)} মিলিমিটার। ` : 'কিছু দিনের তথ্য নেই। '}${summary.neighborhood_mean_mm_day != null ? `গড়ে দিনে ${summary.neighborhood_mean_mm_day.toFixed(1)} মিলিমিটার।` : ''}`)}
          />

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
                  <XAxis dataKey="label" interval={Math.max(0, Math.floor(chartData.length / 7) - 1)} tickFormatter={localise} tick={{ fontSize: '0.875rem' }} />
                  <YAxis tickFormatter={(v) => String(localise(`${v} mm`))} width={56} tick={{ fontSize: '0.875rem' }} />
                  <Tooltip
                    labelFormatter={(_, items) => localise(items?.[0]?.payload?.date_utc || '')}
                    formatter={(value: any) => [localise(value == null ? 'No data' : `${Number(value).toFixed(2)} mm/day`), localise('Daily rainfall')]}
                  />
                  <Area type="monotone" dataKey="neighborhood_mean_mm_day" name="Daily rainfall" stroke="#0284c7" strokeWidth={2} fill="url(#chirpsRainFill)" connectNulls={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : null}
          {chartData.length > 0 ? (
            <ChartTable
              lang={lang}
              caption={lang === 'bn' ? 'দিনভিত্তিক বৃষ্টি' : 'Rain by day'}
              columns={[
                { key: 'date_utc', label: lang === 'bn' ? 'তারিখ' : 'Date' },
                { key: 'neighborhood_mean_mm_day', label: lang === 'bn' ? 'বৃষ্টি (মিমি)' : 'Rain (mm)' },
              ]}
              rows={chartData}
            />
          ) : (
            <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              {tt('No rainfall records cached for this date range yet.', 'এই সময়ের বৃষ্টির তথ্য এখনো রাখা নেই।')}
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
          {loading ? tt('Loading rainfall history…', 'বৃষ্টির ইতিহাস আনা হচ্ছে…') : tt('No rainfall data is cached for this date range yet.', 'এই সময়ের বৃষ্টির তথ্য এখনো রাখা নেই।')}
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
          <span>{canReview ? tt('Import more dates & data source notes', 'আরও তারিখ আনুন ও তথ্যসূত্র') : tt('Data source notes', 'তথ্যসূত্র')}</span>
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-3">
          {canReview && <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-3.5 space-y-2">
            <div className="text-xs font-bold text-slate-800">Load more rain history (up to one year)</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={importPeriod}
                disabled={!region || !validRange || loading}
                className="h-8 px-3 rounded-lg bg-sky-700 text-white text-xs font-bold hover:bg-sky-800 disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> {loading ? 'Importing…' : 'Import dates'}
              </button>
            </div>
          </div>}

          {summary && (
            <div className="text-xs leading-relaxed text-slate-500 space-y-1">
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
