import { Download, FileArchive, FileJson, FileText, Layers, X } from 'lucide-react';
import type { AnalysisSummary, RegionItem } from '../../types/canalwatch';
import { dhakaIsoDate, formatHectares } from '../../utils/format';

interface EvidenceModalProps {
  open: boolean;
  region: RegionItem | null;
  analysis: AnalysisSummary | null;
  onClose: () => void;
  onExportGeoJson: () => void;
}

export function EvidenceModal({ open, region, analysis, onClose, onExportGeoJson }: EvidenceModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs grid place-items-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-brand-600">
              HydroLens Report &amp; Export
            </div>
            <h3 className="text-base font-extrabold text-slate-900">Download Evidence Package</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-slate-100 grid place-items-center text-slate-500"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200/70">
            <div>
              <span className="text-slate-500 block">Selected Site</span>
              <strong className="text-slate-900">{region?.label || '—'}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">Satellite Dates</span>
              <strong className="text-slate-900">
                {analysis
                  ? `${dhakaIsoDate(analysis.before?.datetime)} → ${dhakaIsoDate(analysis.after?.datetime)}`
                  : 'No analysis'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">Lost Water / Fill Area</span>
              <strong className="text-red-700">
                {formatHectares(analysis?.metrics?.water_to_land_change?.area_hectares)}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">New Water Area</span>
              <strong className="text-cyan-700">
                {formatHectares(analysis?.metrics?.new_water_extent?.area_hectares)}
              </strong>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed bg-amber-50 border border-amber-200/80 rounded-xl p-3">
            <strong>Note:</strong> This package summarizes paired public satellite scenes and AI change detections.
            Confirm hotspots in the field before official enforcement or legal action.
          </p>

          {analysis ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/report.pdf`}
                className="px-3.5 py-2.5 rounded-xl bg-brand-600 text-white hover:bg-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>
                  <span className="block text-xs font-bold leading-tight">PDF Summary</span>
                  <span className="block text-[10px] text-emerald-100">Printable review report</span>
                </span>
              </a>
              <button
                type="button"
                onClick={onExportGeoJson}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <FileJson className="w-4 h-4 shrink-0 text-brand-600" />
                <span>
                  <span className="block text-xs font-bold leading-tight">Map Polygons</span>
                  <span className="block text-[10px] text-slate-500">GeoJSON for QGIS / GIS</span>
                </span>
              </button>
              <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/raster`}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <Layers className="w-4 h-4 shrink-0 text-cyan-700" />
                <span>
                  <span className="block text-xs font-bold leading-tight">Satellite Image</span>
                  <span className="block text-[10px] text-slate-500">Multi-band GeoTIFF raster</span>
                </span>
              </a>
              <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/review-bundle.zip`}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <FileArchive className="w-4 h-4 shrink-0 text-slate-600" />
                <span>
                  <span className="block text-xs font-bold leading-tight">All Files ZIP</span>
                  <span className="block text-[10px] text-slate-500">PDF + GeoJSON + Metadata</span>
                </span>
              </a>
            </div>
          ) : (
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <Download className="w-4 h-4" />
              Run or select a paired-scene analysis first to enable downloads.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
