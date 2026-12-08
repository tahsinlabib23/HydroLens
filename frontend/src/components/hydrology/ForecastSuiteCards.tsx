import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Droplets, Layers, MapPin, Waves } from 'lucide-react';
import { api } from '../../api/client';
import type { ModuleId, RegionItem } from '../../types/canalwatch';
import { InfoTip } from '../common/InfoTip';

interface ForecastSuiteCardsProps {
  region: RegionItem | null;
  activeModule: ModuleId;
}

function tierBadge(tier?: string) {
  const t = String(tier || 'normal').toLowerCase();
  if (t === 'severe' || t === 'critical' || t === 'extreme') return 'bg-red-600 text-white';
  if (t === 'warning' || t === 'high' || t === 'major') return 'bg-amber-500 text-white';
  if (t === 'watch' || t === 'moderate' || t === 'bankfull') return 'bg-sky-600 text-white';
  if (t === 'unknown') return 'bg-slate-200 text-slate-700';
  return 'bg-emerald-100 text-emerald-800';
}

function barColor(score: number) {
  if (score >= 75) return 'bg-red-600';
  if (score >= 50) return 'bg-amber-500';
  if (score >= 28) return 'bg-sky-500';
  return 'bg-emerald-500';
}

const floodScoreLabels: Record<string, string> = {
  normal: 'Low',
  watch: 'Moderate',
  warning: 'High',
  severe: 'Very high',
};

