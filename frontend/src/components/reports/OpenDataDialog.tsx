import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api, type OpenDataDoc } from '../../api/client';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { copyText } from '../../utils/copyText';
import { Field } from '../ui/Field';
import { WhenReady } from '../ui/Notes';
import { Sheet } from '../ui/Sheet';
import { FileRow } from './FileRow';

type Kind = keyof OpenDataDoc['counts'];
const KINDS: Array<{ id: Kind; name: [string, string]; about: [string, string] }> = [
  { id: 'banks', name: ['Riverbank risk', 'নদীর পাড়ের ঝুঁকি'], about: ['Every 250 m stretch, with the chance of erosion', 'প্রতি ২৫০ মিটার পাড়, ভাঙার সম্ভাবনাসহ'] },
  { id: 'ponds', name: ['Pond warnings', 'পুকুরের সতর্কতা'], about: ['Ponds that lost water; about half are false alarms', 'যে পুকুরে পানি কমেছে; প্রায় অর্ধেক ভুল সতর্কতা'] },
  { id: 'places', name: ['Watched places', 'নজরদারির এলাকা'], about: ['The places with regular satellite checks', 'যেসব এলাকা নিয়মিত স্যাটেলাইটে দেখা হয়'] },
  { id: 'reports', name: ['Checked citizen reports', 'দেখা নাগরিক রিপোর্ট'], about: ['Type, day and spot only. No names, notes or photos', 'শুধু ধরন, তারিখ ও জায়গা। নাম, লেখা বা ছবি নেই'] },
];

/** Downloads and addresses for NGOs, journalists and researchers. */
export function OpenDataDialog() {
  const { closeDialog } = useWorkspace();
  const doc = useRemote<OpenDataDoc>('open-data', api.getOpenData);
  return (
    <Sheet
      size="wide"
      title={say('Open data', 'উন্মুক্ত তথ্য')}
      intro={say('For NGOs, journalists, researchers and map programs. Free to use; name the sources below.', 'এনজিও, সাংবাদিক, গবেষক ও মানচিত্রের প্রোগ্রামের জন্য। বিনা খরচে ব্যবহার করুন; নিচের উৎসের নাম দিন।')}
      onClose={closeDialog}
    >
      <WhenReady of={doc}>{(data) => <Contents doc={data} />}</WhenReady>
    </Sheet>
  );
}

