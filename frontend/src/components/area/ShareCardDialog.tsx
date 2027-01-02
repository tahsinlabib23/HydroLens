import { useEffect, useState } from 'react';
import { Download, Link2, Share2 } from 'lucide-react';
import { say } from '../../i18n/localise';
import { copyText } from '../../utils/copyText';
import { dhakaIsoDate, toBnDigits } from '../../utils/format';
import type { PlaceAnswer } from '../../utils/placeAnswer';
import { drawShareCard } from '../../utils/shareCard';
import { Choice } from '../ui/Choice';
import { Problem, Waiting } from '../ui/Notes';
import { Sheet } from '../ui/Sheet';

type Lang = 'en' | 'bn';

interface ShareCardDialogProps {
  /** part of the file name, in Latin letters */
  placeId: string;
  content: (lang: Lang) => { place: string; district: string; answer: PlaceAnswer };
  /** the address of this page after "/?", for "Copy the link"; null when others cannot open it */
  link: string | null;
  onClose: () => void;
}

/** The answer as a picture for WhatsApp, Messenger or Facebook. It is drawn in the browser; nothing is uploaded. */
export function ShareCardDialog({ placeId, content, link, onClose }: ShareCardDialogProps) {
  const [cardLang, setCardLang] = useState<Lang>(() => say('en', 'bn') as Lang);
  const [picture, setPicture] = useState<{ url: string; file: File; alt: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const address = `${window.location.origin}/?${link}&lang=${cardLang}`;

  useEffect(() => {
    let cancelled = false;
    let url = '';
    setPicture(null);
    setFailed(false);
    setCopied(null);
    const { place, district, answer } = content(cardLang);
    const today = dhakaIsoDate(new Date().toISOString());
    drawShareCard(place, district, answer, cardLang, cardLang === 'bn' ? toBnDigits(today) : today).then(
      (blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPicture({
          url,
          file: new File([blob], `hydrolens-${placeId}-${cardLang}.png`, { type: 'image/png' }),
          alt: `${place}. ${answer.title}. ${answer.lines.join(' ')} ${answer.todo}`,
        });
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // the card shows the place as it was when the window opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardLang]);

  const canShare = Boolean(picture && navigator.canShare?.({ files: [picture.file] }));

  return (
    <Sheet
      title={say('Share as a picture', 'ছবি হিসেবে পাঠান')}
      intro={canShare ? undefined : say('Save it, then add it in WhatsApp or Facebook.', 'সংরক্ষণ করে হোয়াটসঅ্যাপ বা ফেসবুকে যোগ করুন।')}
      onClose={onClose}
      footer={
        <div className="grid gap-2">
          {picture && (
            <div className="flex flex-wrap gap-2">
              {canShare && (
                <button type="button" onClick={() => void navigator.share({ files: [picture.file] }).catch(() => undefined)} className="btn btn-primary flex-1">
                  <Share2 className="h-[18px] w-[18px]" aria-hidden="true" />
                  {say('Send', 'পাঠান')}
                </button>
              )}
              <a href={picture.url} download={picture.file.name} className={`btn flex-1 ${canShare ? 'btn-quiet' : 'btn-primary'}`}>
                <Download className="h-[18px] w-[18px]" aria-hidden="true" />
                {say('Save picture', 'ছবি সংরক্ষণ করুন')}
              </a>
            </div>
          )}
          {link && (
            <button type="button" onClick={() => void copyText(address).then(setCopied)} className="btn btn-quiet w-full">
              <Link2 className="h-[18px] w-[18px]" aria-hidden="true" />
              {copied ? say('Link copied', 'লিংক কপি হয়েছে') : say('Copy the link to this page', 'এই পাতার লিংক কপি করুন')}
            </button>
          )}
          {copied === false && (
            <p role="status" className="select-all break-all text-sm text-mist">
              {address}
            </p>
          )}
        </div>
      }
    >
      <Choice
        label={say('Language of the picture', 'ছবির ভাষা')}
        value={cardLang}
        onChange={setCardLang}
        options={[
          { value: 'bn', label: <span lang="bn">বাংলা</span> },
          { value: 'en', label: <span lang="en">English</span> },
        ]}
      />
      <div className="mx-auto mt-4 grid aspect-[4/5] max-h-[46dvh] place-items-center overflow-hidden rounded-xl bg-shoal">
        {picture ? (
          <img src={picture.url} alt={picture.alt} lang={cardLang} className="h-full w-full object-contain" />
        ) : failed ? (
          <Problem className="m-5" message={say('The picture could not be made in this browser.', 'এই ব্রাউজারে ছবিটি তৈরি করা যায়নি।')} />
        ) : (
          <Waiting className="w-44">{say('Making the picture…', 'ছবি তৈরি হচ্ছে…')}</Waiting>
        )}
      </div>
    </Sheet>
  );
}
