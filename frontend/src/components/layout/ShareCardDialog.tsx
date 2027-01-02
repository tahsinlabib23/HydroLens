import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Link2, Share2, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { dhakaIsoDate, toBnDigits } from '../../utils/format';
import type { PlaceAnswer } from '../../utils/placeAnswer';
import { drawShareCard } from '../../utils/shareCard';

interface ShareCardDialogProps {
  lang: 'en' | 'bn';
  /** file name part, in Latin letters */
  placeId: string;
  content: (lang: 'en' | 'bn') => { place: string; district: string; answer: PlaceAnswer };
  /** the page this picture is about, for "Copy the link"; null when others cannot open it */
  link: string | null;
  onClose: () => void;
}

export function ShareCardDialog({ lang, placeId, content, link, onClose }: ShareCardDialogProps) {
  const box = useDialogFocus<HTMLDivElement>(true, onClose);
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);
  const [cardLang, setCardLang] = useState(lang);
  const [picture, setPicture] = useState<{ url: string; file: File; alt: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const address = `${window.location.origin}/?${link}&lang=${cardLang}`;

  useEffect(() => {
    let cancelled = false;
    let url = '';
    setPicture(null);
    setFailed(false);
    const { place, district, answer } = content(cardLang);
    const today = dhakaIsoDate(new Date().toISOString());
    drawShareCard(place, district, answer, cardLang, cardLang === 'bn' ? toBnDigits(today) : today)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPicture({
          url,
          file: new File([blob], `hydrolens-${placeId}-${cardLang}.png`, { type: 'image/png' }),
          alt: `${place}. ${answer.title}. ${answer.lines.join(' ')} ${answer.todo}`,
        });
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [cardLang]); // the card shows the place as it was when the window opened

  const canShare = Boolean(picture && navigator.canShare?.({ files: [picture.file] }));

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-950/50 grid place-items-center p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="share-title"
        className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[94dvh] overflow-y-auto p-4 space-y-3 focus:outline-none">
        <div className="flex items-center justify-between gap-2">
          <h2 id="share-title" className="text-lg font-bold text-ink">{tt('Share as a picture', 'ছবি হিসেবে পাঠান')}</h2>
          <button type="button" onClick={onClose} aria-label={tt('Close', 'বন্ধ করুন')} className="w-11 h-11 grid place-items-center rounded-xl hover:bg-surface-sunk">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div role="group" aria-label={tt('Language of the picture', 'ছবির ভাষা')} className="grid grid-cols-2 gap-2">
          {(['bn', 'en'] as const).map((l) => (
            <button key={l} type="button" lang={l} aria-pressed={cardLang === l} onClick={() => setCardLang(l)}
              className={`min-h-[44px] rounded-xl border text-sm font-semibold ${cardLang === l ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-surface-line text-ink-soft'}`}>
              {l === 'bn' ? 'বাংলা' : 'English'}
            </button>
          ))}
        </div>
        <div className="aspect-[4/5] max-h-[52dvh] mx-auto rounded-xl border border-surface-line bg-surface-sunk grid place-items-center overflow-hidden">
          {picture
            ? <img src={picture.url} alt={picture.alt} lang={cardLang} className="w-full h-full object-contain" />
            : <p role="status" className="text-sm p-4 text-center">{failed ? tt('The picture could not be made in this browser.', 'এই ব্রাউজারে ছবিটি তৈরি করা যায়নি।') : tt('Making the picture…', 'ছবি তৈরি হচ্ছে…')}</p>}
        </div>
        {picture && (
          <div className="flex flex-wrap gap-2">
            {canShare && (
              <button type="button" onClick={() => navigator.share({ files: [picture.file] }).catch(() => undefined)}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-brand-600 text-white text-sm font-bold hover:bg-brand-700 inline-flex items-center justify-center gap-2">
                <Share2 className="w-5 h-5" aria-hidden="true" />{tt('Send', 'পাঠান')}
              </button>
            )}
            <a href={picture.url} download={picture.file.name}
              className={`flex-1 min-h-[48px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 ${canShare ? 'border border-brand-600 text-brand-700' : 'bg-brand-600 text-white hover:bg-brand-700'}`}>
              <Download className="w-5 h-5" aria-hidden="true" />{tt('Save picture', 'ছবি সংরক্ষণ করুন')}
            </a>
          </div>
        )}
        {link && <button type="button" onClick={() => navigator.clipboard.writeText(address).then(() => setCopied('yes'), () => setCopied('no'))}
          className="w-full min-h-[44px] px-4 rounded-xl border border-surface-line text-ink text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-surface-sunk">
          <Link2 className="w-5 h-5" aria-hidden="true" />{copied === 'yes' ? tt('Link copied', 'লিংক কপি হয়েছে') : tt('Copy the link to this page', 'এই পাতার লিংক কপি করুন')}
        </button>}
        {copied === 'no' && <p role="status" className="text-sm break-all select-all">{address}</p>}
        {picture && !canShare && (
          <p className="text-sm text-ink-soft">{tt('Save it, then add it in WhatsApp or Facebook.', 'সংরক্ষণ করে হোয়াটসঅ্যাপ বা ফেসবুকে যোগ করুন।')}</p>
        )}
      </div>
    </div>,
    document.body,
  );
}
