import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Copy, HelpCircle, LocateFixed, MapPin, Navigation, Search, Share2 } from 'lucide-react';
import { api, type AreaBrief, type AreaPage, type AreaSpot } from '../../api/client';
import { toBnDigits } from '../../utils/format';
import { TONE_COLOR } from '../../utils/shareCard';
import { ListenButton } from '../common/ListenButton';
import { ShareCardDialog } from '../layout/ShareCardDialog';
import { AreaDownloads } from './AreaDownloads';

type Lang = 'en' | 'bn';
interface AreaPanelProps {
  lang: Lang;
  onShowSpot: (spot: AreaSpot) => void;
  onOpenPlace: (regionId: string) => void;
  /** the area in the page's address, '' for none */
  areaId: string;
  onAreaChange: (id: string) => void;
}

const ICON = { danger: AlertTriangle, warn: AlertTriangle, watch: AlertTriangle, ok: CheckCircle2, unknown: HelpCircle };
const KIND: Record<AreaBrief['kind'], [string, string]> = {
  union: ['union', 'ইউনিয়ন'], upazila: ['upazila', 'উপজেলা'], district: ['district', 'জেলা'], place: ['watched place', 'নজরদারির এলাকা'],
};
const button = 'min-h-[44px] px-3.5 rounded-xl border border-emerald-700/40 bg-white text-emerald-900 text-sm font-semibold hover:bg-emerald-50 inline-flex items-center gap-2';

