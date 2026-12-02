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
  exposure: any;
}

interface InspectorPanelProps {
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
  critical: 'bg-red-600 text-white',
  high: 'bg-amber-500 text-white',
  moderate: 'bg-cyan-600 text-white',
  low: 'bg-emerald-600 text-white',
};

export function InspectorPanel({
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
    ? `Selected ${scanRadiusKm} km scan box`
    : analysisExposure?.hotspot_corridor?.fallback_to_aoi
      ? 'Full pilot monitoring AOI'
      : '150 m hotspot risk corridor';

  return (
    <aside className="bg-white border border-emerald-950/10 rounded-2xl shadow-sm p-5 flex flex-col justify-between gap-4">
      <div className="space-y-4">
        {/* #1 Click-Anywhere Nationwide AI Scanner Card */}
        {scanTarget && (
          <div className="rounded-xl bg-emerald-50/80 border border-emerald-500/40 p-3.5 space-y-2.5 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  Nationwide Click-Anywhere Scan
                </div>
                <div className="text-sm font-extrabold text-slate-900 mt-0.5 leading-snug">
                  {scanTarget.suggested_label}
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  {scanTarget.lat.toFixed(4)}°N, {scanTarget.lon.toFixed(4)}°E · {scanTarget.upazila}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearScanTarget}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-white/70"
                aria-label="Clear scan target"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {scanTarget.waterways.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {scanTarget.waterways.slice(0, 4).map((w) => (
                  <span
                    key={`${w.name}-${w.type}`}
                    className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-[10px] font-semibold text-emerald-900"
                  >
                    {w.name}
                  </span>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="font-semibold text-slate-700">
                Scan radius
                <select
                  value={scanRadiusKm}
                  disabled={scanRunning}
                  onChange={(e) => onChangeScanRadius(Number(e.target.value))}
                  className="mt-0.5 w-full h-7 px-2 rounded-lg border border-emerald-200 bg-white text-[11px] font-semibold"
                >
                  <option value={1.5}>1.5 km (Urban khal)</option>
                  <option value={2.5}>2.5 km (Balanced)</option>
                  <option value={4.0}>4.0 km (Major river)</option>
                </select>
              </label>
              <label className="font-semibold text-slate-700">
                Sensor mode
                <select
                  value={scanMode}
                  disabled={scanRunning}
                  onChange={(e) => onChangeScanMode(e.target.value as 'fusion' | 'sar' | 'optical')}
                  className="mt-0.5 w-full h-7 px-2 rounded-lg border border-emerald-200 bg-white text-[11px] font-semibold"
                >
                  <option value="fusion">Optical + SAR Fusion</option>
                  <option value="sar">Cloud-Proof SAR Radar</option>
                  <option value="optical">Sentinel-2 Optical</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={scanRunning}
              onClick={onLaunchAnywhereScan}
              className="w-full py-2 px-3 rounded-xl bg-emerald-600 text-white text-xs font-extrabold hover:bg-emerald-700 disabled:opacity-55 inline-flex items-center justify-center gap-1.5 shadow-sm"
            >
              {scanMode === 'sar' ? <CloudOff className="w-3.5 h-3.5" /> : <Radio className="w-3.5 h-3.5" />}
              {scanRunning ? 'Scanning satellite + AI…' : 'Launch Live AI Scan Here'}
            </button>

            {scanStatusNote && (
              <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-950 font-medium">
                {scanStatusNote}
              </div>
            )}
          </div>
        )}

        {/* Header */}
        {!scanTarget && (
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-brand-600">
              Selected Watch Area
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 mt-0.5">
              {region?.label || 'Bangladesh Overview'}
            </h2>
            {region && (
              <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                <MapPin className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                <span>
                  {region.upazila}, {region.district}
                </span>
              </div>
            )}
            {region?.center && (
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {Number(region.center[0]).toFixed(4)}°N, {Number(region.center[1]).toFixed(4)}°E · approx center
              </div>
            )}
          </div>
        )}

        {/* Screening Summary Card */}
        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <span className={`w-2 h-2 rounded-full ${analysis ? 'bg-amber-500' : 'bg-slate-400'}`} />
              {analysis ? 'Latest Satellite Check' : 'No satellite check loaded'}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/70 text-[10px] font-bold text-slate-600">
              Needs Field Check
              <InfoTip text="Satellite detections are early indicators and should be confirmed on the ground." />
            </span>
          </div>

          {analysis ? (
            <>
              <p className="text-[11px] leading-relaxed text-slate-700 bg-white border border-slate-200/80 rounded-lg p-2.5">
                Between <strong>{dhakaIsoDate(analysis.before?.datetime)}</strong> and{' '}
                <strong>{dhakaIsoDate(analysis.after?.datetime)}</strong>, satellites detected{' '}
                <strong className="text-red-700">{formatHectares(metrics.water_to_land_change?.area_hectares)}</strong> of{' '}
                {canalMode ? 'lost canal water (suspected filling/blockage)' : 'newly exposed sandbar / char'} and{' '}
                <strong className="text-cyan-700">{formatHectares(metrics.new_water_extent?.area_hectares)}</strong> of{' '}
                {canalMode ? 'new water' : 'riverbank cut / new water'}
                {activeExp
                  ? ` near ${Number(activeExp.buildings || 0).toLocaleString()} buildings and ${activeExp.schools || 0} school(s).`
                  : '.'}
              </p>

              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <div className="rounded-lg bg-white border border-red-200/70 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-red-700">
                    {canalMode ? 'Suspected Fill' : 'Exposed Sandbar'}
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {formatHectares(metrics.water_to_land_change?.area_hectares)}
                  </div>
                  <div className="text-[10px] text-slate-500">Water turned to land</div>
                </div>
                <div className="rounded-lg bg-white border border-cyan-200/70 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-cyan-700">
                    {canalMode ? 'New Water' : 'New Water / Cut'}
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-0.5">
                    {formatHectares(metrics.new_water_extent?.area_hectares)}
                  </div>
                  <div className="text-[10px] text-slate-500">Land turned to water</div>
                </div>
              </div>

              <div className="text-[11px] text-slate-600 flex items-center justify-between pt-1 border-t border-slate-200/70">
                <span>
                  {dhakaIsoDate(analysis.before?.datetime)} → {dhakaIsoDate(analysis.after?.datetime)}
                </span>
                <span className="font-semibold text-slate-700">
                  {coverage != null ? `${coverage}% cloud-free overlap` : 'Overlap N/A'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                {formatAreaMetric(metrics.water_to_land_change)}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Select a pilot area, or click <strong>Scan Anywhere</strong> above the map to screen any river or canal in Bangladesh.
            </p>
          )}
        </div>

        {/* #2 Human & Critical Infrastructure Exposure Impact Card */}
        {activeExp && (
          <div className="rounded-xl bg-amber-50/50 border border-amber-900/15 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                <span className="text-xs font-extrabold text-slate-900">Human &amp; Infrastructure Exposure</span>
                <InfoTip text="Counts real OpenStreetMap buildings, schools, clinics, roads, and flood embankments within 150 m of detected changes." />
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wide ${
                  RISK_BADGE[activeExp.risk_tier] || 'bg-slate-600 text-white'
                }`}
              >
                {activeExp.risk_tier} risk
              </span>
            </div>

            <div className="text-[10px] text-slate-500">{exposureScopeLabel} · Bangladesh OSM Buildings &amp; Facilities</div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                  <Building2 className="w-3 h-3 text-amber-700" /> Nearby Buildings
                </div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {Number(activeExp.buildings || 0).toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                  <Users className="w-3 h-3 text-red-600" /> People Nearby (est.)
                </div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  ~{Number(activeExp.estimated_residents || 0).toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                  <GraduationCap className="w-3 h-3 text-indigo-600" /> Schools &amp; Clinics
                </div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {activeExp.schools || 0} / {activeExp.hospitals_clinics || 0}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-amber-200/70 p-2">
                <div className="text-[10px] font-semibold text-slate-500">Roads &amp; Embankments</div>
                <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {activeExp.road_km || 0} km · {activeExp.embankments || 0}
                </div>
              </div>
            </div>

            {Array.isArray(activeExp.named_facilities) && activeExp.named_facilities.length > 0 && (
              <div className="pt-1.5 border-t border-amber-200/60 space-y-1">
                <div className="text-[10px] font-bold uppercase text-amber-900">Nearest Critical Facilities</div>
                {activeExp.named_facilities.slice(0, 4).map((f: any, idx: number) => (
                  <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-slate-800 font-medium">
                      {f.name} <span className="text-slate-400">({f.category})</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">{f.distance_m} m</span>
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
            className="px-3 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold hover:bg-violet-700 disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {mlRunning ? 'Scanning…' : 'Run AI Scan'}
          </button>
          <button
            type="button"
            disabled={!analysis}
            onClick={onOpenReports}
            className="px-3 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF Evidence
          </button>
        </div>

        {/* Bangla Field Advisory */}
        <div className="rounded-xl bg-emerald-50/70 border border-emerald-900/10 p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-950">Bangla Field Message</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200">
              বাংলা · BN
            </span>
          </div>
          <p className="text-xs leading-relaxed text-emerald-950/90" lang="bn">
            {banglaAdvisory}
          </p>
          <button
            type="button"
            onClick={speakBangla}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/60"
          >
            <Volume2 className="w-3.5 h-3.5" />
            Listen (Bangla TTS)
          </button>
        </div>
      </div>

      {/* Footer export */}
      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>Public satellite screen · not an official warning</span>
        <button
          type="button"
          disabled={!analysis}
          onClick={onExportGeoJson}
          className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700 disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" />
          GeoJSON
        </button>
      </div>
    </aside>
  );
}
