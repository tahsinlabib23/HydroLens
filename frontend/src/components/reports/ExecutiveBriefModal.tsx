/** @jsxImportSource react */
// The printed page shows both languages, so it does not pass through src/i18n.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import type { AnalysisSummary, ModuleId, RegionItem } from '../../types/canalwatch';
import { dhakaIsoDate } from '../../utils/format';
import { say } from '../../i18n/localise';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface ExecutiveBriefModalProps {
  open: boolean;
  region: RegionItem | null;
  activeModule: ModuleId;
  analysis: AnalysisSummary | null;
  onClose: () => void;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const bnNum = (s: string) => s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);

function landUnits(m2: number | undefined | null) {
  const v = Number(m2 || 0);
  return {
    ha: (v / 10000).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }),
    decimal: Math.round(v / 40.47).toLocaleString('en-US'),
    katha: Math.round(v / 66.9).toLocaleString('en-US'),
  };
}

/** One-page printable summary in English and Bangla. Only this sheet is printed. */
export function ExecutiveBriefModal({ open, region, activeModule, analysis, onClose }: ExecutiveBriefModalProps) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('printing-brief');
    return () => {
      document.body.classList.remove('printing-brief');
    };
  }, [open]);
  const sheetRef = useDialogFocus<HTMLDivElement>(open, onClose);

  if (!open) return null;

  const metrics = analysis?.metrics || {};
  const canalMode = activeModule === 'canalwatch';
  const place = [region?.upazila, region?.district].filter((x) => x && !/Nationwide/i.test(String(x))).join(', ');
  const before = dhakaIsoDate(analysis?.before?.datetime);
  const after = dhakaIsoDate(analysis?.after?.datetime);
  const today = dhakaIsoDate(new Date().toISOString());
  const clear = analysis?.data_quality?.area_coverage_percent;

  const rows: Array<{ key: string; en: string; enHint: string; bn: string; bnHint: string; tone: string }> = [
    {
      key: 'water_to_land_change',
      en: 'Water that became land',
      enHint: canalMode ? 'canal or pond filled, or shrinking' : 'new sandbar or char land',
      bn: 'পানি থেকে মাটি হয়েছে',
      bnHint: canalMode ? 'খাল বা পুকুর ভরাট বা সরু হওয়া' : 'নতুন চর',
      tone: 'border-red-300 bg-red-50',
    },
    {
      key: 'new_water_extent',
      en: 'Land that became water',
      enHint: canalMode ? 'new water or waterlogging' : 'riverbank or sandbar washed away, or flooding',
      bn: 'মাটি থেকে পানি হয়েছে',
      bnHint: canalMode ? 'নতুন পানি বা জলাবদ্ধতা' : 'তীর বা চর ভাঙন, বা জলাবদ্ধতা',
      tone: 'border-cyan-300 bg-cyan-50',
    },
  ];

  return createPortal(
    <div
      className="brief-overlay fixed inset-0 z-50 bg-slate-950/50 grid place-items-center p-4 overflow-y-auto"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div ref={sheetRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="brief-title"
        className="focus:outline-none brief-sheet bg-white rounded-2xl border border-surface-line shadow-2xl max-w-2xl w-full max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="sticky top-0 z-10 bg-white px-6 py-4 border-b border-surface-line flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div>
            <h2 id="brief-title" className="text-lg font-bold text-ink">
              {say('Print summary', 'সারাংশ প্রিন্ট')}
            </h2>
            <p className="text-sm text-ink-muted">{say('One page, in English and Bangla. Choose “Save as PDF” in the print window to keep a copy.', 'এক পাতা, ইংরেজি ও বাংলায়। কপি রাখতে প্রিন্টের জানালায় “Save as PDF” বাছুন।')}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-10 px-4 rounded-xl bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 inline-flex items-center gap-2"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              {say('Print or save PDF', 'প্রিন্ট বা পিডিএফ')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl hover:bg-surface-sunk grid place-items-center text-ink-muted"
              aria-label={say('Close', 'বন্ধ করুন')}
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* The printed page */}
        <article className="p-7 space-y-5 text-ink">
          <header className="border-b-2 border-brand-600 pb-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xl font-extrabold tracking-tight">
                  Hydro<span className="text-brand-600">Lens</span>
                </div>
                <div className="text-sm text-ink-muted">
                  Satellite check of rivers, canals and ponds · <span lang="bn">নদী, খাল ও পুকুরের স্যাটেলাইট পর্যবেক্ষণ</span>
                </div>
              </div>
              <div className="text-right text-xs text-ink-muted">
                Printed {today}
                <div lang="bn">ছাপার তারিখ {bnNum(today)}</div>
              </div>
            </div>
          </header>

          <section>
            <h3 className="text-2xl font-bold leading-tight">{region?.label || 'Bangladesh'}</h3>
            {region?.label_en && region.label_en !== region.label && <p className="text-base font-semibold">{region.label_en}</p>}
            {place && <p className="text-sm text-ink-soft">{place}</p>}
          </section>

          <section className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm leading-relaxed">
            <p>
              <strong>Early warning only.</strong> Made from free satellite images; not yet checked on the ground. It is not an
              official flood warning, a legal boundary or proof of who did what.
            </p>
            <p lang="bn" className="mt-1">
              <strong>এটি শুধু প্রাথমিক সতর্কতা।</strong> বিনামূল্যের স্যাটেলাইট ছবি থেকে তৈরি, মাঠে যাচাই করা হয়নি। এটি সরকারি বন্যা
              সতর্কতা, আইনি সীমানা বা কারও দোষের প্রমাণ নয়।
            </p>
          </section>

          {analysis ? (
            <>
              <section className="text-sm">
                <h4 className="font-bold text-base">
                  What was compared · <span lang="bn">কী তুলনা করা হয়েছে</span>
                </h4>
                <p className="mt-1">
                  Satellite images from <strong>{before}</strong> and <strong>{after}</strong>
                  {clear != null ? `; ${clear}% of the area was clear of cloud.` : '.'}
                </p>
                <p lang="bn">
                  <strong>{bnNum(before)}</strong> এবং <strong>{bnNum(after)}</strong> তারিখের ছবি
                  {clear != null ? `; এলাকার ${bnNum(String(clear))}% মেঘমুক্ত ছিল।` : '।'}
                </p>
              </section>

              <section>
                <h4 className="font-bold text-base">
                  What the satellites found · <span lang="bn">স্যাটেলাইটে যা পাওয়া গেছে</span>
                </h4>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {rows.map((r) => {
                    const m = (metrics as any)[r.key];
                    const u = landUnits(m?.area_m2 ?? (m?.area_hectares != null ? m.area_hectares * 10000 : 0));
                    return (
                      <div key={r.key} className={`rounded-xl border p-3.5 ${r.tone}`}>
                        <div className="text-sm font-bold">{r.en}</div>
                        <div className="text-xs text-ink-soft">{r.enHint}</div>
                        <div className="text-sm font-bold mt-1" lang="bn">
                          {r.bn}
                        </div>
                        <div className="text-xs text-ink-soft" lang="bn">
                          {r.bnHint}
                        </div>
                        <div className="mt-2 text-2xl font-extrabold tabular">{u.ha} ha</div>
                        <div className="text-sm tabular">
                          {u.decimal} decimal · {u.katha} katha
                        </div>
                        <div className="text-sm" lang="bn">
                          {bnNum(u.ha)} হেক্টর · {bnNum(u.decimal)} শতাংশ · {bnNum(u.katha)} কাঠা
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-xs text-ink-muted mt-2">
                  1 decimal ≈ 40.47 m², 1 katha ≈ 66.9 m² (Ministry of Land standard; local records can differ).
                </p>
              </section>
            </>
          ) : (
            <p className="text-sm">
              No satellite check is loaded for this place yet. · <span lang="bn">এই এলাকার কোনো স্যাটেলাইট পর্যবেক্ষণ এখনো নেই।</span>
            </p>
          )}

          <section className="text-sm">
            <h4 className="font-bold text-base">
              What to do next · <span lang="bn">এখন কী করবেন</span>
            </h4>
            <ol className="mt-1 space-y-1.5 list-decimal pl-5">
              <li>
                Visit the place or ask someone local, and take photos.
                <span className="block" lang="bn">সরেজমিনে দেখুন বা স্থানীয় কাউকে জিজ্ঞেস করুন, এবং ছবি তুলুন।</span>
              </li>
              <li>
                Send what you find through Citizen Reports in HydroLens.
                <span className="block" lang="bn">যা দেখলেন তা হাইড্রোলেন্সের নাগরিক রিপোর্টে পাঠান।</span>
              </li>
              <li>
                {canalMode
                  ? 'If a canal, pond or wetland is being filled, tell the upazila office, the city corporation, RAJUK, the Department of Environment or BWDB.'
                  : 'If a riverbank is breaking near homes, tell the upazila office and BWDB.'}
                <span className="block" lang="bn">
                  {canalMode
                    ? 'খাল, পুকুর বা জলাশয় ভরাট হলে উপজেলা অফিস, সিটি কর্পোরেশন, রাজউক, পরিবেশ অধিদপ্তর বা পানি উন্নয়ন বোর্ডকে জানান।'
                    : 'বাড়ির কাছে নদী ভাঙলে উপজেলা অফিস ও পানি উন্নয়ন বোর্ডকে জানান।'}
                </span>
              </li>
              <li>
                For floods, follow official FFWC and BWDB warnings.
                <span className="block" lang="bn">বন্যার জন্য সরকারি বন্যা পূর্বাভাস কেন্দ্র (FFWC) ও পানি উন্নয়ন বোর্ডের সতর্কতা মেনে চলুন।</span>
              </li>
            </ol>
          </section>

          <footer className="text-xs text-ink-muted border-t border-surface-line pt-3 leading-relaxed">
            Sources: Sentinel-2, Landsat and Sentinel-1 satellite images; JRC Global Surface Water history; OpenStreetMap. Areas
            are estimates from 10 m images, not land survey measurements. The full technical report is in Download Reports → PDF report.
          </footer>
        </article>
      </div>
    </div>,
    document.body
  );
}
