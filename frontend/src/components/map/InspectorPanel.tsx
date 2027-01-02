import { roundPeople } from './peopleRange.ts';
import {
  Building2,
  CloudOff,
  Download,
  FileText,
  GraduationCap,
  MapPin,
  Radio,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { InfoTip } from '../common/InfoTip';
import { ListenButton } from '../common/ListenButton';
import { areaLike } from '../../utils/everyday';
import { useSimple } from '../../utils/viewMode';
import type { AnalysisSummary, ModuleId, RegionItem } from '../../types/canalwatch';
import { dhakaIsoDate, formatAreaMetric, formatHectares } from '../../utils/format';

export interface ScanAnywhereTarget {
  lat: number;
  lon: number;
  radius_km: number;
  bbox: [number, number, number, number];
  upazila: string;
  primary_waterway: string | null;
  waterways: Array<{ name: string; name_bn?: string; type: string; length_km?: number; area_km2?: number }>;
  inferred_module: 'charlife' | 'canalwatch';
  suggested_label: string;
  suggested_label_bn?: string | null;
  upazila_bn?: string | null;
  exposure: any;
}

interface InspectorPanelProps {
  lang?: 'en' | 'bn';
  loading?: boolean;
  region: RegionItem | null;
  activeModule: ModuleId;
  analysis: AnalysisSummary | null;
  analysisExposure: any;
  scanTarget: ScanAnywhereTarget | null;
  scanRadiusKm: number;
  scanMode: 'fusion' | 'sar' | 'optical';
  scanRunning: boolean;
  scanStatusNote: string | null;
  newestCheck?: boolean;
  mlRunning: boolean;
  onChangeScanRadius: (km: number) => void;
  onChangeScanMode: (mode: 'fusion' | 'sar' | 'optical') => void;
  onLaunchAnywhereScan: () => void;
  onClearScanTarget: () => void;
  onRunMl: () => void;
  onOpenReports: () => void;
  onExportGeoJson: () => void;
}

const FACILITY: Record<string, [string, string]> = {
  hospital: ['hospital', 'হাসপাতাল'],
  clinic: ['clinic', 'ক্লিনিক'],
  doctors: ['doctor', 'চিকিৎসক'],
  centre: ['health centre', 'স্বাস্থ্যকেন্দ্র'],
  school: ['school', 'স্কুল'],
  kindergarten: ['kindergarten', 'কিন্ডারগার্টেন'],
  college: ['college', 'কলেজ'],
  university: ['university', 'বিশ্ববিদ্যালয়'],
};

const RISK_BADGE: Record<string, string> = {
  critical: 'bg-red-700 text-white',
  high: 'bg-amber-100 text-amber-900 ring-1 ring-amber-300',
  moderate: 'bg-cyan-50 text-cyan-900 ring-1 ring-cyan-200',
  low: 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200',
};

export function InspectorPanel({
  lang = 'en',
  loading = false,
  region,
  activeModule,
  analysis,
  analysisExposure,
  scanTarget,
  scanRadiusKm,
  scanMode,
  scanRunning,
  scanStatusNote,
  newestCheck = true,
  mlRunning,
  onChangeScanRadius,
  onChangeScanMode,
  onLaunchAnywhereScan,
  onClearScanTarget,
  onRunMl,
  onOpenReports,
  onExportGeoJson,
}: InspectorPanelProps) {
  const bnMode = lang === 'bn';
  const simple = useSimple();
  const tt = (en: string, bn: string) => (bnMode ? bn : en);
  const canalMode = activeModule === 'canalwatch';
  const metrics = analysis?.metrics || {};
  const coverage = analysis?.data_quality?.area_coverage_percent;
  const lossHa = metrics.water_to_land_change?.area_hectares;
  const gainHa = metrics.new_water_extent?.area_hectares;

  // Prefer clicked Scan-Anywhere exposure if active, otherwise hotspot-corridor exposure of active analysis
  const analysisExp = analysisExposure?.hotspot_corridor?.available
      ? analysisExposure.hotspot_corridor
      : analysisExposure?.aoi_total?.available
        ? analysisExposure.aoi_total
        : null;
  const activeExp = scanTarget ? (scanTarget.exposure?.available ? scanTarget.exposure : null) : analysisExp;
  const closest: any[] = (activeExp?.named_facilities || []).filter((f: any) => f.category === 'health' || f.category === 'school').slice(0, 4);
  const exposureScopeLabel = scanTarget
    ? tt(`Within the ${scanRadiusKm} km box you chose`, `আপনার বাছাই করা ${scanRadiusKm} কিমি এলাকার মধ্যে`)
    : analysisExposure?.hotspot_corridor?.fallback_to_aoi
      ? tt('Whole watched area', 'পুরো নজরদারি এলাকা')
      : tt('Within 150 m of the changes', 'পরিবর্তনের ১৫০ মিটারের মধ্যে');

  const [from, to] = [analysis?.before?.datetime, analysis?.after?.datetime].map((d) => (d ? dhakaIsoDate(d) : ''));
  const size = (ha?: number | null) => [formatHectares(ha), areaLike(ha, lang)].filter(Boolean).join(', ');
  const period = from && to ? tt(`From ${from} to ${to}. `, `${from} থেকে ${to}। `) : '';
  const summaryText = period + (canalMode
    ? tt(`Water no longer seen on ${size(lossHa)}. The cause is not confirmed. New water on ${size(gainHa)}.`, `${size(lossHa)} জায়গায় পানি আর দেখা যায়নি। কারণ নিশ্চিত নয়। ${size(gainHa)} জায়গায় নতুন পানি।`)
    : tt(`New sandbar or char land: ${size(lossHa)}. Land that became water: ${size(gainHa)}.`, `নতুন চর: ${size(lossHa)}। মাটি থেকে পানি হয়েছে: ${size(gainHa)}।`));
  const many = (v: unknown) => Number(v || 0).toLocaleString('en-US');
  const people = roundPeople(Number(activeExp?.estimated_residents || 0)).toLocaleString('en-US');
  const nearbyText = activeExp
    ? tt(`${exposureScopeLabel}: about ${people} people, ${many(activeExp.buildings)} buildings drawn on the map, ${activeExp.schools || 0} schools, ${activeExp.hospitals_clinics || 0} clinics. They are near the change, not confirmed damaged.`,
      `${exposureScopeLabel}: প্রায় ${people} জন মানুষ, মানচিত্রে আঁকা ${many(activeExp.buildings)}টি ভবন, ${activeExp.schools || 0}টি স্কুল, ${activeExp.hospitals_clinics || 0}টি ক্লিনিক। এগুলো পরিবর্তনের কাছে আছে, ক্ষতি নিশ্চিত নয়।`)
    : '';

  return (
    <aside aria-label="Details for the selected place" className="bg-white border border-surface-line rounded-2xl shadow-sm p-5 flex flex-col justify-between gap-4">
      <div className="space-y-4">
        {region?.caution && !scanTarget && (
          <p role="note" className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs font-semibold text-amber-950">
            {tt(region.caution, region.caution_bn || region.caution)}
          </p>
        )}
        {/* #1 Click-Anywhere Nationwide AI Scanner Card */}
        {scanTarget && (
          <div className="rounded-xl bg-emerald-50/80 border border-emerald-500/40 p-3.5 space-y-2.5 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-2xs font-extrabold text-emerald-700 inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  {tt('Check this spot', 'এই জায়গাটি দেখুন')}
                </div>
                <div className="text-sm font-extrabold text-slate-900 mt-0.5 leading-snug">
                  {tt(scanTarget.suggested_label, scanTarget.suggested_label_bn || scanTarget.suggested_label)}
                </div>
                <div className="text-xs font-mono text-slate-500">
                  {scanTarget.lat.toFixed(4)}°N, {scanTarget.lon.toFixed(4)}°E · {tt(scanTarget.upazila, scanTarget.upazila_bn || scanTarget.upazila)}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearScanTarget}
                className="w-9 h-9 grid place-items-center -m-1.5 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-white/70"
                aria-label={tt('Close this check', 'বন্ধ করুন')}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {scanTarget.waterways.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {scanTarget.waterways.slice(0, 4).map((w) => (
                  <span
                    key={`${w.name}-${w.type}`}
                    className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-2xs font-semibold text-emerald-900"
                  >
                    {w.name}
                  </span>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="font-semibold text-slate-700">
                {tt('Area to check', 'কতটুকু এলাকা')}
                <select
                  value={scanRadiusKm}
                  disabled={scanRunning}
                  onChange={(e) => onChangeScanRadius(Number(e.target.value))}
                  className="mt-1 w-full h-10 px-2 rounded-lg border border-emerald-200 bg-white text-sm font-semibold"
                >
                  <option value={1.5}>{tt('1.5 km (city canal)', '১.৫ কিমি (শহরের খাল)')}</option>
                  <option value={2.5}>{tt('2.5 km (medium)', '২.৫ কিমি (মাঝারি)')}</option>
                  <option value={4.0}>{tt('4 km (big river)', '৪ কিমি (বড় নদী)')}</option>
                </select>
              </label>
              <label className="font-semibold text-slate-700">
                {tt('Image type', 'ছবির ধরন')}
                <select
                  value={scanMode}
                  disabled={scanRunning}
                  onChange={(e) => onChangeScanMode(e.target.value as 'fusion' | 'sar' | 'optical')}
                  className="mt-1 w-full h-10 px-2 rounded-lg border border-emerald-200 bg-white text-sm font-semibold"
                >
                  <option value="fusion">{tt('Photo + radar (best)', 'ছবি + রাডার (সেরা)')}</option>
                  <option value="sar">{tt('Radar only (sees through cloud)', 'শুধু রাডার (মেঘ ভেদ করে)')}</option>
                  <option value="optical">{tt('Photo only', 'শুধু ছবি')}</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={scanRunning}
              onClick={onLaunchAnywhereScan}
              className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-brand-600 text-white text-sm font-bold hover:bg-brand-700 disabled:opacity-55 inline-flex items-center justify-center gap-1.5 shadow-sm"
            >
              {scanMode === 'sar' ? <CloudOff className="w-3.5 h-3.5" /> : <Radio className="w-3.5 h-3.5" />}
              {scanRunning ? tt('Checking satellite images…', 'স্যাটেলাইট ছবি দেখা হচ্ছে…') : tt('Check this spot now', 'এখনই দেখুন')}
            </button>

            {scanStatusNote && (
              <div className="text-xs px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-950 font-medium">
                {scanStatusNote}
              </div>
            )}
          </div>
        )}

        {!scanTarget && scanStatusNote && (
          <div role="status" className="text-xs px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-950 font-medium">
            {scanStatusNote}
          </div>
        )}

        {/* Header */}
        {!scanTarget && (
          <div>
            <div className="text-sm font-semibold text-brand-700">{tt('Selected place', 'বাছাই করা এলাকা')}</div>
            <h2 className="text-lg font-extrabold text-slate-900 mt-0.5">
              {region?.label || tt('Whole of Bangladesh', 'সারা বাংলাদেশ')}
            </h2>
            {region && (
              <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                <MapPin className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                <span>
                  {[region.upazila, region.district].filter((x) => x && !/Nationwide/i.test(String(x))).join(', ')}
                </span>
              </div>
            )}
            {!simple && region?.center && (
              <div className="text-xs font-mono text-slate-500 mt-0.5">
                {Number(region.center[0]).toFixed(4)}°N, {Number(region.center[1]).toFixed(4)}°E ({tt('centre', 'কেন্দ্র')})
              </div>
            )}
          </div>
        )}

        {/* Screening Summary Card */}
        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <span className={`w-2 h-2 rounded-full ${analysis ? 'bg-amber-500' : 'bg-slate-400'}`} />
              {analysis ? (newestCheck ? tt('Latest satellite check', 'সর্বশেষ স্যাটেলাইট পর্যবেক্ষণ') : tt('Older satellite check', 'পুরোনো স্যাটেলাইট পর্যবেক্ষণ')) : tt('No satellite check yet', 'এখনো কোনো পর্যবেক্ষণ নেই')}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/70 text-2xs font-bold text-slate-600">
              {tt('Check on the ground', 'মাঠে যাচাই করুন')}
              <InfoTip text={tt('Satellites give an early warning. Someone should visit the place to confirm it.', 'স্যাটেলাইট আগাম সতর্কতা দেয়। কাউকে গিয়ে নিশ্চিত হতে হবে।')} />
            </span>
          </div>

          {analysis ? (
            <>
              <p className="text-sm leading-relaxed text-ink-soft bg-white border border-surface-line rounded-lg p-3">
                {bnMode ? (
                  <>
                    {analysis.before?.datetime && analysis.after?.datetime && (
                      <>
                        <strong>{dhakaIsoDate(analysis.before?.datetime)}</strong> থেকে{' '}
                        <strong>{dhakaIsoDate(analysis.after?.datetime)}</strong> এর মধ্যে স্যাটেলাইটে{' '}
                      </>
                    )}
                    <strong className="text-red-700">{formatHectares(metrics.water_to_land_change?.area_hectares)}</strong>{' '}
                    {canalMode ? 'এলাকায় আগে পানি ছিল, পরের ছবিতে আর দেখা যায়নি (কারণ নিশ্চিত নয়: মৌসুমি পরিবর্তন, জলজ উদ্ভিদ বা ভরাট)' : 'নতুন চর জেগেছে'} এবং{' '}
                    <strong className="text-cyan-700">{formatHectares(metrics.new_water_extent?.area_hectares)}</strong>{' '}
                    {canalMode ? 'নতুন পানি দেখা গেছে' : 'মাটি থেকে পানি হয়েছে (তীর বা চর)'}
                    {analysisExp
                      ? `। আশেপাশে প্রায় ${roundPeople(Number(analysisExp.estimated_residents || 0)).toLocaleString('en-US')} জন মানুষ থাকে (কাছে, ক্ষতিগ্রস্ত নিশ্চিত নয়)।`
                      : '।'}
                  </>
                ) : (
                  <>
                    {analysis.before?.datetime && analysis.after?.datetime ? (
                      <>
                        Between <strong>{dhakaIsoDate(analysis.before?.datetime)}</strong> and{' '}
                        <strong>{dhakaIsoDate(analysis.after?.datetime)}</strong>, satellites found{' '}
                      </>
                    ) : (
                      <>Satellites found{' '}</>
                    )}
                    <strong className="text-red-700">{formatHectares(metrics.water_to_land_change?.area_hectares)}</strong> of{' '}
                    {canalMode ? 'where water was seen before but not in the later image (cause unconfirmed: seasonal change, plants or filling)' : 'new sandbar or char land'} and{' '}
                    <strong className="text-cyan-700">{formatHectares(metrics.new_water_extent?.area_hectares)}</strong> of{' '}
                    {canalMode ? 'new water' : 'land that became water (riverbank or sandbar)'}
                    {analysisExp
                      ? `. About ${roundPeople(Number(analysisExp.estimated_residents || 0)).toLocaleString('en-US')} people live nearby (near, not confirmed affected).`
                      : '.'}
                  </>
                )}
              </p>

              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <div className="rounded-lg bg-white border border-red-200/70 p-2.5">
                  <div className="text-2xs font-bold text-red-700">
                    {canalMode ? tt('Water no longer seen', 'পানি আর দেখা যায়নি') : tt('New sandbar', 'নতুন চর')}
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {formatHectares(metrics.water_to_land_change?.area_hectares)}
                  </div>
                  <div className="text-2xs text-slate-600">{areaLike(lossHa, lang) || tt('Water turned to land', 'পানি থেকে মাটি')}</div>
                </div>
                <div className="rounded-lg bg-white border border-cyan-200/70 p-2.5">
                  <div className="text-2xs font-bold text-cyan-700">
                    {canalMode ? tt('New water', 'নতুন পানি') : tt('Land became water', 'মাটি থেকে পানি')}
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {formatHectares(metrics.new_water_extent?.area_hectares)}
                  </div>
                  <div className="text-2xs text-slate-600">{areaLike(gainHa, lang) || tt('Land turned to water', 'মাটি থেকে পানি')}</div>
                </div>
              </div>

              <div className="text-xs text-slate-600 flex items-center justify-between pt-1 border-t border-slate-200/70">
                <span>
                  {dhakaIsoDate(analysis.before?.datetime)} → {dhakaIsoDate(analysis.after?.datetime)}
                </span>
                <span className="font-semibold text-slate-700">
                  {coverage != null ? tt(`${coverage}% of the area was clear of cloud`, `এলাকার ${coverage}% মেঘমুক্ত ছিল`) : ''}
                </span>
              </div>
              {!simple && <div className="text-xs text-slate-500">
                {formatAreaMetric(metrics.water_to_land_change)}
              </div>}
              <ListenButton lang={lang} about={tt('what changed', 'কী বদলেছে')} text={summaryText} />
            </>
          ) : loading ? (
            <p className="text-sm text-ink-muted" role="status">
              {tt('Loading the latest satellite check…', 'সর্বশেষ স্যাটেলাইট পর্যবেক্ষণ আনা হচ্ছে…')}
            </p>
          ) : (
            <p className="text-xs text-slate-500">
              {bnMode ? (<>উপরের তালিকা থেকে একটি এলাকা বাছুন, অথবা মানচিত্রের উপরে <strong>যেকোনো জায়গা দেখুন</strong> চেপে যেকোনো নদী বা খালে ক্লিক করুন।</>) : (<>Choose a place from the list at the top, or press <strong>Scan Anywhere</strong> above the map and click on any river or canal.</>)}
            </p>
          )}
        </div>

        {/* #2 Human & Critical Infrastructure Exposure Impact Card */}
        {activeExp && (
          <div className="rounded-xl bg-amber-50/50 border border-amber-900/15 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                <span className="text-sm font-bold text-ink">{tt('Who and what is nearby', 'আশেপাশে কারা ও কী আছে')}</span>
                <InfoTip text={tt('People come from a 2026 population map (WorldPop). Buildings, schools, clinics, roads and embankments come from OpenStreetMap. Counted within 150 m of the changes. Check priority: critical from 43,000 people, 10,000 buildings, or 50 schools and clinics; high from 4,300, 1,000 or 5; moderate from 430, 100 or 1.',
                  'মানুষের সংখ্যা ২০২৬ সালের জনসংখ্যা মানচিত্র (ওয়ার্ল্ডপপ) থেকে। ভবন, স্কুল, ক্লিনিক, রাস্তা ও বাঁধ ওপেনস্ট্রিটম্যাপ থেকে। পরিবর্তনের ১৫০ মিটারের মধ্যে গোনা। যাচাইয়ের অগ্রাধিকার: ৪৩,০০০ মানুষ, ১০,০০০ ভবন বা ৫০টি স্কুল ও ক্লিনিক হলে অতি উচ্চ; ৪,৩০০, ১,০০০ বা ৫ হলে উচ্চ; ৪৩০, ১০০ বা ১ হলে মাঝারি।')} />
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${
                  RISK_BADGE[activeExp.risk_tier] || 'bg-slate-600 text-white'
                }`}
              >
                {bnMode ? `যাচাইয়ের অগ্রাধিকার: ${({ critical: 'অতি উচ্চ', high: 'উচ্চ', moderate: 'মাঝারি', low: 'কম' } as Record<string, string>)[activeExp.risk_tier] || activeExp.risk_tier}` : `Check priority: ${activeExp.risk_tier}`}
              </span>
            </div>

            <div className="text-2xs text-slate-600">{exposureScopeLabel}. {activeExp.residents_source === 'worldpop_2026' ? tt('People: 2026 population map. The rest: OpenStreetMap.', 'মানুষ: ২০২৬ সালের জনসংখ্যা মানচিত্র। বাকি সব: ওপেনস্ট্রিটম্যাপ।') : tt('Source: OpenStreetMap.', 'উৎস: ওপেনস্ট্রিটম্যাপ।')}{' '}
              {tt('These are near the change, not confirmed damaged. The priority says where to check first.', 'এগুলো পরিবর্তনের কাছে আছে, ক্ষতি নিশ্চিত নয়। অগ্রাধিকার বলে কোথায় আগে যাচাই করবেন।')}</div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-2xs font-semibold text-slate-500 inline-flex items-center gap-1">
                  <Building2 className="w-3 h-3 text-amber-700" /> {tt('Buildings on the map', 'মানচিত্রে আঁকা ভবন')}
                </div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {Number(activeExp.buildings || 0).toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-2xs font-semibold text-slate-500 inline-flex items-center gap-1">
                  <Users className="w-3 h-3 text-red-600" /> {tt('People (estimate)', 'মানুষ (আনুমানিক)')}
                </div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  ~{people}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-2xs font-semibold text-slate-500 inline-flex items-center gap-1">
                  <GraduationCap className="w-3 h-3 text-indigo-600" /> {tt('Schools / clinics', 'স্কুল / ক্লিনিক')}
                </div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {activeExp.schools || 0} / {activeExp.hospitals_clinics || 0}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-2xs font-semibold text-slate-500">{tt('Roads / embankments', 'রাস্তা / বাঁধ')}</div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {activeExp.road_km || 0} km · {activeExp.embankments || 0}
                </div>
              </div>
            </div>

            <ListenButton lang={lang} about={tt('who is nearby', 'আশেপাশে কারা')} text={nearbyText} />
            {(activeExp.buildings || 0) * 20 < (activeExp.estimated_residents || 1) && (
              <div className="text-2xs text-slate-600">
                {tt('Few or no buildings are drawn on OpenStreetMap here. In reality there are more, and there may be more schools and clinics too.', 'ওপেনস্ট্রিটম্যাপে এখানে খুব কম ভবন আঁকা আছে বা নেই। বাস্তবে আরও আছে, স্কুল ও ক্লিনিকও বেশি থাকতে পারে।')}
              </div>
            )}

            {closest.length > 0 && (
              <div className="pt-1.5 border-t border-amber-200/60 space-y-1">
                <div className="text-2xs font-bold text-amber-900">{scanTarget ? tt('Schools and clinics nearest the spot', 'জায়গাটির কাছের স্কুল ও ক্লিনিক') : tt('Schools and clinics nearest a change', 'পরিবর্তনের সবচেয়ে কাছের স্কুল ও ক্লিনিক')}</div>
                {closest.map((f: any, idx: number) => (
                  <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 break-words text-slate-800 font-medium">
                      {bnMode ? f.name_bn || f.name : f.name}{' '}
                      <span className="text-slate-500">({tt(...(FACILITY[f.subtype] || (f.category === 'school' ? FACILITY.school : FACILITY.clinic)))})</span>
                    </span>
                    <span className="text-2xs font-mono text-slate-500 shrink-0">{f.distance_m} m</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Quick Actions */}
        <div className={simple ? '' : 'grid grid-cols-2 gap-2'}>
          {!simple && <button
            type="button"
            disabled={!analysis || mlRunning}
            onClick={onRunMl}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-violet-700 text-white text-sm font-semibold hover:bg-violet-700 disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {mlRunning ? tt('Working…', 'চলছে…') : tt('Run AI check', 'এআই দিয়ে দেখুন')}
          </button>}
          <button
            type="button"
            disabled={!analysis}
            onClick={onOpenReports}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" />
            {tt('PDF report', 'পিডিএফ রিপোর্ট')}
          </button>
        </div>
      </div>

      {/* Footer export */}
      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
        <span>{tt('Satellite screening, not an official warning.', 'স্যাটেলাইট পর্যবেক্ষণ, সরকারি সতর্কতা নয়।')}</span>
        {!simple && <button
          type="button"
          disabled={!analysis}
          onClick={onExportGeoJson}
          className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700 disabled:opacity-40"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          {tt('Map file (GeoJSON)', 'মানচিত্র ফাইল (GeoJSON)')}
        </button>}
      </div>
    </aside>
  );
}
