import { useEffect, useState } from 'react';
import { Download, FileArchive, FileJson, FileText, Layers, X } from 'lucide-react';
import type { AnalysisSummary, RegionItem } from '../../types/canalwatch';
import { api, type AreaPage } from '../../api/client';
import { AreaDownloads } from '../area/AreaDownloads';
import { say } from '../../i18n/localise';
import { useSimple } from '../../utils/viewMode';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { dhakaIsoDate, formatHectares } from '../../utils/format';

interface EvidenceModalProps {
  open: boolean;
  region: RegionItem | null;
  analysis: AnalysisSummary | null;
  onClose: () => void;
  onExportGeoJson: () => void;
  onOpenData: () => void;
}

export function EvidenceModal({ open, region, analysis, onClose, onExportGeoJson, onOpenData }: EvidenceModalProps) {
  const boxRef = useDialogFocus<HTMLDivElement>(open, onClose);
  const simple = useSimple();
  const [area, setArea] = useState<AreaPage | null>(null);
  const placeId = region?.id;
  useEffect(() => {
    setArea(null);
    if (!open || !placeId) return;
    let cancelled = false;
    api.getArea(`place:${placeId}`).then((a) => { if (!cancelled) setArea(a); }).catch(() => {});
    return () => { cancelled = true; };
  }, [open, placeId]);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 grid place-items-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={boxRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="evidence-title"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[92dvh] overflow-y-auto focus:outline-none">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 id="evidence-title" className="text-lg font-bold text-ink">Download reports</h2>
            {say('en', '') && <p className="text-sm text-ink-muted" lang="bn">রিপোর্ট ডাউনলোড</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl hover:bg-surface-sunk grid place-items-center text-ink-muted"
            aria-label={say('Close · বন্ধ করুন', 'বন্ধ করুন')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm bg-slate-50 p-3.5 rounded-xl border border-slate-200/70">
            <div>
              <span className="text-slate-600 block">Place · <span lang="bn">এলাকা</span></span>
              <strong className="text-slate-900">{region?.label || '—'}</strong>
            </div>
            <div>
              <span className="text-slate-600 block">Dates compared · <span lang="bn">তারিখ</span></span>
              <strong className="text-slate-900">
                {analysis
                  ? `${dhakaIsoDate(analysis.before?.datetime)} → ${dhakaIsoDate(analysis.after?.datetime)}`
                  : 'No analysis'}
              </strong>
            </div>
            <div>
              <span className="text-slate-600 block">Water became land · <span lang="bn">পানি থেকে মাটি</span></span>
              <strong className="text-red-700">
                {formatHectares(analysis?.metrics?.water_to_land_change?.area_hectares)}
              </strong>
            </div>
            <div>
              <span className="text-slate-600 block">Land became water · <span lang="bn">মাটি থেকে পানি</span></span>
              <strong className="text-cyan-700">
                {formatHectares(analysis?.metrics?.new_water_extent?.area_hectares)}
              </strong>
            </div>
          </div>

          <div className="text-sm text-ink-soft leading-relaxed bg-amber-50 border border-amber-200 rounded-xl p-3">
            {say('en', '') && (
              <p>
                <strong>Early warning only.</strong> Check the places on the ground before any official or legal action.
              </p>
            )}
            <p lang="bn">
              <strong>এটি শুধু প্রাথমিক সতর্কতা।</strong> সরকারি বা আইনি ব্যবস্থার আগে মাঠে যাচাই করুন।
            </p>
          </div>

          {analysis ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/report.pdf`}
                className="px-3.5 py-2.5 rounded-xl bg-brand-600 text-white hover:bg-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>
                  <span className="block text-sm font-bold leading-tight">PDF report</span>
                  <span className="block text-xs text-emerald-50">Summary in English and Bangla, then technical details</span>
                </span>
              </a>
              <button
                type="button"
                onClick={onExportGeoJson}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <FileJson className="w-4 h-4 shrink-0 text-brand-600" />
                <span>
                  <span className="block text-sm font-bold leading-tight">Map shapes</span>
                  <span className="block text-xs text-slate-600">{simple ? 'File for map programs' : 'GeoJSON file for QGIS or Google Earth'}</span>
                </span>
              </button>
              <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/raster`}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <Layers className="w-4 h-4 shrink-0 text-cyan-700" />
                <span>
                  <span className="block text-sm font-bold leading-tight">Satellite image</span>
                  <span className="block text-xs text-slate-600">{simple ? 'Large file for map experts' : 'GeoTIFF file for GIS experts'}</span>
                </span>
              </a>
              <a
                href={`/api/v1/analyses/${encodeURIComponent(analysis.id)}/review-bundle.zip`}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 hover:border-brand-600 hover:text-brand-700 inline-flex items-center gap-2.5 text-left"
              >
                <FileArchive className="w-4 h-4 shrink-0 text-slate-600" />
                <span>
                  <span className="block text-sm font-bold leading-tight">Everything (ZIP)</span>
                  <span className="block text-xs text-slate-600">PDF, map shapes and details together</span>
                </span>
              </a>
            </div>
          ) : (
            <div className="text-sm text-slate-600 flex flex-wrap items-center gap-2">
              <Download className="w-4 h-4" aria-hidden="true" />
              Choose a place with a satellite check first. · <span lang="bn">আগে একটি এলাকা বাছুন।</span>
            </div>
          )}
          {area && (area.banks || area.ponds) && (
            <div className="space-y-2">
              <h3 className="text-base font-bold text-ink">{say('For field visits and meetings', 'মাঠে দেখা ও সভার জন্য')}</h3>
              <AreaDownloads area={area} lang={say('en', 'bn') as 'en' | 'bn'} />
            </div>
          )}
          <button type="button" onClick={onOpenData} className="w-full min-h-[44px] px-3.5 rounded-xl border border-brand-600 text-brand-700 text-sm font-semibold hover:bg-brand-50">
            {say('Open data and addresses for map programs', 'উন্মুক্ত তথ্য ও মানচিত্রের প্রোগ্রামের ঠিকানা')}
          </button>
        </div>
      </div>
    </div>
  );
}
