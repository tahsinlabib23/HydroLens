import type { AreaPage } from '../../api/client';
import { say } from '../../i18n/localise';
import { FileRow } from '../reports/FileRow';

/** Files for one area or watched place: sheets to take along, Excel, and the reports before and after the monsoon. */
export function AreaDownloads({ area, className = '' }: { area: AreaPage; className?: string }) {
  const lang = say('en', 'bn');
  const base = `/api/v1/areas/${encodeURIComponent(area.id)}`;
  const name = (what: string, ending: string) => `hydrolens-${area.id.replace(/[^a-z0-9]+/gi, '-')}-${what}-${lang}.${ending}`;
  const bank = area.visits.bank.length > 0;
  const pond = area.visits.pond.length > 0;
  const known = Boolean(area.banks || area.ponds);
  const sheet = say('Up to 5 spots, map, directions and boxes to tick', 'সর্বোচ্চ ৫টি জায়গা, মানচিত্র, পথ আর টিক দেওয়ার ঘর');
  const files = [
    bank && { url: `${base}/field-sheet.pdf?kind=bank&lang=${lang}`, ending: 'PDF', file: name('banks', 'pdf'), name: say('Riverbank check sheet', 'নদীতীর দেখার কাগজ'), about: sheet },
    pond && { url: `${base}/field-sheet.pdf?kind=pond&lang=${lang}`, ending: 'PDF', file: name('ponds', 'pdf'), name: say('Pond check sheet', 'পুকুর দেখার কাগজ'), about: sheet },
    (bank || pond) && { url: `${base}/warnings.xlsx?lang=${lang}`, ending: 'XLS', file: name('warnings', 'xlsx'), name: say('Excel list', 'এক্সেল তালিকা'), about: say('Every warning here, most urgent first', 'এখানকার সব সতর্কতা, জরুরিগুলো আগে') },
    known && { url: `${base}/monsoon-report.pdf?season=before&lang=${lang}`, ending: 'PDF', file: name('before-monsoon', 'pdf'), name: say('Before the monsoon', 'বর্ষার আগের রিপোর্ট'), about: say('Where to prepare', 'কোথায় প্রস্তুতি দরকার') },
    known && { url: `${base}/monsoon-report.pdf?season=after&lang=${lang}`, ending: 'PDF', file: name('after-monsoon', 'pdf'), name: say('After the monsoon', 'বর্ষার পরের রিপোর্ট'), about: say('What the last pictures and visits showed', 'শেষ ছবি ও মাঠে দেখা থেকে যা জানা গেছে') },
  ].filter((f) => !!f);
  if (!files.length) return null;
  return (
    <ul className={className}>
      {files.map((f) => (
        <FileRow key={f.url} ending={f.ending} name={f.name} about={f.about} url={f.url} fileName={f.file} />
      ))}
    </ul>
  );
}
