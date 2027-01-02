import { ClipboardCheck, FileSpreadsheet, FileText } from 'lucide-react';
import type { AreaPage } from '../../api/client';

/** Files for one area or watched place: sheets to take along, Excel, and the reports before and after the monsoon. */
export function AreaDownloads({ area, lang }: { area: AreaPage; lang: 'en' | 'bn' }) {
  const tt = (en: string, bn: string) => (lang === 'bn' ? bn : en);
  const base = `/api/v1/areas/${encodeURIComponent(area.id)}`;
  const files = [
    area.visits.bank.length > 0 && { href: `${base}/field-sheet.pdf?kind=bank&lang=${lang}`, icon: ClipboardCheck, title: tt('Riverbank check sheet', 'নদীতীর দেখার কাগজ'), text: tt('5 spots, map, directions and boxes to tick', '৫টি জায়গা, মানচিত্র, পথ আর টিক দেওয়ার ঘর') },
    area.visits.pond.length > 0 && { href: `${base}/field-sheet.pdf?kind=pond&lang=${lang}`, icon: ClipboardCheck, title: tt('Pond check sheet', 'পুকুর দেখার কাগজ'), text: tt('5 spots, map, directions and boxes to tick', '৫টি জায়গা, মানচিত্র, পথ আর টিক দেওয়ার ঘর') },
    (area.visits.bank.length > 0 || area.visits.pond.length > 0) && { href: `${base}/warnings.xlsx?lang=${lang}`, icon: FileSpreadsheet, title: tt('Excel list', 'এক্সেল তালিকা'), text: tt('Every warning here, most urgent first', 'এখানকার সব সতর্কতা, জরুরিগুলো আগে') },
    (area.banks || area.ponds) && { href: `${base}/monsoon-report.pdf?season=before&lang=${lang}`, icon: FileText, title: tt('Before the monsoon', 'বর্ষার আগের রিপোর্ট'), text: tt('Where to prepare', 'কোথায় প্রস্তুতি দরকার') },
    (area.banks || area.ponds) && { href: `${base}/monsoon-report.pdf?season=after&lang=${lang}`, icon: FileText, title: tt('After the monsoon', 'বর্ষার পরের রিপোর্ট'), text: tt('What the last pictures and visits showed', 'শেষ ছবি ও মাঠে দেখা থেকে যা জানা গেছে') },
  ].filter((f) => !!f);
  if (!files.length) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      {files.map(({ href, icon: Icon, title, text }) => (
        <a key={href} href={href} className="min-h-[56px] px-3.5 py-2.5 rounded-xl border border-surface-line bg-white text-ink hover:border-brand-600 inline-flex items-center gap-3">
          <Icon className="w-5 h-5 shrink-0 text-brand-600" aria-hidden="true" />
          <span>
            <span className="block text-sm font-bold leading-tight">{title}</span>
            <span className="block text-sm text-ink-soft">{text}</span>
          </span>
        </a>
      ))}
    </div>
  );
}