function AreaList({ rows, lang, onOpen }: { rows: AreaBrief[]; lang: Lang; onOpen: (id: string) => void }) {
  const bn = lang === 'bn';
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {rows.map((a) => (
        <li key={a.id}>
          <button type="button" onClick={() => onOpen(a.id)}
            className="w-full min-h-[52px] px-3.5 py-2 rounded-xl border border-surface-line bg-white text-left hover:border-brand-600 flex items-center gap-2">
            <span className="flex-1 min-w-0">
              <span className="block text-base font-bold text-ink">{bn ? a.name_bn : a.name}</span>
              <span className="block text-sm text-ink-soft">{[KIND[a.kind][bn ? 1 : 0], bn ? a.within_bn : a.within].filter(Boolean).join(', ')}</span>
            </span>
            {a.warnings > 0 && (
              <span className="shrink-0 px-2 py-1 rounded-lg bg-orange-50 border border-orange-200 text-orange-900 text-sm font-semibold">
                {bn ? `${toBnDigits(a.warnings)}টি সতর্কতা` : `${a.warnings} warning${a.warnings === 1 ? '' : 's'}`}
              </span>
            )}
            <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function AreaPanel({ lang, onShowSpot, onOpenPlace, areaId, onAreaChange }: AreaPanelProps) {
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);
  const [text, setText] = useState('');
  const [found, setFound] = useState<AreaBrief[] | null>(null);
  const [districts, setDistricts] = useState<AreaBrief[]>([]);
  const [area, setArea] = useState<AreaPage | null>(null);
  const [near, setNear] = useState(false); // opened from the phone's position
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<[string, string] | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const turn = useRef(0); // only the last question may answer
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => { api.getAreaDistricts().then(setDistricts).catch(() => {}); }, []);
  useEffect(() => {
    if (!area) return;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'center' });
  }, [area?.id]);

  const ask = async (question: () => Promise<AreaPage>, fromPhone = false) => {
    const mine = ++turn.current;
    setBusy(true);
    setProblem(null);
    setCopied(null);
    setSharing(false);
    try {
      const answer = await question();
      if (mine !== turn.current) return;
      setArea(answer);
      onAreaChange(answer.id);
      setNear(fromPhone);
      setFound(null);
    } catch (err: any) {
      if (mine === turn.current) setProblem([err.message, err.message]);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };
  const open = (id: string) => ask(() => api.getArea(id));
  useEffect(() => { // a link that was opened, or the browser's Back button
    if (areaId === (area?.id || '')) return;
    if (areaId) open(areaId);
    else setArea(null);
  }, [areaId]);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    const mine = ++turn.current;
    setBusy(true);
    setProblem(null);
    try {
      const rows = await api.searchAreas(q);
      if (mine !== turn.current) return;
      setFound(rows);
      setArea(null);
      onAreaChange('');
    } catch (err: any) {
      if (mine === turn.current) setProblem([err.message, err.message]);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };

  const locate = () => {
    const mine = ++turn.current;
    const fail = (en: string, b: string) => {
      if (mine !== turn.current) return;
      setBusy(false);
      setProblem([en, b]);
    };
    if (!navigator.geolocation) {
      fail('This browser cannot give your location. Write the name instead.', 'এই ব্রাউজার আপনার অবস্থান দিতে পারে না। নাম লিখে খুঁজুন।');
      return;
    }
    setBusy(true);
    setProblem(null);
    navigator.geolocation.getCurrentPosition(
      (p) => { if (mine === turn.current) ask(() => api.getAreaAt(p.coords.latitude, p.coords.longitude), true); },
      () => fail('Your location could not be read. Allow it in the browser, or write the name instead.', 'আপনার অবস্থান জানা যায়নি। ব্রাউজারে অনুমতি দিন, অথবা নাম লিখে খুঁজুন।'),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(area!.message[lang]);
      setCopied('yes');
    } catch {
      setCopied('no'); // the text itself is shown, to copy by hand
    }
  };

  const answer = area?.answer[lang];
  const color = answer && TONE_COLOR[answer.tone];
  const Icon = answer && ICON[answer.tone];
  const name = area ? (bn ? area.name_bn : area.name) : '';
  const within = area ? (bn ? area.within_bn : area.within) : '';
  const nearest = area && !area.banks && !area.ponds ? area.nearest_place : null;

  return (
    <div className="space-y-5">
      <form onSubmit={search} role="search" className="bg-white border border-surface-line rounded-2xl p-4 shadow-sm space-y-3">
        <label htmlFor="area-search" className="block text-base font-bold text-ink">
          {tt('Name of your union, upazila or district', 'আপনার ইউনিয়ন, উপজেলা বা জেলার নাম')}
        </label>
        <div className="flex flex-wrap gap-2">
          <input id="area-search" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} autoComplete="off"
            placeholder={tt('For example Kazipur', 'যেমন কাজিপুর')}
            className="flex-1 min-w-[200px] h-12 px-3.5 rounded-xl border border-slate-400 text-base bg-white text-ink" />
          <button type="submit" disabled={busy} className="h-12 px-5 rounded-xl bg-brand-600 text-white text-base font-bold hover:bg-brand-700 disabled:opacity-60 inline-flex items-center gap-2">
            <Search className="w-5 h-5" aria-hidden="true" />{tt('Search', 'খুঁজুন')}
          </button>
        </div>
        <button type="button" onClick={locate} disabled={busy} className={`${button} text-base disabled:opacity-60`}>
          <LocateFixed className="w-5 h-5" aria-hidden="true" />{tt('Use where I am now', 'আমি এখন যেখানে আছি')}
        </button>
        <p className="text-sm text-ink-soft">{tt('Your location is used only to find the union. It is not saved.', 'আপনার অবস্থান শুধু ইউনিয়ন খুঁজতে লাগে। জমা রাখা হয় না।')}</p>
        <div role="status" aria-live="polite">
          {busy && <p className="text-sm">{tt('Looking…', 'খোঁজা হচ্ছে…')}</p>}
          {problem && <p className="text-sm font-semibold text-red-800">{problem[bn ? 1 : 0]}</p>}
          {found && found.length === 0 && <p className="text-sm font-semibold">{tt('Nothing found. Try the name of the upazila.', 'কিছু পাওয়া যায়নি। উপজেলার নাম লিখে দেখুন।')}</p>}
        </div>
      </form>

      {found && found.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-base font-bold text-ink">{tt('Which one?', 'কোনটি?')}</h3>
          <AreaList rows={found} lang={lang} onOpen={open} />
        </section>
      )}

      {area && answer && color && Icon && (
        <section aria-labelledby="area-title" className="space-y-5">
          <div className="rounded-2xl border-2 bg-white shadow-sm overflow-hidden" style={{ borderColor: color.band }}>
            <div className="px-4 py-3 flex items-center gap-3" style={{ background: color.band, color: color.on }}>
              <Icon className="w-9 h-9 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold">{[name, within].filter(Boolean).join(', ')}</p>
                <h3 id="area-title" ref={title} tabIndex={-1} className="text-xl font-extrabold leading-tight focus:outline-none">{answer.title}</h3>
              </div>
            </div>
            <div className="p-4 space-y-2 text-base text-ink">
              {near && <p className="text-sm text-ink-soft">{tt('Found from your location. Union borders on our map are old, so check the name.', 'আপনার অবস্থান থেকে পাওয়া। আমাদের মানচিত্রে ইউনিয়নের সীমানা পুরোনো, তাই নামটি মিলিয়ে নিন।')}</p>}
              {answer.lines.map((line) => <p key={line}>{line}</p>)}
              <p><strong>{tt('What to do:', 'কী করবেন:')}</strong> {answer.todo}</p>
              <p className="text-sm text-ink-soft">{answer.note}</p>
              {area.banks?.change && (
                <p className="text-sm text-ink-soft">
                  {tt(`Between the pictures after the ${area.banks.change.from} and ${area.banks.change.to} monsoons, the river took more than 50 m of land at ${area.banks.change.lost_over_50m} of the ${area.banks.change.measured} points measured here.`,
                    `${toBnDigits(area.banks.change.from)} ও ${toBnDigits(area.banks.change.to)} সালের বর্ষার পরের ছবির মধ্যে, এখানে মাপা ${toBnDigits(area.banks.change.measured)}টি জায়গার মধ্যে ${toBnDigits(area.banks.change.lost_over_50m)}টিতে নদী ৫০ মিটারের বেশি জমি নিয়েছে।`)}
                </p>
              )}
              <p className="text-sm text-ink-soft">{area.checks[lang]}</p>
              <div className="flex flex-wrap items-start gap-2 pt-1">
                <ListenButton text={[`${name}.`, `${answer.title}.`, ...answer.lines, answer.todo, answer.note].join(' ')} lang={lang} about={name} />
                <button type="button" onClick={() => setSharing(true)} className={button}>
                  <Share2 className="w-4 h-4" aria-hidden="true" />{tt('Share as a picture', 'ছবি হিসেবে পাঠান')}
                </button>
                <button type="button" onClick={copy} className={button}>
                  <Copy className="w-4 h-4" aria-hidden="true" />{tt('Copy a message', 'বার্তা কপি করুন')}
                </button>
              </div>
              <div role="status">
                {copied === 'yes' && <p className="text-sm font-semibold text-emerald-900">{tt('Copied. Paste it in WhatsApp, Messenger or an SMS.', 'কপি হয়েছে। হোয়াটসঅ্যাপ, মেসেঞ্জার বা এসএমএসে পেস্ট করুন।')}</p>}
                {copied === 'no' && <p className="text-sm font-semibold">{tt('Select this text and copy it:', 'এই লেখাটি বেছে নিয়ে কপি করুন:')}</p>}
              </div>
              {copied === 'no' && <textarea readOnly rows={8} value={area.message[lang]} aria-label={tt('Message', 'বার্তা')} className="w-full p-3 rounded-xl border border-slate-400 text-sm" />}
              {nearest && (
                <p>
                  <button type="button" onClick={() => onOpenPlace(nearest.id)} className={`${button} text-left`}>
                    <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {tt(`Nearest watched place: ${nearest.label} (${nearest.km} km)`, `সবচেয়ে কাছের নজরদারির এলাকা: ${nearest.label_bn || nearest.label} (${toBnDigits(nearest.km)} কিমি)`)}
                  </button>
                </p>
              )}
            </div>
          </div>

          {(['bank', 'pond'] as const).map((kind) => area.visits[kind].length > 0 && (
            <section key={kind} className="bg-white border border-surface-line rounded-2xl p-4 shadow-sm space-y-2">
              <h3 className="text-base font-bold text-ink">
                {kind === 'bank' ? tt('Riverbanks to check first', 'যে পাড়গুলো আগে দেখবেন') : tt('Ponds to check first', 'যে পুকুরগুলো আগে দেখবেন')}
              </h3>
              <ol className="divide-y divide-surface-line">
                {area.visits[kind].map((s, i) => (
                  <li key={s.code} className="py-3 flex flex-wrap items-start gap-3">
                    <span className="w-8 h-8 rounded-full bg-red-700 text-white font-bold grid place-items-center shrink-0">{bn ? toBnDigits(i + 1) : i + 1}</span>
                    <div className="flex-1 min-w-[220px] text-sm text-ink-soft">
                      <p className="text-base font-bold text-ink">{bn ? s.name_bn : s.name_en}</p>
                      <p>{bn ? s.where_bn : s.where_en}</p>
                      <p>{bn ? s.why_bn : s.why_en}</p>
                      <p>{tt('Code', 'কোড')}: <strong className="text-ink">{s.code}</strong></p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => onShowSpot(s)} className={button}>
                        <MapPin className="w-4 h-4" aria-hidden="true" />{tt('On the map', 'মানচিত্রে')}
                      </button>
                      <a href={s.directions} target="_blank" rel="noreferrer" className={button}>
                        <Navigation className="w-4 h-4" aria-hidden="true" />{tt('Directions', 'পথ দেখুন')}
                      </a>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}

          {(area.banks || area.ponds) && (
            <section className="bg-white border border-surface-line rounded-2xl p-4 shadow-sm space-y-3">
              <h3 className="text-base font-bold text-ink">{tt('Files to print or share', 'ছাপানো বা পাঠানোর ফাইল')}</h3>
              <AreaDownloads area={area} lang={lang} />
            </section>
          )}

          {area.below.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-base font-bold text-ink">{tt('Areas with warnings here', 'এখানে যেসব এলাকায় সতর্কতা আছে')}</h3>
              <AreaList rows={area.below} lang={lang} onOpen={open} />
            </section>
          )}
          {area.above.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {area.above.map((a) => (
                <button key={a.id} type="button" onClick={() => open(a.id)} className={button}>
                  {tt(`All of ${a.name} ${KIND[a.kind][0]}`, `পুরো ${a.name_bn} ${KIND[a.kind][1]}`)}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {districts.length > 0 && (
        <details open={!area && !found} className="space-y-2">
          <summary className="cursor-pointer text-base font-bold text-ink min-h-[44px] flex items-center">{tt('Districts with warnings', 'যেসব জেলায় সতর্কতা আছে')}</summary>
          <AreaList rows={districts} lang={lang} onOpen={open} />
        </details>
      )}

      <p className="text-sm text-ink-soft">
        {tt('Slow internet or an old phone?', 'ইন্টারনেট ধীর বা ফোন পুরোনো?')}{' '}
        <a href={`/lite?lang=${lang}${area ? `&area=${encodeURIComponent(area.id)}` : ''}`} className="underline font-semibold text-brand-700">{tt('Open the light version', 'হালকা সংস্করণ খুলুন')}</a>
      </p>

      {sharing && area && (
        <ShareCardDialog lang={lang} placeId={area.id.replace(/[^a-z0-9]/gi, '-')} onClose={() => setSharing(false)}
          link={`tab=area&area=${encodeURIComponent(area.id)}`}
          content={(l) => ({ place: l === 'bn' ? area.name_bn : area.name, district: l === 'bn' ? area.within_bn : area.within, answer: area.answer[l] })} />
      )}
    </div>
  );
}