export function ForecastSuiteCards({ region, activeModule }: ForecastSuiteCardsProps) {
  const [flood, setFlood] = useState<any>(null);
  const [floodLoading, setFloodLoading] = useState(false);
  const [canal, setCanal] = useState<any>(null);
  const [canalLoading, setCanalLoading] = useState(false);
  const [erosion2d, setErosion2d] = useState<any>(null);
  const [erosionLoading, setErosionLoading] = useState(false);

  useEffect(() => {
    if (!region) return;
    let cancelled = false;
    setFloodLoading(true);
    setCanalLoading(true);
    setErosionLoading(true);

    api.getFloodForecast(region.id)
      .then((d) => { if (!cancelled) setFlood(d); })
      .catch(() => { if (!cancelled) setFlood(null); })
      .finally(() => { if (!cancelled) setFloodLoading(false); });

    api.getCanalFillForecast(region.id)
      .then((d) => { if (!cancelled) setCanal(d); })
      .catch(() => { if (!cancelled) setCanal(null); })
      .finally(() => { if (!cancelled) setCanalLoading(false); });

    api.getErosion2D(region.id)
      .then((d) => { if (!cancelled) setErosion2d(d); })
      .catch(() => { if (!cancelled) setErosion2d(null); })
      .finally(() => { if (!cancelled) setErosionLoading(false); });

    return () => { cancelled = true; };
  }, [region?.id]);

  const floodSeries = (flood?.daily_series || []).map((d: any) => ({
    day: String(d.date || '').slice(5),
    median: d.discharge_median_m3s ?? 0,
    p75: d.discharge_p75_m3s ?? d.discharge_median_m3s ?? 0,
    risk: d.risk_score ?? 0,
  }));

  const isCanalPrimary = activeModule === 'canalwatch';

  return (
    <div className="space-y-5">
      {/* 1. 14-Day Flood Risk Forecast Card */}
      <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 grid place-items-center shrink-0">
              <Waves className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                14-Day Flood Risk Forecast
                <InfoTip text="Snaps to the highest-flow GloFAS main river channel near this site, blends upstream catchment rain, soil saturation (API), JRC flood frequency, and OSM residents/buildings." />
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Main-channel river flow + upstream catchment rain + soil saturation for <strong>{region?.label || 'this area'}</strong>.
              </p>
              <p className="text-xs text-slate-700 mt-1">
                Experimental flood estimate. See{' '}
                <a href="/forecast-skill" className="font-bold underline">Jamuna forecast evidence</a>
                {' '}or the <a href="https://ffwc.gov.bd/" className="font-bold underline">official FFWC warnings</a>.
              </p>
            </div>
          </div>

          {flood?.status === 'available' && (
            <div className="flex flex-wrap items-center gap-2">
              {flood.snapped_channel_coordinate?.snapped_from_center && (
                <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                  Main-Channel Snapped
                </span>
              )}
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold uppercase ${tierBadge(flood.peak_risk_tier)}`}>
                {floodScoreLabels[flood.peak_risk_tier] || 'Model score'} ·{' '}
                {flood.model_mode === 'glofas_rp2_exceedance_v4'
                  ? `${Math.round(flood.peak_risk_score)}% chance of 2-yr flood`
                  : `${Math.round(flood.peak_risk_score)}/100`}
              </span>
              {flood.statistical_outlook?.status === 'available' && (
                <span
                  className="px-2 py-0.5 rounded-full bg-slate-50 text-slate-700 border border-slate-200 text-[10px] font-bold"
                  title={flood.statistical_outlook.notice}
                >
                  Statistical outlook · 1d {Math.round(100 * flood.statistical_outlook.exceedance_probability['1d'])}% ·
                  3d {Math.round(100 * flood.statistical_outlook.exceedance_probability['3d'])}% ·
                  7d {Math.round(100 * flood.statistical_outlook.exceedance_probability['7d'])}%
                </span>
              )}
              {flood.statistical_outlook?.status === 'available' && flood.statistical_outlook?.forecast_rain_mm && (
                <span
                  className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold"
                  title={Object.entries(flood.statistical_outlook.forecast_rain_mm)
                    .map(([k, v]: [string, any]) => `${k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}: 7d ${v?.['7d'] ?? '—'} mm`)
                    .join(' · ')}
                >
                  NE Flash-Flood Rain
                </span>
              )}
            </div>
          )}
        </div>

        {floodLoading ? (
          <div className="h-24 rounded-xl bg-slate-50 animate-pulse grid place-items-center text-xs text-slate-500">
            Loading 14-day GloFAS ensemble &amp; upstream catchment forecast…
          </div>
        ) : flood?.status === 'available' ? (
          <>
            <div className="p-3 rounded-xl bg-sky-50/60 border border-sky-200/80 text-xs text-slate-800 leading-relaxed">
              {flood.plain_summary}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-[10px] font-bold uppercase text-slate-500">Main River Flow (14d)</div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {flood.peak_discharge_m3s != null ? `${Number(flood.peak_discharge_m3s).toLocaleString()} m³/s` : '—'}
                </div>
                <div className="text-[10px] text-slate-500 capitalize">
                  {flood.discharge_trend || 'steady'} · {flood.peak_discharge_date?.slice(5)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-[10px] font-bold uppercase text-slate-500">Local + Upstream Rain</div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {flood.rain_7d_forecast_mm ?? 0} mm · Up {flood.upstream_7d_rain_mm ?? '—'} mm
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {flood.upstream_station_name || `Soil API ${flood.soil_saturation_api_mm ?? 0} mm`}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-[10px] font-bold uppercase text-slate-500">
                  {flood.historical_thresholds?.rp2_m3s != null
                    ? `${flood.historical_thresholds?.years_count || 28}-Yr Bankfull (2-Yr)`
                    : 'Model Flow (95th Percentile)'}
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {flood.historical_thresholds?.rp2_m3s != null
                    ? `${Number(flood.historical_thresholds.rp2_m3s).toLocaleString()} m³/s`
                    : flood.historical_thresholds?.q95_m3s != null
                      ? `${Number(flood.historical_thresholds.q95_m3s).toLocaleString()} m³/s`
                      : '—'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {flood.historical_thresholds?.q95_m3s != null
                    ? `Q95: ${Number(flood.historical_thresholds.q95_m3s).toLocaleString()} m³/s · JRC ${flood.jrc_water_occurrence_pct ?? 0}%`
                    : `JRC water freq: ${flood.jrc_water_occurrence_pct ?? 0}%`}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-[10px] font-bold uppercase text-slate-500">Exposed in Zone</div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  ~{(flood.exposure?.estimated_residents ?? 0).toLocaleString()} people
                </div>
                <div className="text-[10px] text-slate-500">
                  {(flood.exposure?.buildings ?? 0).toLocaleString()} buildings · {flood.exposure?.schools ?? 0} schools
                </div>
              </div>
            </div>

            {flood.statistical_outlook?.status === 'available' && flood.statistical_outlook?.forecast_rain_mm && (
              <div className="px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200/80 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">Northeast Flash-Flood Hill Rain (7d forecast):</span>
                <span className="font-mono text-[11px]">
                  {Object.entries(flood.statistical_outlook.forecast_rain_mm)
                    .map(([name, sums]: [string, any]) => {
                      const label = name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                      return `${label} ${sums?.['7d'] ?? '—'} mm (3d: ${sums?.['3d'] ?? '—'} mm)`;
                    })
                    .join(' · ')}
                </span>
              </div>
            )}

            {(flood.historical_thresholds?.rp2_m3s != null || flood.nearest_bwdb_station) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {flood.historical_thresholds?.rp2_m3s != null && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        {flood.historical_thresholds.source || '28-Yr Flood Return Periods'}
                      </span>
                      {flood.return_period_assessment?.label && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${tierBadge(flood.return_period_assessment.category)}`}>
                          {flood.return_period_assessment.label}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-[10px] text-slate-500">2-yr</div>
                        <div className="font-bold text-slate-900">
                          {Number(flood.historical_thresholds.rp2_m3s).toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-[10px] text-slate-500">5-yr</div>
                        <div className="font-bold text-slate-900">
                          {flood.historical_thresholds.rp5_m3s != null
                            ? Number(flood.historical_thresholds.rp5_m3s).toLocaleString()
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-[10px] text-slate-500">10-yr</div>
                        <div className="font-bold text-slate-900">
                          {flood.historical_thresholds.rp10_m3s != null
                            ? Number(flood.historical_thresholds.rp10_m3s).toLocaleString()
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-[10px] text-slate-500">20-yr</div>
                        <div className="font-bold text-slate-900">
                          {flood.historical_thresholds.rp20_m3s != null
                            ? Number(flood.historical_thresholds.rp20_m3s).toLocaleString()
                            : '—'}
                        </div>
                      </div>
                    </div>
                    {flood.historical_thresholds.historical_peak_m3s != null && (
                      <div className="text-[10px] text-slate-500">
                        Record peak ({flood.historical_thresholds.historical_peak_year}):{' '}
                        <strong className="text-slate-700">
                          {Number(flood.historical_thresholds.historical_peak_m3s).toLocaleString()} m³/s
                        </strong>
                        {flood.return_period_assessment?.peak_vs_rp2_pct != null
                          ? ` · 14d forecast peak is ${flood.return_period_assessment.peak_vs_rp2_pct}% of 2-yr flood`
                          : ''}
                      </div>
                    )}
                  </div>
                )}

                {flood.nearest_bwdb_station && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        Nearest BWDB Benchmark Gauge
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-700">
                        {flood.nearest_bwdb_station.station_id} · {flood.nearest_bwdb_station.distance_km} km
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 text-xs">
                      {flood.nearest_bwdb_station.station_name}
                      <span className="font-normal text-slate-500"> · {flood.nearest_bwdb_station.basin}</span>
                    </div>
                    <div className="text-[11px] text-slate-700">
                      Danger Level: <strong>{flood.nearest_bwdb_station.danger_level_m_pwd} mPWD</strong>
                      {' · '}
                      Record High: <strong>{flood.nearest_bwdb_station.recorded_highest_level_m_pwd} mPWD</strong>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 pt-0.5">
                      <span>
                        Static BWDB benchmark ·{' '}
                        <a
                          href={flood.emergency_hotlines?.ffwc_portal || 'https://ffwc.gov.bd/'}
                          target="_blank"
                          rel="noreferrer"
                          className="font-bold underline text-sky-700"
                        >
                          Live water level on FFWC
                        </a>
                      </span>
                      <span className="font-semibold text-slate-700">
                        Emergency {flood.emergency_hotlines?.national_emergency || '999'} · Disaster IVR {flood.emergency_hotlines?.disaster_early_warning_ivr || '1090'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {flood.danger_level_outlook && (() => {
              const dl = flood.danger_level_outlook;
              const above = (dl.days_likely_above ?? 0) > 0;
              const pct = dl.peak_exceedance_probability != null ? Math.round(dl.peak_exceedance_probability * 100) : null;
              return (
                <div className={`p-3 rounded-xl border text-xs space-y-1.5 ${above ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200/70'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[10px] font-bold uppercase text-slate-500">FFWC Danger-Level Outlook</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${above ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                      {above ? `Likely above on ${dl.days_likely_above} of 14 days` : 'Not expected to reach'}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900">
                    {dl.station_name}
                    <span className="font-normal text-slate-500"> · danger level {dl.danger_level_m_pwd} mPWD</span>
                  </div>
                  <div className="text-[11px] text-slate-700">
                    Danger level ≈ <strong>{Number(dl.threshold_m3s).toLocaleString()} m³/s</strong> ({dl.multiple_of_rp2} × 2-yr flood)
                    {above && dl.first_day_likely_above ? <> · first day <strong>{dl.first_day_likely_above}</strong></> : null}
                    {pct != null ? <> · peak chance <strong>{pct}%</strong></> : null}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Discharge equivalent of the FFWC danger level, fitted on {dl.years_tested} years of FFWC annual reports
                    {dl.fit_basis ? ` (${dl.fit_basis})` : ''}. Screening only; check FFWC for official warnings.
                  </div>
                </div>
              );
            })()}

            {floodSeries.length > 0 && (
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={floodSeries} margin={{ top: 6, right: 14, left: -8, bottom: 2 }}>
                    <defs>
                      <linearGradient id="glofasBand" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0284c7" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#0284c7" stopOpacity={0.04} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip
                      formatter={(val: any, name: any) => [
                        `${Number(val).toLocaleString()} ${name === 'risk' ? (flood?.model_mode === 'glofas_rp2_exceedance_v4' ? '% chance of 2-yr flood' : '/100') : 'm³/s'}`,
                        name === 'median' ? 'Median Flow' : name === 'p75' ? '75th % High Flow' : 'Flood Risk',
                      ]}
                    />
                    <Area type="monotone" dataKey="p75" stroke="#7dd3fc" strokeWidth={1.2} fill="url(#glofasBand)" />
                    <Area type="monotone" dataKey="median" stroke="#0369a1" strokeWidth={2.2} fill="none" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            {(flood.daily_series || []).some((d: any) => d.forecast_confidence === 'low') && (
              <div className="text-[10px] text-slate-500">
                Forecast confidence: days 1–7 higher, 8–11 moderate, 12–14 low (GloFAS skill near chance beyond day 11 in a Jamuna reforecast check).
              </div>
            )}
          </>
        ) : (
          <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200/70">
            {flood?.notice || 'Live flood discharge feed unavailable right now.'}
          </div>
        )}
      </div>

      {/* 2. Automatic 2D Riverbank Erosion Map Card (when river scans / masks exist) */}
      {(erosionLoading || erosion2d?.status === 'available') && (
        <div className={`bg-white border rounded-2xl p-5 shadow-sm space-y-3 ${!isCanalPrimary ? 'border-char-500/35 ring-1 ring-char-500/10' : 'border-emerald-950/10'}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-char-700 grid place-items-center shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                  Automatic 2D Riverbank Erosion &amp; Bend Risk
                  <InfoTip text="Automatically finds where land eroded into river across the whole area (no manual line drawing required) and counts OSM buildings & people behind the top 5 fastest-cutting bends." />
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {erosion2d?.source_basis || 'Comparing multi-year 10 m river bank contours'}
                  {erosion2d?.period ? ` · ${erosion2d.period[0]} → ${erosion2d.period[1]} (${erosion2d.span_years} yrs)` : ''}
                </p>
              </div>
            </div>
            {erosion2d?.status === 'available' && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2.5 py-0.5 rounded-full bg-red-50 text-red-800 border border-red-200 font-bold">
                  Eroded: {erosion2d.total_eroded_ha} ha
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                  New Char: {erosion2d.total_accreted_ha} ha
                </span>
              </div>
            )}
          </div>

          {erosionLoading ? (
            <div className="h-16 rounded-xl bg-slate-50 animate-pulse grid place-items-center text-xs text-slate-500">
              Scanning 2D riverbank contours &amp; exposed settlements…
            </div>
          ) : (
            <>
              <div className="p-3 rounded-xl bg-orange-50/60 border border-orange-200/80 text-xs text-slate-800">
                {erosion2d.plain_summary}
              </div>
              {erosion2d.top_cutting_bends?.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {erosion2d.top_cutting_bends.map((b: any) => (
                    <div key={`${b.rank}-${b.lat}-${b.lon}`} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">Bend #{b.rank} · ~{b.retreat_rate_m_yr} m/yr</span>
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-[10px]">
                          -{b.eroded_ha} ha
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-700">
                        Behind bank: <strong>{b.buildings_at_risk}</strong> bldgs · ~<strong>{b.residents_at_risk}</strong> residents
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {b.lat}°N, {b.lon}°E · {b.schools_at_risk} school(s)
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 3. Canal Filling & Vegetation Choking Prediction Card */}
      <div className={`bg-white border rounded-2xl p-5 shadow-sm space-y-4 ${isCanalPrimary ? 'border-canal-500/35 ring-1 ring-canal-500/10' : 'border-emerald-950/10'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-800 grid place-items-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                Canal Filling &amp; Choking Predictor (6–12 Months)
                <InfoTip text="Masks analysis strictly to OSM 80 m mapped canal corridors, combines 2018–2026 trends + trained CanalFillMLP ML probabilities + U-Net v4 + OSM urban pressure." />
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Forecasts corridor narrowing rate &amp; identifies highest-risk canal encroachment spots.
              </p>
            </div>
          </div>

          {canal?.status === 'available' && (
            <div className="flex flex-wrap items-center gap-2">
              {canal.osm_corridor_masked && (
                <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold">
                  OSM 80m Corridor Masked
                </span>
              )}
              {canal.ml_honest_evaluation?.leave_one_pilot_out?.mlp?.auc != null && (
                <span
                  className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-800 border border-violet-200 text-[10px] font-bold"
                  title="Held-out test on canal sites the model never trained on. Labels are threshold rules, not field-checked encroachment."
                >
                  ML AUC {Number(canal.ml_honest_evaluation.leave_one_pilot_out.mlp.auc).toFixed(2)} on unseen sites
                </span>
              )}
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold uppercase ${tierBadge(canal.overall_risk_tier)}`}>
                {canal.overall_risk_tier} · {Math.round(canal.overall_risk_score)}/100
              </span>
            </div>
          )}
        </div>

        {canalLoading ? (
          <div className="h-24 rounded-xl bg-slate-50 animate-pulse grid place-items-center text-xs text-slate-500">
            Calculating canal filling &amp; vegetation choking forecast…
          </div>
        ) : canal?.status === 'available' ? (
          <>
            <div className="p-3 rounded-xl bg-teal-50/60 border border-teal-200/80 text-xs text-slate-800 leading-relaxed">
              {canal.plain_summary}
            </div>

            {(canal.narrowing_rate_basis || canal.change_signal_source) && (
              <div className="text-[11px] text-slate-600 space-y-0.5">
                {canal.narrowing_rate_basis && (
                  <div>
                    <strong>Narrowing rate:</strong> {canal.narrowing_rate_ha_yr != null ? `${canal.narrowing_rate_ha_yr} ha/yr · ` : ''}
                    {canal.narrowing_rate_basis}
                  </div>
                )}
                {canal.change_signal_source && (
                  <div>
                    <strong>Fill and choke evidence:</strong> {canal.change_signal_source}
                    {canal.short_interval_pairs_excluded_from_rate
                      ? ` · ${canal.short_interval_pairs_excluded_from_rate} short-interval screen(s) not used for rates`
                      : ''}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    Illegal Earth / Concrete Filling Risk
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${tierBadge(canal.earth_fill_risk_tier)}`}>
                    {Math.round(canal.earth_fill_risk_score)}/100
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${barColor(canal.earth_fill_risk_score)}`} style={{ width: `${Math.min(100, canal.earth_fill_risk_score)}%` }} />
                </div>
                <div className="text-[11px] text-slate-500">
                  Corridor fill: <strong>{canal.drivers?.latest_bare_fill_ha ?? 0} ha</strong>
                  {canal.ml_fill_prob_pct != null
                    ? ` · ML chance of fill within ~12 months of the ${canal.latest_scan_date} scan: ${canal.ml_fill_prob_pct}%${canal.ml_probabilities_calibrated ? ' (calibrated)' : ''}`
                    : ''}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 inline-flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-emerald-700" />
                    Vegetation / Hyacinth Choking Risk
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${tierBadge(canal.vegetation_choking_risk_tier)}`}>
                    {Math.round(canal.vegetation_choking_risk_score)}/100
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${barColor(canal.vegetation_choking_risk_score)}`} style={{ width: `${Math.min(100, canal.vegetation_choking_risk_score)}%` }} />
                </div>
                <div className="text-[11px] text-slate-500">
                  Corridor veg: <strong>{canal.drivers?.latest_vegetation_blockage_ha ?? 0} ha</strong>
                  {canal.ml_choke_prob_pct != null
                    ? ` · ML chance of choking within ~12 months of the ${canal.latest_scan_date} scan: ${canal.ml_choke_prob_pct}%${canal.ml_probabilities_calibrated ? ' (calibrated)' : ''}`
                    : ''}
                </div>
              </div>
            </div>

            {canal.projections?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                {canal.projections.map((p: any) => (
                  <div key={p.horizon} className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200/70">
                    <div className="text-[10px] font-bold uppercase text-emerald-800">{p.label}</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      -{Number(p.projected_loss_ha).toFixed(2)} ha
                    </div>
                    <div className="text-[10px] text-slate-600">
                      ~{p.projected_loss_katha} katha ({p.band_ha?.[0]}–{p.band_ha?.[1]} ha)
                    </div>
                  </div>
                ))}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="text-[10px] font-bold uppercase text-slate-600">Time to 25% Loss</div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {canal.estimated_years_to_25pct_loss != null ? `${canal.estimated_years_to_25pct_loss} yrs` : 'Slow / Stable'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {canal.multiyr_sentinel2_dates ? `${canal.multiyr_sentinel2_dates} S2 (${canal.multiyr_sentinel2_span})` : `${canal.analyses_used} scan(s)`}
                  </div>
                </div>
              </div>
            )}

            {canal.top_hotspots?.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Top Priority Canal Inspection Spots
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {canal.top_hotspots.slice(0, 4).map((hs: any) => (
                    <div key={`${hs.rank}-${hs.lat}-${hs.lon}`} className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                      <div>
                        <span className="font-bold text-slate-900">#{hs.rank} </span>
                        <span className="text-slate-700">
                          {hs.threat_type === 'earth_or_built_fill'
                            ? 'Earth / Built Fill'
                            : hs.threat_type === 'vegetation_choking'
                              ? 'Veg Choking'
                              : 'Water Loss'}
                        </span>
                        {hs.lat != null && hs.lon != null && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            {hs.lat}°N, {hs.lon}°E · {hs.area_katha} katha
                          </div>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${tierBadge(hs.risk_score >= 70 ? 'critical' : hs.risk_score >= 45 ? 'high' : 'moderate')}`}>
                        {Math.round(hs.risk_score)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200/70">
            {canal?.notice || 'Run a satellite scan to generate canal filling & choking risk predictions.'}
          </div>
        )}
      </div>
    </div>
  );
}
