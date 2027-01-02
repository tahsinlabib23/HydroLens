import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, MapPin, Share2 } from 'lucide-react';
import { api } from '../../api/client';
import type { RegionItem } from '../../types/canalwatch';
import { placeInLanguage } from '../../utils/i18n';
import { answerSpeech, placeAnswer, type CheckFacts, type PlaceFacts } from '../../utils/placeAnswer';
import { TONE_COLOR } from '../../utils/shareCard';
import { ListenButton } from '../common/ListenButton';
import { ShareCardDialog } from './ShareCardDialog';

interface PlaceAnswerCardProps {
  lang: 'en' | 'bn';
  /** the place with its English names; the card picks the language itself, also for the picture */
  region: RegionItem;
  check: CheckFacts | null;
  checkLoading: boolean;
  onShowWorst: (lat: number, lon: number) => void;
}

const ICON = { danger: AlertTriangle, warn: AlertTriangle, watch: AlertTriangle, ok: CheckCircle2, unknown: HelpCircle };

export function PlaceAnswerCard({ lang, region, check, checkLoading, onShowWorst }: PlaceAnswerCardProps) {
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);
  const [facts, setFacts] = useState<{ id: string; data: PlaceFacts } | null>(null);
  const [failed, setFailed] = useState(false);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    setSharing(false);
    api.getPlaceSummary(region.id)
      .then((data) => { if (!cancelled) setFacts({ id: region.id, data }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [region.id]);

  const shown = placeInLanguage(region, lang);
  const ready = facts?.id === region.id ? facts.data : null;
  // places without a score get their answer from the satellite check, so wait for it
  if (!ready || (!ready.banks && checkLoading)) {
    return (
      <p role="status" className="rounded-2xl border border-surface-line bg-white p-4 text-sm text-ink-soft print:hidden">
        {failed ? tt('The short answer for this place could not be loaded.', 'এই জায়গার সংক্ষিপ্ত উত্তর আনা যায়নি।') : tt('Loading the short answer…', 'সংক্ষিপ্ত উত্তর আনা হচ্ছে…')}
      </p>
    );
  }
  const answer = placeAnswer(ready, check, lang);
  const color = TONE_COLOR[answer.tone];
  const Icon = ICON[answer.tone];

  return (
    <section aria-labelledby="answer-title" className="rounded-2xl border-2 bg-white shadow-sm overflow-hidden print:hidden" style={{ borderColor: color.band }}>
      <div className="px-4 py-3 flex items-center gap-3" style={{ background: color.band, color: color.on }}>
        <Icon className="w-9 h-9 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{shown.label}</p>
          <h2 id="answer-title" className="text-xl font-extrabold leading-tight">{answer.title}</h2>
        </div>
      </div>
      <div className="p-4 space-y-2 text-base text-ink">
        {answer.lines.map((line) => <p key={line}>{line}</p>)}
        <p><strong>{tt('What to do:', 'কী করবেন:')}</strong> {answer.todo}</p>
        <p className="text-sm text-ink-soft">{answer.note}</p>
        <div className="flex flex-wrap items-start gap-2 pt-1">
          <ListenButton text={answerSpeech(shown.label, answer, lang)} lang={lang} about={shown.label} />
          <button type="button" onClick={() => setSharing(true)}
            className="min-h-[44px] px-3.5 rounded-xl border border-emerald-700/40 bg-white text-emerald-900 text-sm font-semibold hover:bg-emerald-50 inline-flex items-center gap-2">
            <Share2 className="w-4 h-4" aria-hidden="true" />{tt('Share as a picture', 'ছবি হিসেবে পাঠান')}
          </button>
          {ready.banks && (
            <button type="button" onClick={() => onShowWorst(ready.banks!.worst.lat, ready.banks!.worst.lon)}
              className="min-h-[44px] px-3.5 rounded-xl border border-emerald-700/40 bg-white text-emerald-900 text-sm font-semibold hover:bg-emerald-50 inline-flex items-center gap-2">
              <MapPin className="w-4 h-4" aria-hidden="true" />{tt('Show the worst spot', 'সবচেয়ে ঝুঁকির জায়গা দেখুন')}
            </button>
          )}
        </div>
      </div>
      {sharing && (
        <ShareCardDialog
          lang={lang}
          placeId={region.id}
          onClose={() => setSharing(false)}
          link={region.aoi_source === 'visitor_scan' ? null : `place=${encodeURIComponent(region.id)}`}
          content={(l) => {
            const r = placeInLanguage(region, l);
            return { place: r.label, district: r.district || '', answer: placeAnswer(ready, check, l) };
          }}
        />
      )}
    </section>
  );
}
