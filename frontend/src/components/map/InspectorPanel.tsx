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
  Volume2,
  X,
} from 'lucide-react';
import { InfoTip } from '../common/InfoTip';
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
  mlRunning: boolean;
  onChangeScanRadius: (km: number) => void;
  onChangeScanMode: (mode: 'fusion' | 'sar' | 'optical') => void;
  onLaunchAnywhereScan: () => void;
  onClearScanTarget: () => void;
  onRunMl: () => void;
  onOpenReports: () => void;
  onExportGeoJson: () => void;
}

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
  const tt = (en: string, bn: string) => (bnMode ? bn : en);
  const canalMode = activeModule === 'canalwatch';
  const metrics = analysis?.metrics || {};
  const coverage = analysis?.data_quality?.area_coverage_percent;
  const banglaAdvisory =
    'এখানে যাচাইকৃত পূর্বাভাস বা ফসলের পরামর্শ নেই। যেকোনো নদীভাঙন বা খাল ভরাটের পরিবর্তন মাঠ পর্যায়ে যাচাই করুন।';

  const speakBangla = () => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(banglaAdvisory);
    u.lang = 'bn-BD';
    u.rate = 0.92;
    window.speechSynthesis.speak(u);
  };

  // Prefer clicked Scan-Anywhere exposure if active, otherwise hotspot-corridor exposure of active analysis
  const activeExp = scanTarget?.exposure?.available
    ? scanTarget.exposure
    : analysisExposure?.hotspot_corridor?.available
      ? analysisExposure.hotspot_corridor
      : analysisExposure?.aoi_total?.available
        ? analysisExposure.aoi_total
        : null;
  const exposureScopeLabel = scanTarget
    ? tt(`Within the ${scanRadiusKm} km box you chose`, `আপনার বাছাই করা ${scanRadiusKm} কিমি এলাকার মধ্যে`)
    : analysisExposure?.hotspot_corridor?.fallback_to_aoi
      ? tt('Whole watched area', 'পুরো নজরদারি এলাকা')
      : tt('Within 150 m of the changes', 'পরিবর্তনের ১৫০ মিটারের মধ্যে');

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
            {region?.center && (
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
              {analysis ? tt('Latest satellite check', 'সর্বশেষ স্যাটেলাইট পর্যবেক্ষণ') : tt('No satellite check yet', 'এখনো কোনো পর্যবেক্ষণ নেই')}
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
                    {activeExp
                      ? `। আশেপাশে ${Number(activeExp.buildings || 0).toLocaleString()}টি ভবন ও ${activeExp.schools || 0}টি স্কুল আছে (কাছে, ক্ষতিগ্রস্ত নিশ্চিত নয়)।`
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
                    {activeExp
                      ? `. ${Number(activeExp.buildings || 0).toLocaleString()} buildings and ${activeExp.schools || 0} school(s) are nearby (near, not confirmed affected).`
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
                  <div className="text-2xs text-slate-600">{tt('Water turned to land', 'পানি থেকে মাটি')}</div>
                </div>
                <div className="rounded-lg bg-white border border-cyan-200/70 p-2.5">
                  <div className="text-2xs font-bold text-cyan-700">
                    {canalMode ? tt('New water', 'নতুন পানি') : tt('Land became water', 'মাটি থেকে পানি')}
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {formatHectares(metrics.new_water_extent?.area_hectares)}
                  </div>
                  <div className="text-2xs text-slate-600">{tt('Land turned to water', 'মাটি থেকে পানি')}</div>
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
              <div className="text-xs text-slate-500">
                {formatAreaMetric(metrics.water_to_land_change)}
              </div>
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
                <InfoTip text="Counts buildings, schools, clinics, roads and embankments from OpenStreetMap within 150 m of the changes." />
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-2xs font-extrabold capitalize ${
                  RISK_BADGE[activeExp.risk_tier] || 'bg-slate-600 text-white'
                }`}
              >
                {bnMode ? `যাচাইয়ের অগ্রাধিকার: ${({ critical: 'অতি উচ্চ', high: 'উচ্চ', moderate: 'মাঝারি', low: 'কম' } as Record<string, string>)[activeExp.risk_tier] || activeExp.risk_tier}` : `Check priority: ${activeExp.risk_tier}`}
              </span>
            </div>

            <div className="text-2xs text-slate-600">{exposureScopeLabel}. {tt('Source: OpenStreetMap.', 'উৎস: ওপেনস্ট্রিটম্যাপ।')}{' '}
              {tt('These are near the change, not confirmed damaged. The priority says where to check first.', 'এগুলো পরিবর্তনের কাছে আছে, ক্ষতি নিশ্চিত নয়। অগ্রাধিকার বলে কোথায় আগে যাচাই করবেন।')}</div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-2xs font-semibold text-slate-500 inline-flex items-center gap-1">
                  <Building2 className="w-3 h-3 text-amber-700" /> {tt('Buildings', 'ভবন')}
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
                  ~{Number(activeExp.estimated_residents || 0).toLocaleString()}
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

            {Array.isArray(activeExp.named_facilities) && activeExp.named_facilities.length > 0 && (
              <div className="pt-1.5 border-t border-amber-200/60 space-y-1">
                <div className="text-2xs font-bold text-amber-900">{tt('Closest schools and clinics', 'কাছের স্কুল ও ক্লিনিক')}</div>
                {activeExp.named_facilities.slice(0, 4).map((f: any, idx: number) => (
                  <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-slate-800 font-medium">
                      {f.name} <span className="text-slate-500">({f.category})</span>
                    </span>
                    <span className="text-2xs font-mono text-slate-500 shrink-0">{f.distance_m} m</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Quick Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!analysis || mlRunning}
            onClick={onRunMl}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-violet-700 text-white text-sm font-semibold hover:bg-violet-700 disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {mlRunning ? tt('Working…', 'চলছে…') : tt('Run AI check', 'এআই দিয়ে দেখুন')}
          </button>
          <button
            type="button"
            disabled={!analysis}
            onClick={onOpenReports}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" />
            {tt('PDF report', 'পিডিএফ রিপোর্ট')}
          </button>
        </div>

        {/* Bangla Field Advisory */}
        <div className="rounded-xl bg-emerald-50/70 border border-emerald-900/10 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-emerald-950">{tt('Message in Bangla', 'বাংলায় বার্তা')}</span>
            <span className="text-2xs font-bold px-2 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200">
              বাংলা · BN
            </span>
          </div>
          <p className="text-sm leading-relaxed text-emerald-950" lang="bn">
            {banglaAdvisory}
          </p>
          <button
            type="button"
            onClick={speakBangla}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-emerald-200 text-sm font-semibold text-emerald-900 hover:bg-emerald-100/60"
          >
            <Volume2 className="w-3.5 h-3.5" />
            {tt('Listen', 'শুনুন')}
          </button>
        </div>
      </div>

      {/* Footer export */}
      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
        <span>{tt('Satellite screening, not an official warning.', 'স্যাটেলাইট পর্যবেক্ষণ, সরকারি সতর্কতা নয়।')}</span>
        <button
          type="button"
          disabled={!analysis}
          onClick={onExportGeoJson}
          className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700 disabled:opacity-40"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          {tt('Map file (GeoJSON)', 'মানচিত্র ফাইল (GeoJSON)')}
        </button>
      </div>
    </aside>
  );
}