function Contents({ doc }: { doc: OpenDataDoc }) {
  const [district, setDistrict] = useState('');
  const [river, setRiver] = useState('');
  const link = (kind: Kind, form: string) => {
    const q = new URLSearchParams();
    if (district) q.set('district', district);
    if (river && kind === 'banks') q.set('river', river);
    return `/api/v1/open-data/${kind}.${form}${q.size ? `?${q}` : ''}`;
  };
  // a part of the data must not look like all of it once it is saved
  const fileName = (kind: Kind, form: string) => `hydrolens-${[kind, district, kind === 'banks' ? river : ''].filter(Boolean).join('-').replace(/[^\w-]+/g, '_')}.${form}`;
  const feed = (url: string) => `${url}?lang=${say('en', 'bn')}${district ? `&district=${encodeURIComponent(district)}` : ''}`;
  const heading = 'text-lg font-extrabold tracking-[-0.01em] text-foam';
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={say('District', 'জেলা')}>
          {(ids) => (
            <select {...ids} value={district} onChange={(e) => setDistrict(e.target.value)} className="control">
              <option value="">{say('All districts', 'সব জেলা')}</option>
              {doc.districts.map((d) => (
                <option key={d.id} value={d.id}>
                  {say(d.name, d.name_bn)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={say('River (for riverbanks)', 'নদী (নদীর পাড়ের জন্য)')}>
          {(ids) => (
            <select {...ids} value={river} onChange={(e) => setRiver(e.target.value)} className="control">
              <option value="">{say('All rivers', 'সব নদী')}</option>
              {doc.rivers.map((r) => (
                <option key={r.id} value={r.id}>
                  {say(r.name, r.name_bn)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <div className="mt-8 grid gap-x-10 gap-y-7 md:grid-cols-2">
        {KINDS.map((kind) => (
          <section key={kind.id}>
            <h3 className={heading}>
              {say(...kind.name)} <span className="tabular text-sm font-semibold text-mist">{say(`${doc.counts[kind.id]} in all`, `মোট ${doc.counts[kind.id]}টি`)}</span>
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-mist">{say(...kind.about)}</p>
            <ul className="mt-1">
              <FileRow key={`csv${link(kind.id, 'csv')}`} ending="CSV" name={say('Table', 'টেবিল')} about={say('For Excel and other tables', 'এক্সেল ও অন্য টেবিলের জন্য')} url={link(kind.id, 'csv')} fileName={fileName(kind.id, 'csv')} />
              <FileRow key={`geo${link(kind.id, 'geojson')}`} ending="GEO" name={say('Map (GeoJSON)', 'মানচিত্র (GeoJSON)')} about={say('For QGIS and other map programs', 'QGIS ও মানচিত্রের অন্য প্রোগ্রামের জন্য')} url={link(kind.id, 'geojson')} fileName={fileName(kind.id, 'geojson')} />
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-9 grid gap-x-10 gap-y-9 border-t border-hair pt-7 md:grid-cols-2">
        <section>
          <h3 className={heading}>{say('Get new warnings by themselves', 'নতুন সতর্কতা নিজে থেকে পান')}</h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-mist">
            {say('Add one of these addresses to a news reader or your own program. New serious warnings are added once a week, for the district chosen above.', 'এই ঠিকানার একটি নিউজ রিডার বা নিজের প্রোগ্রামে যোগ করুন। উপরে বাছা জেলার নতুন গুরুতর সতর্কতা সপ্তাহে একবার যোগ হয়।')}
          </p>
          <Address label={say('News feed (RSS)', 'নিউজ ফিড (RSS)')} url={feed(doc.rss_url)} />
          <Address label={say('For programs (JSON)', 'প্রোগ্রামের জন্য (JSON)')} url={feed(doc.json_feed_url)} />
        </section>
        <section>
          <h3 className={heading}>{say('Open it in QGIS', 'QGIS-এ খুলুন')}</h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-mist">
            {say('In QGIS: Layer, Add Layer, then “WMS” for pictures or “OGC API - Features” for shapes. Paste the address.', 'QGIS-এ: Layer, Add Layer, তারপর ছবির জন্য “WMS” অথবা আকৃতির জন্য “OGC API - Features”। ঠিকানাটি বসান।')}
          </p>
          <Address label="WMS" url={doc.wms_url} />
          <Address label="OGC API - Features" url={doc.ogc_url} />
        </section>
      </div>
      <p className="mt-8 border-t border-hair pt-5 text-[13px] leading-relaxed text-mist">
        <strong className="text-foam">{say('Sources to name:', 'যে উৎসের নাম দেবেন:')}</strong> {doc.sources}
      </p>
    </>
  );
}

function Address({ label, url }: { label: string; url: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => setCopied(null), [url]);
  return (
    <div className="mt-4">
      <p className="text-sm font-semibold text-foam">{label}</p>
      <div className="mt-1 flex items-center gap-2 border-b border-line pb-2">
        <code translate="no" className="min-w-0 flex-1 select-all break-all text-[13px] text-mist">
          {url}
        </code>
        <button type="button" onClick={() => void copyText(url).then(setCopied)} aria-label={`${copied ? say('Copied', 'কপি হয়েছে') : say('Copy', 'কপি')}: ${label}`} title={say('Copy', 'কপি')} className="btn-icon shrink-0">
          {copied ? <Check className="h-[18px] w-[18px] text-leaf" aria-hidden="true" /> : <Copy className="h-[18px] w-[18px]" aria-hidden="true" />}
        </button>
      </div>
      <p role="status" className="text-xs text-place-text">
        {copied === false && say('Select the address and copy it by hand.', 'ঠিকানাটি বেছে নিজে কপি করুন।')}
      </p>
    </div>
  );
}
