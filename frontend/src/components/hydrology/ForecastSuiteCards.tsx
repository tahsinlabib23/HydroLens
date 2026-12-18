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
import { ChartTable } from '../common/ChartTable';

interface ForecastSuiteCardsProps {
  region: RegionItem | null;
  activeModule: ModuleId;
  lang?: 'en' | 'bn';
}

const TIER_BN: Record<string, string> = {
  normal: 'কম', low: 'কম', watch: 'মাঝারি', moderate: 'মাঝারি', warning: 'উচ্চ', high: 'উচ্চ', severe: 'খুব উচ্চ', critical: 'খুব উচ্চ',
};

/** In Bangla mode, English-only server text folds away (the Bangla line above it gives the gist). */
function EnDetail({ bn, className, children }: { bn: boolean; className: string; children: React.ReactNode }) {
  if (!bn) return <div className={className}>{children}</div>;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-semibold text-slate-600 w-fit" lang="bn">ইংরেজিতে পুরো ব্যাখ্যা</summary>
      <div lang="en" className={`mt-1 ${className}`}>{children}</div>
    </details>
  );
}

/** One Bangla line per card that says, in plain words, whether a result is available. */
function BnStatus({ children }: { children: React.ReactNode }) {
  return (
    <p lang="bn" className="text-sm font-semibold text-ink bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
      {children}
    </p>
  );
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

export function ForecastSuiteCards({ region, activeModule, lang = 'en' }: ForecastSuiteCardsProps) {
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);
  // English-only detail blocks are marked so screen readers switch voice in Bangla mode
  const enOnly = bn ? 'en' : undefined;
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
      {/* 1. River flood-level outlook, next 14 days */}
      <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 grid place-items-center shrink-0">
              <Waves className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
                {tt('Will the river reach its flood level? (next 14 days)', 'নদী কি বিপদসীমায় পৌঁছাবে? (আগামী ১৪ দিন)')}
                <InfoTip text={tt('Uses the forecast flow of the nearest big river, rain falling upstream, how wet the soil already is, how often this place flooded before, and the homes nearby. (Sources: GloFAS, JRC, OpenStreetMap.)', 'কাছের বড় নদীর প্রবাহের পূর্বাভাস, উজানের বৃষ্টি, মাটি কতটা ভেজা, এখানে আগে কত বার বন্যা হয়েছে এবং আশেপাশের ঘরবাড়ি দেখে হিসাব করা হয়। (উৎস: GloFAS, JRC, ওপেনস্ট্রিটম্যাপ)')} />
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {tt('Based on how much water the main river carries, rain upstream and how wet the soil is near', 'মূল নদীতে কত পানি, উজানের বৃষ্টি ও মাটি কতটা ভেজা তার ভিত্তিতে, এলাকা:')} <strong>{region?.label || tt('this area', 'এই এলাকা')}</strong>.
              </p>
              <p className="text-xs text-slate-700 mt-1">
                {tt('This is about the river level, not which land goes under water: fields and homes can flood days after the river peaks, or not at all behind embankments. Experimental; see',
                  'এটি নদীর পানির উচ্চতা নিয়ে, কোন জমি ডুববে তা নয়: নদীর পানি সর্বোচ্চ হওয়ার কয়েক দিন পরে মাঠ ও ঘর ডুবতে পারে, আবার বাঁধের ভেতরে নাও ডুবতে পারে। পরীক্ষামূলক; দেখুন')}{' '}
                <a href="/forecast-skill" className="font-bold underline">{tt('Jamuna forecast evidence', 'যমুনার পূর্বাভাসের প্রমাণ')}</a>
                {' '}{tt('or the', 'অথবা')} <a href="https://ffwc.gov.bd/" className="font-bold underline">{tt('official FFWC warnings', 'বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্রের সরকারি সতর্কবার্তা')}</a>.
              </p>
            </div>
          </div>

          {flood?.status === 'available' && (
            <div className="flex flex-wrap items-center gap-2">
              {flood.snapped_channel_coordinate?.snapped_from_center && (
                <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-2xs font-bold">
                  {tt('Uses the main river channel', 'মূল নদীখাত ধরে হিসাব')}
                </span>
              )}
              <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold capitalize ${tierBadge(flood.peak_risk_tier)}`}>
                {bn ? (TIER_BN[String(flood.peak_risk_tier || '').toLowerCase()] || 'মডেল স্কোর') : (floodScoreLabels[flood.peak_risk_tier] || 'Model score')} ·{' '}
                {flood.model_mode === 'glofas_danger_equivalent_v5'
                  ? tt(`${Math.round(flood.peak_risk_score)}% chance of reaching the estimated danger level`, `আনুমানিক বিপদসীমায় পৌঁছানোর সম্ভাবনা ${Math.round(flood.peak_risk_score)}%`)
                  : flood.model_mode === 'glofas_rp2_exceedance_v4'
                  ? tt(`${Math.round(flood.peak_risk_score)}% chance river passes its 2-yr flood level`, `২ বছরে একবারের বন্যার উচ্চতা পেরোনোর সম্ভাবনা ${Math.round(flood.peak_risk_score)}%`)
                  : `${Math.round(flood.peak_risk_score)}/100`}
              </span>
              {flood.statistical_outlook?.status === 'available' && (
                <span
                  className="px-2 py-0.5 rounded-full bg-slate-50 text-slate-700 border border-slate-200 text-2xs font-bold"
                  title={flood.statistical_outlook.notice}
                >
                  {tt('Statistical outlook', 'পরিসংখ্যানভিত্তিক ধারণা')} · 1d {Math.round(100 * flood.statistical_outlook.exceedance_probability['1d'])}% ·
                  3d {Math.round(100 * flood.statistical_outlook.exceedance_probability['3d'])}% ·
                  7d {Math.round(100 * flood.statistical_outlook.exceedance_probability['7d'])}%
                </span>
              )}
              {flood.statistical_outlook?.status === 'available' && flood.statistical_outlook?.forecast_rain_mm && (
                <span
                  className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-2xs font-bold"
                  title={Object.entries(flood.statistical_outlook.forecast_rain_mm)
                    .map(([k, v]: [string, any]) => `${k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}: 7d ${v?.['7d'] ?? '—'} mm`)
                    .join(' · ')}
                >
                  {tt('NE flash-flood rain', 'উত্তর-পূর্বের আকস্মিক বন্যার বৃষ্টি')}
                </span>
              )}
              {flood.statistical_outlook?.status === 'available' &&
                flood.statistical_outlook?.premonsoon_exceedance_probability && (
                  <span
                    className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-2xs font-bold"
                    title="Calibrated probability of exceeding the Mar–May 2-year Haor flash-flood level (pre-monsoon RP2)"
                  >
                    {tt('Haor flash-flood (Mar–May)', 'হাওরের আকস্মিক বন্যা (মার্চ–মে)')} · 1d{' '}
                    {Math.round(100 * flood.statistical_outlook.premonsoon_exceedance_probability['1d'])}% · 3d{' '}
                    {Math.round(100 * flood.statistical_outlook.premonsoon_exceedance_probability['3d'])}% · 7d{' '}
                    {Math.round(100 * flood.statistical_outlook.premonsoon_exceedance_probability['7d'])}%
                  </span>
                )}
            </div>
          )}
        </div>

        {bn && !floodLoading && (
          <BnStatus>
            {flood?.status === 'available'
              ? `নদীর পানির পূর্বাভাস পাওয়া যাচ্ছে। আগামী ১৪ দিনে ঝুঁকি: ${TIER_BN[String(flood.peak_risk_tier || '').toLowerCase()] || 'অজানা'}` +
                (flood.peak_risk_score != null ? ` (${Math.round(flood.peak_risk_score)}%)।` : '।') +
                ' এটি নদীর পানির উচ্চতা, কোন জমি ডুববে তা নয়। সরকারি সতর্কবার্তার জন্য বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র (FFWC) দেখুন।'
              : 'এই মুহূর্তে এই এলাকার নদীর পূর্বাভাস পাওয়া যাচ্ছে না। পরে আবার দেখুন, অথবা বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র (FFWC) দেখুন।'}
          </BnStatus>
        )}
        {floodLoading ? (
          <div className="h-24 rounded-xl bg-slate-50 animate-pulse grid place-items-center text-xs text-slate-500" role="status">
            {tt('Loading the 14-day river and rain forecast…', '১৪ দিনের নদী ও বৃষ্টির পূর্বাভাস আনা হচ্ছে…')}
          </div>
        ) : flood?.status === 'available' ? (
          <>
            <EnDetail bn={bn} className="p-3 rounded-xl bg-sky-50/60 border border-sky-200/80 text-xs text-slate-800 leading-relaxed">
              {flood.plain_summary}
            </EnDetail>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-2xs font-bold text-slate-600">{tt('Highest river flow, next 14 days', 'আগামী ১৪ দিনে নদীর সর্বোচ্চ প্রবাহ')}</div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {flood.peak_discharge_m3s != null ? `${Number(flood.peak_discharge_m3s).toLocaleString()} m³/s` : '—'}
                </div>
                <div className="text-2xs text-slate-500 capitalize">
                  {bn ? ({ rising: 'বাড়ছে', falling: 'কমছে', steady: 'স্থির' } as Record<string, string>)[flood.discharge_trend || 'steady'] || flood.discharge_trend : (flood.discharge_trend || 'steady')} · {flood.peak_discharge_date?.slice(5)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-2xs font-bold text-slate-600">{tt('Rain here + upstream (7 days)', 'এখানে ও উজানে বৃষ্টি (৭ দিন)')}</div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {tt(`${flood.rain_7d_forecast_mm ?? 0} mm here · ${flood.upstream_7d_rain_mm ?? '—'} mm upstream`, `এখানে ${flood.rain_7d_forecast_mm ?? 0} মিমি · উজানে ${flood.upstream_7d_rain_mm ?? '—'} মিমি`)}
                </div>
                <div className="text-2xs text-slate-500 truncate">
                  {flood.upstream_station_name || tt(`Soil wetness ${flood.soil_saturation_api_mm ?? 0} mm`, `মাটির আর্দ্রতা ${flood.soil_saturation_api_mm ?? 0} মিমি`)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-2xs font-bold text-slate-500">
                  {flood.historical_thresholds?.rp2_m3s != null
                    ? tt('River full to the banks (happens every ~2 years)', 'নদী কানায় কানায় (প্রায় ২ বছরে একবার হয়)')
                    : tt('High flow (top 5% of days)', 'উচ্চ প্রবাহ (সবচেয়ে বেশি ৫% দিন)')}
                </div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  {flood.historical_thresholds?.rp2_m3s != null
                    ? `${Number(flood.historical_thresholds.rp2_m3s).toLocaleString()} m³/s`
                    : flood.historical_thresholds?.q95_m3s != null
                      ? `${Number(flood.historical_thresholds.q95_m3s).toLocaleString()} m³/s`
                      : '—'}
                </div>
                <div className="text-2xs text-slate-500">
                  {flood.historical_thresholds?.q95_m3s != null
                    ? tt(`High flow ${Number(flood.historical_thresholds.q95_m3s).toLocaleString()} m³/s · under water ${flood.jrc_water_occurrence_pct ?? 0}% of the time`, `উচ্চ প্রবাহ ${Number(flood.historical_thresholds.q95_m3s).toLocaleString()} ঘনমিটার/সেকেন্ড · ${flood.jrc_water_occurrence_pct ?? 0}% সময় পানির নিচে`)
                    : tt(`Under water ${flood.jrc_water_occurrence_pct ?? 0}% of the time (1984–2024)`, `১৯৮৪–২০২৪ সালে ${flood.jrc_water_occurrence_pct ?? 0}% সময় পানির নিচে`)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                <div className="text-2xs font-bold text-slate-600">{tt('People in the flood area', 'বন্যা এলাকার মানুষ')}</div>
                <div className="font-extrabold text-slate-900 mt-0.5">
                  ~{(flood.exposure?.estimated_residents ?? 0).toLocaleString()} {tt('people', 'জন')}
                </div>
                <div className="text-2xs text-slate-500">
                  {(flood.exposure?.buildings ?? 0).toLocaleString()} {tt('buildings', 'ভবন')} · {flood.exposure?.schools ?? 0} {tt('schools', 'স্কুল')}
                </div>
              </div>
            </div>

            {flood.haor_advisory && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                  flood.haor_advisory.tier === 'high'
                    ? 'bg-red-50/90 border-red-300 text-red-950'
                    : flood.haor_advisory.tier === 'watch'
                      ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                      : flood.haor_advisory.tier === 'low'
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span lang={bn ? 'bn' : undefined}>{bn ? ({ high: 'হাওরে আকস্মিক বন্যার সতর্কতা', watch: 'হাওরে আকস্মিক বন্যার নজরদারি', low: 'হাওরে আকস্মিক বন্যার ঝুঁকি কম' } as Record<string, string>)[flood.haor_advisory.tier] || 'হাওরের আকস্মিক বন্যার পূর্বাভাস এখন পাওয়া যাচ্ছে না' : flood.haor_advisory.headline}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-2xs font-bold">
                    <span className="px-2 py-0.5 rounded-full bg-white/80 border border-black/10">
                      {tt(`${flood.haor_advisory.lead_hours}h lead`, `${flood.haor_advisory.lead_hours} ঘণ্টা আগে`)}
                    </span>
                    {flood.haor_advisory.active_season && flood.haor_advisory.prob_72h != null && (
                      <span className="px-2 py-0.5 rounded-full bg-white/80 border border-black/10">
                        {tt('72-hour chance', '৭২ ঘণ্টায় সম্ভাবনা')} {Math.round(100 * flood.haor_advisory.prob_72h)}%
                      </span>
                    )}
                    {flood.haor_advisory.meghalaya_rain_3d_mm != null && (
                      <span className="px-2 py-0.5 rounded-full bg-white/80 border border-black/10">
                        {tt('Hill rain forecast (Meghalaya)', 'পাহাড়ি বৃষ্টির পূর্বাভাস (মেঘালয়)')}: {flood.haor_advisory.meghalaya_rain_3d_mm} {tt('mm in 3 days', 'মিমি ৩ দিনে')} ·{' '}
                        {flood.haor_advisory.meghalaya_rain_7d_mm ?? '—'} {tt('mm in 7 days', 'মিমি ৭ দিনে')}
                      </span>
                    )}
                    {flood.haor_advisory.past_upstream_rain_3d_mm != null && (
                      <span className="px-2 py-0.5 rounded-full bg-white/80 border border-black/10">
                        {tt('Rain upstream, past 3 / 7 days', 'উজানে গত ৩ / ৭ দিনের বৃষ্টি')}: {flood.haor_advisory.past_upstream_rain_3d_mm} /{' '}
                        {flood.haor_advisory.past_upstream_rain_7d_mm ?? '—'} {tt('mm', 'মিমি')}
                      </span>
                    )}
                  </div>
                </div>
                <p lang={enOnly} className="leading-relaxed opacity-90">{flood.haor_advisory.farmer_guidance}</p>
                {flood.haor_advisory.active_season && (
                  <p className="text-2xs opacity-80">
                    {tt("The warning level comes from the flash-flood model's 72-hour chance (40% or more = warning, 20% or more = watch). Hill rain is shown for context only.", 'সতর্কতার মাত্রা আসে আকস্মিক বন্যা মডেলের ৭২ ঘণ্টার সম্ভাবনা থেকে (৪০% বা বেশি = সতর্কতা, ২০% বা বেশি = নজরদারি)। পাহাড়ি বৃষ্টি শুধু প্রসঙ্গের জন্য দেখানো হয়েছে।')}
                  </p>
                )}
              </div>
            )}

            {flood.statistical_outlook?.status === 'available' && flood.statistical_outlook?.forecast_rain_mm && (
              <div className="px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200/80 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{tt('Northeast flash-flood hill rain (7-day forecast):', 'উত্তর-পূর্বের পাহাড়ি বৃষ্টি (৭ দিনের পূর্বাভাস):')}</span>
                <span className="font-mono text-xs">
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
                      <span className="text-2xs font-bold text-slate-500">
                        {tt('How big past floods were', 'আগের বন্যা কত বড় ছিল')}{flood.historical_thresholds.source ? ` (${flood.historical_thresholds.source})` : ''}
                      </span>
                      {flood.return_period_assessment?.label && (
                        <span className={`px-2 py-0.5 rounded-full text-2xs font-bold capitalize ${tierBadge(flood.return_period_assessment.category)}`}>
                          {bn ? ({ extreme: '২০ বছরের বেশি মাত্রার বন্যা', severe: '১০–২০ বছরের মাত্রার বন্যা', major: '৫–১০ বছরের মাত্রার বন্যা', bankfull: '২–৫ বছরের মাত্রা, নদী কানায় কানায়', normal: '২ বছরের বন্যার নিচে' } as Record<string, string>)[flood.return_period_assessment.category] || flood.return_period_assessment.label : flood.return_period_assessment.label}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-xs">
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-2xs text-slate-500">{tt('2-yr', '২ বছরে')}</div>
                        <div className="font-bold text-slate-900">
                          {Number(flood.historical_thresholds.rp2_m3s).toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-2xs text-slate-500">{tt('5-yr', '৫ বছরে')}</div>
                        <div className="font-bold text-slate-900">
                          {flood.historical_thresholds.rp5_m3s != null
                            ? Number(flood.historical_thresholds.rp5_m3s).toLocaleString()
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-2xs text-slate-500">{tt('10-yr', '১০ বছরে')}</div>
                        <div className="font-bold text-slate-900">
                          {flood.historical_thresholds.rp10_m3s != null
                            ? Number(flood.historical_thresholds.rp10_m3s).toLocaleString()
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg bg-white border border-slate-200/70 px-2 py-1">
                        <div className="text-2xs text-slate-500">{tt('20-yr', '২০ বছরে')}</div>
                        <div className="font-bold text-slate-900">
                          {flood.historical_thresholds.rp20_m3s != null
                            ? Number(flood.historical_thresholds.rp20_m3s).toLocaleString()
                            : '—'}
                        </div>
                      </div>
                    </div>
                    {flood.historical_thresholds.historical_peak_m3s != null && (
                      <div className="text-2xs text-slate-500">
                        {tt('Record peak', 'সর্বোচ্চ রেকর্ড')} ({flood.historical_thresholds.historical_peak_year}):{' '}
                        <strong className="text-slate-700">
                          {Number(flood.historical_thresholds.historical_peak_m3s).toLocaleString()} m³/s
                        </strong>
                        {flood.return_period_assessment?.peak_vs_rp2_pct != null
                          ? tt(` · 14d forecast peak is ${flood.return_period_assessment.peak_vs_rp2_pct}% of 2-yr flood`, ` · ১৪ দিনের সর্বোচ্চ পূর্বাভাস ২ বছরের বন্যার ${flood.return_period_assessment.peak_vs_rp2_pct}%`)
                          : ''}
                      </div>
                    )}
                  </div>
                )}

                {flood.nearest_bwdb_station && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-2xs font-bold text-slate-500">
                        {tt('Nearest BWDB water-level gauge', 'কাছের পাউবো পানি-মাপক স্টেশন')}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-2xs font-bold text-slate-700">
                        {flood.nearest_bwdb_station.station_id} · {flood.nearest_bwdb_station.distance_km} km
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 text-xs">
                      {flood.nearest_bwdb_station.station_name}
                      <span className="font-normal text-slate-500"> · {flood.nearest_bwdb_station.basin}</span>
                    </div>
                    <div className="text-xs text-slate-700">
                      {tt('Danger level', 'বিপদসীমা')}: <strong>{flood.nearest_bwdb_station.danger_level_m_pwd} mPWD</strong>
                      {' · '}
                      {tt('Record high', 'সর্বোচ্চ রেকর্ড')}: <strong>{flood.nearest_bwdb_station.recorded_highest_level_m_pwd} mPWD</strong>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-2xs text-slate-500 pt-0.5">
                      <span>
                        {tt('Fixed BWDB reference', 'পাউবোর নির্দিষ্ট মান')} ·{' '}
                        <a
                          href={flood.emergency_hotlines?.ffwc_portal || 'https://ffwc.gov.bd/'}
                          target="_blank"
                          rel="noreferrer"
                          className="font-bold underline text-sky-700"
                        >
                          {tt('Live water level on FFWC', 'FFWC-তে এখনকার পানির উচ্চতা')}
                        </a>
                      </span>
                      <span className="font-semibold text-slate-700">
                        {tt('Emergency', 'জরুরি')} {flood.emergency_hotlines?.national_emergency || '999'} · {tt('Disaster warning line', 'দুর্যোগ সতর্কবার্তা')} {flood.emergency_hotlines?.disaster_early_warning_ivr || '1090'}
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
                    <span className="text-2xs font-bold text-slate-500">{tt('FFWC danger-level outlook', 'FFWC বিপদসীমার ধারণা')}</span>
                    <span className={`px-2 py-0.5 rounded-full text-2xs font-bold ${above ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                      {above ? tt(`Likely above on ${dl.days_likely_above} of 14 days`, `১৪ দিনের মধ্যে ${dl.days_likely_above} দিন বিপদসীমার উপরে থাকতে পারে`) : tt('Not expected to reach', 'পৌঁছানোর আশঙ্কা নেই')}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900">
                    {dl.station_name}
                    <span className="font-normal text-slate-500"> · {tt('danger level', 'বিপদসীমা')} {dl.danger_level_m_pwd} mPWD</span>
                  </div>
                  <div className="text-xs text-slate-700">
                    {tt('Danger level', 'বিপদসীমা')} ≈ <strong>{Number(dl.threshold_m3s).toLocaleString()} m³/s</strong> ({dl.multiple_of_rp2} × {tt('2-yr flood', '২ বছরের বন্যা')})
                    {above && dl.first_day_likely_above ? <> · {tt('first day', 'প্রথম দিন')} <strong>{dl.first_day_likely_above}</strong></> : null}
                    {pct != null ? <> · {tt('peak chance', 'সর্বোচ্চ সম্ভাবনা')} <strong>{pct}%</strong></> : null}
                  </div>
                  <div className="text-2xs text-slate-500">
                    {tt(`Discharge equivalent of the FFWC danger level, fitted on ${dl.years_tested} years of FFWC annual reports${dl.fit_basis ? ` (${dl.fit_basis})` : ''}. Screening only; check FFWC for official warnings.`, `FFWC বিপদসীমার সমান প্রবাহ, ${dl.years_tested} বছরের FFWC বার্ষিক প্রতিবেদন থেকে হিসাব। শুধু প্রাথমিক ধারণা; সরকারি সতর্কবার্তার জন্য FFWC দেখুন।`)}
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
                    <XAxis dataKey="day" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(val: any, name: any) => [
                        `${Number(val).toLocaleString()} ${name === 'risk' ? (flood?.model_mode === 'glofas_danger_equivalent_v5' ? '% chance of reaching estimated danger level' : flood?.model_mode === 'glofas_rp2_exceedance_v4' ? '% chance river passes 2-yr flood level' : '/100') : 'm³/s'}`,
                        name === 'median' ? 'Typical river flow' : name === 'p75' ? 'High-end river flow' : 'Chance of flood level',
                      ]}
                    />
                    <Area type="monotone" dataKey="p75" stroke="#7dd3fc" strokeWidth={1.2} fill="url(#glofasBand)" />
                    <Area type="monotone" dataKey="median" stroke="#0369a1" strokeWidth={2.2} fill="none" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            <ChartTable
              lang={lang}
              caption={tt('River flow forecast by day', 'দিনভিত্তিক নদীর প্রবাহের পূর্বাভাস')}
              columns={[
                { key: 'day', label: tt('Date', 'তারিখ') },
                { key: 'median', label: tt('Middle forecast (m³/s)', 'মাঝামাঝি পূর্বাভাস (ঘনমিটার/সেকেন্ড)') },
                { key: 'p75', label: tt('Higher forecast (m³/s)', 'বেশি হলে (ঘনমিটার/সেকেন্ড)') },
                { key: 'risk', label: tt('Risk score', 'ঝুঁকি স্কোর') },
              ]}
              rows={floodSeries}
            />
            {(flood.daily_series || []).some((d: any) => d.forecast_confidence === 'low') && (
              <div className="text-2xs text-slate-500">
                {tt('How sure: days 1–7 fairly reliable, days 8–11 less so, days 12–14 close to a guess (checked on past Jamuna forecasts).', 'কতটা নিশ্চিত: ১–৭ দিন মোটামুটি নির্ভরযোগ্য, ৮–১১ দিন কম, ১২–১৪ দিন প্রায় অনুমান (যমুনার আগের পূর্বাভাসে যাচাই করা)।')}
              </div>
            )}
          </>
        ) : (
          <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200/70">
            <span lang={enOnly}>{flood?.notice || 'Live flood discharge feed unavailable right now.'}</span>
          </div>
        )}
      </div>

      {/* 2. Automatic 2D Riverbank Erosion Map Card (when river scans / masks exist) */}
      {activeModule !== 'canalwatch' && (erosionLoading || erosion2d?.status === 'available') && (
        <div className={`bg-white border rounded-2xl p-5 shadow-sm space-y-3 ${!isCanalPrimary ? 'border-char-500/35 ring-1 ring-char-500/10' : 'border-emerald-950/10'}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-char-700 grid place-items-center shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
                  {tt('Where the riverbank has been washed away', 'কোথায় নদীর তীর ভেঙেছে')}
                  <InfoTip text={tt('Finds where the river has eaten into the land across the whole area, and counts the homes and people behind the 5 fastest-moving bends.', 'পুরো এলাকায় নদী কোথায় জমি ভেঙেছে তা খোঁজে, আর সবচেয়ে দ্রুত সরতে থাকা ৫টি বাঁকের পেছনের ঘরবাড়ি ও মানুষ গোনে।')} />
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tt('Comparing the riverbank line in satellite images over several years', 'কয়েক বছরের স্যাটেলাইট ছবিতে নদীর তীররেখা তুলনা')}
                  {erosion2d?.period ? ` · ${erosion2d.period[0]} → ${erosion2d.period[1]} (${erosion2d.span_years} yrs)` : ''}
                </p>
              </div>
            </div>
            {erosion2d?.status === 'available' && (
              <div className="flex flex-wrap gap-1.5 text-xs">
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
              {tt('Finding where the bank moved and who lives nearby…', 'তীর কোথায় সরেছে ও আশেপাশে কারা থাকেন তা খোঁজা হচ্ছে…')}
            </div>
          ) : (
            <>
              {bn && (
                <BnStatus>
                  {`${erosion2d.period ? `${erosion2d.period[0]} থেকে ${erosion2d.period[1]}: ` : ''}প্রায় ${erosion2d.total_eroded_ha} হেক্টর তীর ভেঙেছে এবং ${erosion2d.total_accreted_ha} হেক্টর নতুন চর জেগেছে।`}
                </BnStatus>
              )}
              <EnDetail bn={bn} className="p-3 rounded-xl bg-orange-50/60 border border-orange-200/80 text-xs text-slate-800">
                {erosion2d.plain_summary}
              </EnDetail>
              {erosion2d.top_cutting_bends?.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {erosion2d.top_cutting_bends.map((b: any) => (
                    <div key={`${b.rank}-${b.lat}-${b.lon}`} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">{tt(`Bend #${b.rank} · ~${b.retreat_rate_m_yr} m/yr`, `বাঁক #${b.rank} · বছরে ~${b.retreat_rate_m_yr} মিটার`)}</span>
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-2xs">
                          -{b.eroded_ha} ha
                        </span>
                      </div>
                      <div className="text-xs text-slate-700">
                        {tt('Behind bank', 'তীরের পেছনে')}: <strong>{b.buildings_at_risk}</strong> {tt('buildings', 'ভবন')} · ~<strong>{b.residents_at_risk}</strong> {tt('residents', 'বাসিন্দা')}
                      </div>
                      <div className="text-2xs text-slate-500 font-mono">
                        {b.lat}°N, {b.lon}°E · {b.schools_at_risk} {tt('school(s)', 'স্কুল')}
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
              <h3 className="text-base font-bold text-ink inline-flex items-center gap-1.5">
                {tt('Canal water: measured loss and 12-month outlook', 'খালের পানি: মাপা পরিবর্তন ও ১২ মাসের ধারণা')}
                <InfoTip text={tt('Looks only along mapped canals (OpenStreetMap canal lines). The measured loss compares two images about a year apart. The outlook combines how the water changed since 2018, an experimental AI model and how built-up the area is.', 'শুধু ম্যাপ করা খাল বরাবর দেখে (ওপেনস্ট্রিটম্যাপ)। মাপা পরিবর্তন প্রায় এক বছরের ব্যবধানে দুই ছবি তুলনা করে। ধারণাটি ২০১৮ থেকে পানির পরিবর্তন, একটি পরীক্ষামূলক এআই মডেল ও এলাকা কতটা নির্মিত তা মিলিয়ে তৈরি।')} />
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {tt('First: where the canal water signal dropped in the past year (measured; often muddy water, so check on the ground). Then an experimental outlook for the next 12 months, which also picks up seasonal fields, sandbars and silt and has not been shown to pick out real filling.', 'প্রথমে: গত বছরে খালের কোথায় পানির সংকেত কমেছে (মাপা; প্রায়ই ঘোলা পানি, তাই মাঠে যাচাই করুন)। তারপর আগামী ১২ মাসের একটি পরীক্ষামূলক ধারণা, যাতে মৌসুমি জমি, চর ও পলিও ধরা পড়ে এবং আসল ভরাট আলাদা করতে পারে বলে প্রমাণিত নয়।')}
              </p>
              <details className="mt-1.5 text-xs text-slate-600">
                <summary className="cursor-pointer font-bold text-teal-800">{tt('What the canal layers tell you, and how to use them', 'খালের স্তরগুলো কী বলে, কীভাবে ব্যবহার করবেন')}</summary>
                {bn && (
                  <ul lang="bn" className="mt-1 ml-4 list-disc space-y-1">
                    <li><b>পানির সংকেত কমেছে</b> (এই কার্ডের উপরের ঘর): প্রায় এক বছরের ব্যবধানে দুই ছবির মধ্যে ম্যাপ করা খালের ২০ মিটারের মধ্যে যেখানে পানির সংকেত কমেছে। হাতে যাচাই করা ৫০৯টি বিন্দুতে এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা জলজ উদ্ভিদ ছিল (বাকিগুলো বেশিরভাগ ঘোলা পানি)। কোথায় যাবেন তা বাছতে ব্যবহার করুন।</li>
                    <li><b>১২ মাসে পানি কমার ঝুঁকি</b> (পরীক্ষামূলক; মানচিত্রে কমলা/লাল): আগামী বছর কোথায় খালে পানি কম দেখা যেতে পারে। খনন, নিষ্কাশন ও বর্ষার জলাবদ্ধতা পরিকল্পনায় কাজে লাগে। এটি অবৈধ ভরাটকে পলি, মৌসুমি জমি বা চর থেকে আলাদা করতে পারে না।</li>
                    <li><b>পুকুর / জলাভূমির পানি হারানোর তালিকা</b> (মানচিত্রে বেগুনি): জলপথের পাশের পুকুর ও জলাভূমি (০.৩–১০০ হেক্টর), যা গত বছর বেশিরভাগ সময় পানি ছিল কিন্তু এরপর প্রায় পানি নেই। উচ্চ-রেজোলিউশনের ছবিতে যাচাইয়ে প্রায় ১০টির ৪টি আসল ভরাট বা উদ্ভিদে ঢাকা ছিল; তাই এটি পরিদর্শনের তালিকা, প্রমাণ নয়।</li>
                    <li><b>কীভাবে কাজে লাগে:</b> সিটি কর্পোরেশন, রাজউক, পরিবেশ অধিদপ্তর ও পাউবো সব খাল-পুকুর না খুঁজে একটি ক্রমানুসার তালিকা থেকে শুরু করতে পারে। পুকুর ও জলাভূমির মতো প্রাকৃতিক জলাধার খেলার মাঠ, উন্মুক্ত স্থান, উদ্যান ও প্রাকৃতিক জলাধার সংরক্ষণ আইন ২০০০ দ্বারা সুরক্ষিত, আর এগুলো হারালে শহরে জলাবদ্ধতা বাড়ে। প্রায় ৩০ মিটারের চেয়ে সরু খাল বিনামূল্যের ১০ মিটার স্যাটেলাইটে নির্ভরযোগ্যভাবে বোঝা যায় না।</li>
                  </ul>
                )}
                <ul lang={enOnly} className={bn ? 'hidden' : 'mt-1 ml-4 list-disc space-y-1'}>
                  <li>
                    <b>Water signal dropped</b> (this card, top box): where the water signal fell between two images about a year
                    apart, within 20 m of mapped canals. On 509 hand-checked points about 1 in 3 such places were real filling or
                    plant cover (most others were muddy water). Use it to pick places to visit.
                  </li>
                  <li>
                    <b>12-mo water-shrink risk</b> (experimental; orange/red map patches): where satellites may see less canal
                    water next year. Good for planning dredging, drainage and monsoon water-logging checks, because shrinking water
                    area means less room for rain run-off. It does not tell illegal filling apart from silt, seasonal fields or sandbars.
                  </li>
                  <li>
                    <b>Pond / wetland water-loss candidates</b> (purple map patches): ponds and wetlands (0.3–100 ha) along waterways
                    that were water most of last year and have barely been water since, on every optical and radar image. About 4 in 10
                    of these were real filling or plant choking when checked in high-resolution images, so treat them as a short list
                    for a site visit or an image check, not as proof.
                  </li>
                  <li>
                    <b>How this helps:</b> city corporations, RAJUK, the Department of Environment and BWDB can start from a ranked
                    short list instead of searching every canal and pond. Natural water bodies such as ponds and wetlands are protected under the Playground, Open Space, Park and
                    Natural Water Reservoir Conservation Act 2000, and losing them worsens urban flooding. Narrow canals under about 30 m wide are below what
                    the free 10 m satellites can judge reliably.
                  </li>
                </ul>
              </details>
            </div>
          </div>

          {canal?.status === 'available' && (
            <div className="flex flex-wrap items-center gap-2">
              {canal.osm_corridor_masked && (
                <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-2xs font-bold">
                  {tt('Only along mapped canals', 'শুধু ম্যাপ করা খাল বরাবর')}
                </span>
              )}
              {canal.forecast_status === 'experimental' && (
                <span
                  className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-2xs font-bold"
                  title={`On ${canal.forecast_validation?.points_checked ?? 81} hand-checked canal points the 12-month outlook scored ${canal.forecast_validation?.auc_real_vs_water_and_fields ?? 0.45} at telling real filling from water and fields (0.5 = a guess).`}
                >
                  {tt('12-month outlook: experimental', '১২ মাসের ধারণা: পরীক্ষামূলক')}
                </span>
              )}
              <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold capitalize ${tierBadge(canal.overall_risk_tier)}`}>
                {tt('Outlook', 'ধারণা')}: {bn ? TIER_BN[String(canal.overall_risk_tier || '').toLowerCase()] || canal.overall_risk_tier : canal.overall_risk_tier} · {Math.round(canal.overall_risk_score)}/100
              </span>
            </div>
          )}
        </div>

        {canalLoading ? (
          <div className="h-24 rounded-xl bg-slate-50 animate-pulse grid place-items-center text-xs text-slate-500">
            {tt('Calculating the canal water check…', 'খালের পানির হিসাব করা হচ্ছে…')}
          </div>
        ) : canal?.status === 'available' ? (
          <>
            {bn && (
              <BnStatus>
                {canal.detected_water_loss?.available
                  ? `${canal.detected_water_loss.before_date} থেকে ${canal.detected_water_loss.after_date}: ম্যাপ করা খালের পাশে প্রায় ${Number(canal.detected_water_loss.water_lost_ha).toFixed(2)} হেক্টরে পানির সংকেত কমেছে। যাচাইয়ে এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা জলজ উদ্ভিদ ছিল; বাকিগুলো ঘোলা পানি। মাঠে যাচাই করুন। `
                  : 'এই খালে প্রায় এক বছরের ব্যবধানে দুটি ছবির তুলনা এখনো নেই। '}
                {'১২ মাসের ধারণাটি পরীক্ষামূলক, আসল ভরাট আলাদা করতে পারে বলে প্রমাণিত নয়।'}
              </BnStatus>
            )}
            {canal.detected_water_loss?.available && (
              <div className="p-3.5 rounded-xl bg-white border-2 border-teal-300 space-y-1">
                <div className="text-2xs font-bold text-teal-800">
                  {tt('Water signal dropped along mapped canals', 'ম্যাপ করা খালের পাশে পানির সংকেত কমেছে')} · {canal.detected_water_loss.before_date} → {canal.detected_water_loss.after_date}
                </div>
                <div className="text-lg font-extrabold text-slate-900">
                  {Number(canal.detected_water_loss.water_lost_ha).toFixed(2)} ha
                  <span className="text-xs font-semibold text-slate-600"> · {tt('about', 'প্রায়')} {Math.round(Number(canal.detected_water_loss.water_lost_katha))} {tt('katha', 'কাঠা')}</span>
                </div>
                <div className="text-xs text-slate-600 leading-relaxed">
                  {bn ? 'মাপা পরিবর্তন, পূর্বাভাস নয়। হাতে যাচাই করা ৫০৯টি বিন্দুতে এমন প্রতি ৩টির প্রায় ১টি আসল ভরাট বা জলজ উদ্ভিদ ছিল; বাকিগুলো বেশিরভাগ ঘোলা পানি। মাঠে যাচাইয়ের তালিকা হিসেবে ব্যবহার করুন, ভরাটের প্রমাণ হিসেবে নয়। মানচিত্রের পাশের বড় সংখ্যাটি পুরো এলাকায় যেখানে পানি আর দেখা যায়নি তা গোনে; এটি শুধু খালের কিনারা যেখানে সংকেত অনেক কমেছে।' : <>
                  Measured, not forecast. On {canal.detected_water_loss.validation?.points_checked ?? 509} hand-checked points, about 1 in 3
                  places like this were real filling or plant cover; most others were still water that looked muddy. Use it as a list of
                  places to check on the ground, not as proof of filling. The map panel's larger figure counts every spot in the
                  whole area where water was no longer seen; this one counts only canal edges where the water signal fell sharply.
                  </>}
                </div>
              </div>
            )}

            <EnDetail bn={bn} className="p-3 rounded-xl bg-teal-50/60 border border-teal-200/80 text-xs text-slate-800 leading-relaxed">
              {canal.plain_summary}
            </EnDetail>

            {(canal.narrowing_rate_basis || canal.change_signal_source) && (
              <EnDetail bn={bn} className="text-xs text-slate-600 space-y-0.5">
                {canal.narrowing_rate_basis && (
                  <div>
                    <strong>{tt('Narrowing rate', 'সরু হওয়ার হার')}:</strong> {canal.narrowing_rate_ha_yr != null ? `${canal.narrowing_rate_ha_yr} ha/yr · ` : ''}
                    {canal.narrowing_rate_basis}
                  </div>
                )}
                {canal.change_signal_source && (
                  <div>
                    <strong>{tt('Fill and plant evidence', 'ভরাট ও উদ্ভিদের প্রমাণ')}:</strong> {canal.change_signal_source}
                    {canal.short_interval_pairs_excluded_from_rate
                      ? ` · ${canal.short_interval_pairs_excluded_from_rate} short-interval screen(s) not used for rates`
                      : ''}
                  </div>
                )}
              </EnDetail>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    {tt('Bare ground / possible fill signal', 'খোলা মাটি / সম্ভাব্য ভরাটের সংকেত')}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${tierBadge(canal.earth_fill_risk_tier)}`}>
                    {Math.round(canal.earth_fill_risk_score)}/100
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${barColor(canal.earth_fill_risk_score)}`} style={{ width: `${Math.min(100, canal.earth_fill_risk_score)}%` }} />
                </div>
                <div className="text-xs text-slate-500">
                  {tt('Along the canal', 'খাল বরাবর')}: <strong>{canal.drivers?.latest_bare_fill_ha ?? 0} ha</strong>
                  {canal.ml_fill_prob_pct != null
                    ? tt(` · experimental model: ${canal.ml_fill_prob_pct}% chance this water shrinks within ~12 months of the ${canal.latest_scan_date} scan`, ` · পরীক্ষামূলক মডেল: ${canal.latest_scan_date} পর্যবেক্ষণের ~১২ মাসের মধ্যে পানি কমার সম্ভাবনা ${canal.ml_fill_prob_pct}%`)
                    : ''}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 inline-flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-emerald-700" />
                    {tt('Plants / hyacinth signal', 'উদ্ভিদ / কচুরিপানার সংকেত')}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${tierBadge(canal.vegetation_choking_risk_tier)}`}>
                    {Math.round(canal.vegetation_choking_risk_score)}/100
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${barColor(canal.vegetation_choking_risk_score)}`} style={{ width: `${Math.min(100, canal.vegetation_choking_risk_score)}%` }} />
                </div>
                <div className="text-xs text-slate-500">
                  {tt('Along the canal', 'খাল বরাবর')}: <strong>{canal.drivers?.latest_vegetation_blockage_ha ?? 0} ha</strong>
                  {canal.ml_choke_prob_pct != null
                    ? tt(` · experimental model: ${canal.ml_choke_prob_pct}% chance of more plants within ~12 months of the ${canal.latest_scan_date} scan`, ` · পরীক্ষামূলক মডেল: ~১২ মাসে উদ্ভিদ বাড়ার সম্ভাবনা ${canal.ml_choke_prob_pct}%`)
                    : ''}
                </div>
              </div>
            </div>

            {canal.projections?.length > 0 && (
              <div className="text-2xs text-slate-500">
                <strong>{tt('Scenarios, not forecasts:', 'সম্ভাব্য দৃশ্য, পূর্বাভাস নয়:')}</strong> {tt('the past loss rate carried forward. The ranges are a rough guide and have not been tested.', 'আগের হারে চললে কী হতে পারে। সীমাগুলো মোটামুটি ধারণা, পরীক্ষিত নয়।')}
              </div>
            )}
            {canal.projections?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                {canal.projections.map((p: any) => (
                  <div key={p.horizon} className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-300">
                    <div className="text-2xs font-bold text-emerald-800">{bn ? (p.horizon === '6_months' ? 'আগের হারে চললে ৬ মাসে' : 'আগের হারে চললে ১ বছরে') : p.label}</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      -{Number(p.projected_loss_ha).toFixed(2)} ha
                    </div>
                    <div className="text-2xs text-slate-600">
                      ~{p.projected_loss_katha} {tt('katha', 'কাঠা')} · {tt('rough range', 'মোটামুটি সীমা')} {p.band_ha?.[0]}–{p.band_ha?.[1]} ha
                    </div>
                  </div>
                ))}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="text-2xs font-bold text-slate-600">{tt('Time to 25% loss (scenario)', '২৫% কমতে কত সময় (দৃশ্য)')}</div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {canal.estimated_years_to_25pct_loss != null ? `${canal.estimated_years_to_25pct_loss} yrs` : 'Slow / Stable'}
                  </div>
                  <div className="text-2xs text-slate-500">
                    {canal.multiyr_sentinel2_dates ? `${canal.multiyr_sentinel2_dates} S2 (${canal.multiyr_sentinel2_span})` : `${canal.analyses_used} scan(s)`}
                  </div>
                </div>
              </div>
            )}

            {canal.top_hotspots?.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-500">
                  {tt('Places to inspect first', 'আগে যেখানে পরিদর্শন করবেন')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {canal.top_hotspots.slice(0, 4).map((hs: any) => (
                    <div key={`${hs.rank}-${hs.lat}-${hs.lon}`} className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                      <div>
                        <span className="font-bold text-slate-900">#{hs.rank} </span>
                        <span className="text-slate-700">
                          {hs.threat_type === 'earth_or_built_fill'
                            ? tt('Bare ground (possible fill)', 'খোলা মাটি (সম্ভাব্য ভরাট)')
                            : hs.threat_type === 'vegetation_choking'
                              ? tt('Plants', 'উদ্ভিদ')
                              : tt('Water no longer seen', 'পানি আর দেখা যায়নি')}
                        </span>
                        {hs.lat != null && hs.lon != null && (
                          <div className="text-2xs text-slate-500 font-mono">
                            {hs.lat}°N, {hs.lon}°E · {hs.area_katha} {tt('katha', 'কাঠা')}
                          </div>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${tierBadge(hs.risk_score >= 70 ? 'critical' : hs.risk_score >= 45 ? 'high' : 'moderate')}`}>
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
            {bn ? 'এই এলাকার খালের হিসাব এখন পাওয়া যাচ্ছে না। আগে একটি স্যাটেলাইট পর্যবেক্ষণ চালাতে হবে।' : (canal?.notice || 'Run a satellite scan first to see canal water changes here.')}
          </div>
        )}
      </div>
    </div>
  );
}
