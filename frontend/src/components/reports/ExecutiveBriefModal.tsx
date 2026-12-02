import { Printer, X } from 'lucide-react';
import type { AnalysisSummary, ModuleId, RegionItem } from '../../types/canalwatch';
import { dhakaIsoDate, formatAreaMetric } from '../../utils/format';

interface ExecutiveBriefModalProps {
  open: boolean;
  region: RegionItem | null;
  activeModule: ModuleId;
  analysis: AnalysisSummary | null;
  onClose: () => void;
}

export function ExecutiveBriefModal({
  open,
  region,
  activeModule,
  analysis,
  onClose,
}: ExecutiveBriefModalProps) {
  if (!open) return null;

  const metrics = analysis?.metrics || {};
  const canalMode = activeModule === 'canalwatch';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs grid place-items-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full overflow-hidden print:shadow-none print:border-0">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between print:hidden">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-brand-600">
              1-Page Printable Brief
            </div>
            <h3 className="text-base font-extrabold text-slate-900">HydroLens Executive Screening Summary</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg hover:bg-slate-100 grid place-items-center text-slate-500"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable 1-page brief body */}
        <div className="p-6 space-y-5 text-slate-900">
          <div className="flex items-start justify-between border-b-2 border-brand-600 pb-3">
            <div>
              <div className="text-lg font-extrabold tracking-tight">
                Hydro<span className="text-brand-600">Lens</span> · {canalMode ? 'CanalWatch' : 'CharLife'}
              </div>
              <div className="text-xs text-slate-500">
                Bangladesh Satellite Waterway &amp; Riverbank Screening System
              </div>
            </div>
            <div className="text-right text-xs">
              <div className="font-bold text-amber-700 uppercase">Preliminary Screen</div>
              <div className="text-slate-500">Generated {dhakaIsoDate(new Date().toISOString())} (BDT)</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Pilot Area</div>
              <div className="font-extrabold text-sm mt-0.5">{region?.label || 'Bangladesh'}</div>
              <div className="text-slate-600">
                {region?.upazila}, {region?.district}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Paired Satellite Window</div>
              <div className="font-extrabold text-sm mt-0.5">
                {analysis
                  ? `${dhakaIsoDate(analysis.before?.datetime)} → ${dhakaIsoDate(analysis.after?.datetime)}`
                  : 'No analysis selected'}
              </div>
              <div className="text-slate-600">
                Sensor: {analysis?.after?.collection || '—'} · Valid overlap:{' '}
                {analysis?.data_quality?.area_coverage_percent ?? '—'}%
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Detected Surface-Water Change Summary
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-red-200 bg-red-50/50">
                <div className="font-bold text-red-800">
                  {canalMode ? 'Suspected Fill (Water → Land)' : 'Exposed Char / Sediment (Water → Land)'}
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {formatAreaMetric(metrics.water_to_land_change)}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-cyan-200 bg-cyan-50/50">
                <div className="font-bold text-cyan-800">
                  {canalMode ? 'New Water Extent (Land → Water)' : 'New Water / Bank Cut (Land → Water)'}
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {formatAreaMetric(metrics.new_water_extent)}
                </div>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs space-y-1">
            <div className="font-bold text-emerald-900">বাংলা মাঠ পর্যায়ের বার্তা (Field Advisory · BN)</div>
            <p className="text-emerald-950" lang="bn">
              এই প্রতিবেদনটি পাবলিক স্যাটেলাইট চিত্রের প্রাথমিক বিশ্লেষণ। এটি কোনো সরকারি বন্যা সতর্কতা বা আইনি সীমানা
              নয়। যেকোনো পরিবর্তন স্থানীয়ভাবে মাঠ পর্যায়ে যাচাই করুন।
            </p>
          </div>

          <div className="text-[11px] text-slate-500 border-t border-slate-200 pt-3 leading-relaxed">
            <strong>Method &amp; Limitations:</strong> Derived from public Sentinel-2 / Landsat / Sentinel-1 scenes,
            JRC Global Surface Water annual history (1984–2021) and monthly history (2022–2024), HydroRIVERS, and OpenStreetMap context. Optional 12-channel PyTorch
            U-Net predictions are pretrained on ESA WorldCover 10 m (CC BY 4.0). Not a substitute for official FFWC /
            BWDB warnings or DLRS cadastral surveys.
          </div>
        </div>
      </div>
    </div>
  );
}
