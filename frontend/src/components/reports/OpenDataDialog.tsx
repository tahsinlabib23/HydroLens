import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Download, X } from 'lucide-react';
import { api, type OpenDataDoc } from '../../api/client';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { say } from '../../i18n/localise';

const KINDS: Array<{ id: 'banks' | 'ponds' | 'places' | 'reports'; name: [string, string]; about: [string, string] }> = [
  { id: 'banks', name: ['Riverbank risk', 'নদীর পাড়ের ঝুঁকি'], about: ['Every 250 m stretch, with the chance of erosion', 'প্রতি ২৫০ মিটার পাড়, ভাঙার সম্ভাবনাসহ'] },
  { id: 'ponds', name: ['Pond warnings', 'পুকুরের সতর্কতা'], about: ['Ponds that lost water; about half are false alarms', 'যে পুকুরে পানি কমেছে; প্রায় অর্ধেক ভুল সতর্কতা'] },
  { id: 'places', name: ['Watched places', 'নজরদারির এলাকা'], about: ['The places with regular satellite checks', 'যেসব এলাকা নিয়মিত স্যাটেলাইটে দেখা হয়'] },
  { id: 'reports', name: ['Checked citizen reports', 'দেখা নাগরিক রিপোর্ট'], about: ['Type, day and spot only. No names, notes or photos', 'শুধু ধরন, তারিখ ও জায়গা। নাম, লেখা বা ছবি নেই'] },
];
const field = 'mt-1 w-full min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm text-ink';

function CopyRow({ label, url }: { label: string; url: string }) {
  const [state, setState] = useState<'yes' | 'no' | null>(null);
  useEffect(() => setState(null), [url]);
  const copy = () => navigator.clipboard.writeText(url).then(() => setState('yes'), () => setState('no'));
  return (
    <li>
      <div className="text-sm font-semibold text-ink">{label}</div>
      <div className="flex items-center gap-2 mt-1">
        <code className="flex-1 min-w-0 text-sm bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 break-all select-all">{url}</code>
        <button type="button" onClick={copy} aria-label={`${say('Copy', 'কপি করুন')}: ${label}`}
          className="shrink-0 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50">
          <Copy className="w-4 h-4" aria-hidden="true" />{state === 'yes' ? say('Copied', 'কপি হয়েছে') : say('Copy', 'কপি')}
        </button>
      </div>
      {state === 'no' && <p role="status" className="text-sm text-amber-900">{say('Select the address and copy it by hand.', 'ঠিকানাটি বেছে নিজে কপি করুন।')}</p>}
    </li>
  );
}

/** Downloads and addresses for NGOs, journalists and researchers. */
export function OpenDataDialog({ onClose }: { onClose: () => void }) {
  const box = useDialogFocus<HTMLDivElement>(true, onClose);
  const [doc, setDoc] = useState<OpenDataDoc | null>(null);
  const [failed, setFailed] = useState(false);
  const [district, setDistrict] = useState('');
  const [river, setRiver] = useState('');
  useEffect(() => { api.getOpenData().then(setDoc).catch(() => setFailed(true)); }, []);
  const link = (kind: string, form: string) => {
    const q = new URLSearchParams();
    if (district) q.set('district', district);
    if (river && kind === 'banks') q.set('river', river);
    return `/api/v1/open-data/${kind}.${form}${q.size ? `?${q}` : ''}`;
  };
  const feed = (url: string) => `${url}?lang=${say('en', 'bn')}${district ? `&district=${district}` : ''}`;
  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-950/50 grid place-items-center p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="open-data-title"
        className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92dvh] overflow-y-auto p-5 space-y-5 focus:outline-none">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="open-data-title" className="text-lg font-bold text-ink">{say('Open data', 'উন্মুক্ত তথ্য')}</h2>
            <p className="text-sm text-ink-soft">{say('For NGOs, journalists, researchers and map programs. Free to use; name the sources below.', 'এনজিও, সাংবাদিক, গবেষক ও মানচিত্রের প্রোগ্রামের জন্য। বিনা খরচে ব্যবহার করুন; নিচের উৎসের নাম দিন।')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={say('Close', 'বন্ধ করুন')} className="w-11 h-11 shrink-0 grid place-items-center rounded-xl hover:bg-surface-sunk"><X className="w-5 h-5" aria-hidden="true" /></button>
        </div>
        {failed && <p role="alert" className="text-sm text-red-800">{say('The list could not be loaded. Try again later.', 'তালিকাটি আনা যায়নি। পরে আবার চেষ্টা করুন।')}</p>}
        {!doc && !failed && <p role="status" className="text-sm">{say('Loading…', 'লোড হচ্ছে…')}</p>}
        {doc && <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm font-semibold text-ink-soft">{say('District', 'জেলা')}
              <select value={district} onChange={(e) => setDistrict(e.target.value)} className={field}>
                <option value="">{say('All districts', 'সব জেলা')}</option>
                {doc.districts.map((d) => <option key={d.id} value={d.id}>{say(d.name, d.name_bn)}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-ink-soft">{say('River (for riverbanks)', 'নদী (নদীর পাড়ের জন্য)')}
              <select value={river} onChange={(e) => setRiver(e.target.value)} className={field}>
                <option value="">{say('All rivers', 'সব নদী')}</option>
                {doc.rivers.map((r) => <option key={r.id} value={r.id}>{say(r.name, r.name_bn)}</option>)}
              </select>
            </label>
          </div>
          <ul className="space-y-2">
            {KINDS.map((k) => (
              <li key={k.id} className="rounded-xl border border-surface-line p-3 flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[200px]">
                  <div className="text-sm font-bold text-ink">{say(...k.name)} <span className="font-normal text-ink-soft">({say(`${doc.counts[k.id]} in all`, `মোট ${doc.counts[k.id]}টি`)})</span></div>
                  <div className="text-sm text-ink-soft">{say(...k.about)}</div>
                </div>
                {[['csv', say('Table (CSV)', 'টেবিল (CSV)')], ['geojson', say('Map (GeoJSON)', 'মানচিত্র (GeoJSON)')]].map(([form, name]) => (
                  <a key={form} href={link(k.id, form)} download aria-label={`${say(...k.name)}: ${name}`}
                    className="min-h-[44px] px-3 rounded-lg border border-brand-600 text-brand-700 text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-brand-50">
                    <Download className="w-4 h-4" aria-hidden="true" />{name}
                  </a>
                ))}
              </li>
            ))}
          </ul>
          <section className="space-y-2">
            <h3 className="text-base font-bold text-ink">{say('Get new warnings by themselves', 'নতুন সতর্কতা নিজে থেকে পান')}</h3>
            <p className="text-sm text-ink-soft">{say('Add one of these addresses to a news reader or your own program. New serious warnings are added once a week, for the district chosen above.', 'এই ঠিকানার একটি নিউজ রিডার বা নিজের প্রোগ্রামে যোগ করুন। উপরে বাছা জেলার নতুন গুরুতর সতর্কতা সপ্তাহে একবার যোগ হয়।')}</p>
            <ul className="space-y-3"><CopyRow label={say('News feed (RSS)', 'নিউজ ফিড (RSS)')} url={feed(doc.rss_url)} /><CopyRow label={say('For programs (JSON)', 'প্রোগ্রামের জন্য (JSON)')} url={feed(doc.json_feed_url)} /></ul>
          </section>
          <section className="space-y-2">
            <h3 className="text-base font-bold text-ink">{say('Show it live in QGIS', 'QGIS-এ সরাসরি দেখুন')}</h3>
            <p className="text-sm text-ink-soft">{say('In QGIS: Layer, Add Layer, then “WMS” for pictures or “OGC API - Features” for shapes. Paste the address.', 'QGIS-এ: Layer, Add Layer, তারপর ছবির জন্য “WMS” অথবা আকৃতির জন্য “OGC API - Features”। ঠিকানাটি বসান।')}</p>
            <ul className="space-y-3"><CopyRow label="WMS" url={doc.wms_url} /><CopyRow label="OGC API - Features" url={doc.ogc_url} /></ul>
          </section>
          <p className="text-sm text-ink-soft border-t border-surface-line pt-3"><strong className="text-ink">{say('Sources to name:', 'যে উৎসের নাম দেবেন:')}</strong> {doc.sources}</p>
        </>}
      </div>
    </div>,
    document.body,
  );
}
