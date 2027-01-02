import { useEffect, useRef, useState } from 'react';
import { Copy, MapPin, Navigation, Share2 } from 'lucide-react';
import type { AreaPage, AreaSpot } from '../../api/client';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import { copyText } from '../../utils/copyText';
import { answerSpeech } from '../../utils/placeAnswer';
import { ListenButton } from '../common/ListenButton';
import { Answer } from './Answer';
import { AreaDownloads } from './AreaDownloads';
import { AreaList, kindWord } from './AreaList';
import { ShareCardDialog } from './ShareCardDialog';

/**
 * No marked pond is no proof that all is well: small ponds are not judged at all. The map says so for the same facts, and
 * this page must not look greener. (A good result for a riverbank is a result, and stays.)
 */
function carefully(area: AreaPage): Pick<AreaPage, 'answer' | 'message'> {
  if (area.banks || area.answer.en.tone !== 'ok') return area;
  const limit = { en: 'That does not prove all is well: ponds smaller than 0.3 hectares cannot be judged from these pictures.', bn: 'এতে সব ঠিক আছে তা প্রমাণ হয় না: ০.৩ হেক্টরের ছোট পুকুর এই ছবি থেকে বোঝা যায় না।' };
  const of = (l: 'en' | 'bn') => ({ ...area.answer[l], tone: 'unknown' as const, lines: [...area.answer[l].lines, limit[l]] });
  // the message that is passed on must not promise more than the page: the limit follows the last line of the answer
  const told = (l: 'en' | 'bn') => {
    const last = area.answer[l].lines.at(-1);
    const text = area.message[l];
    return last && text.includes(last) ? text.replace(last, () => `${last}\n${limit[l]}`) : `${text}\n${limit[l]}`;
  };
  return { answer: { en: of('en'), bn: of('bn') }, message: { en: told('en'), bn: told('bn') } };
}

const h2 = 'text-xl font-extrabold tracking-[-0.01em] text-foam';

/** One union, upazila, district or watched place: the answer, the spots to visit, and files to take along. */
export function AreaReport({ area, near, onOpen }: { area: AreaPage; near: boolean; onOpen: (id: string) => void }) {
  const { selectPlace, lang } = useWorkspace();
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);

  const careful = carefully(area);
  const answer = careful.answer[lang];
  const message = careful.message[lang];
  const name = say(area.name, area.name_bn);
  const within = say(area.within, area.within_bn);
  const change = area.banks?.change;
  const nearest = !area.banks && !area.ponds ? area.nearest_place : null;

  return (
    <div className="rise">
      <p className="text-[15px] font-semibold text-sand">{[name, within].filter(Boolean).join(', ')}</p>
      <div className="mt-3">
        <Answer
          answer={answer}
          heading={(words) => (
            <h2 ref={title} tabIndex={-1} className="mt-2.5 max-w-[18ch] text-[clamp(26px,3.2vw,40px)] font-extrabold leading-[1.1] tracking-[-0.02em] text-foam focus:outline-none">
              {words}
            </h2>
          )}
          extra={
            <div className="mt-2.5 space-y-2 text-xs leading-relaxed text-haze">
              {change && (
                <p>
                  {say(
                    `Between the pictures after the ${change.from} and ${change.to} monsoons, the river took more than 50 m of land at ${change.measured === 1 && change.lost_over_50m === 1 ? 'the one point' : `${change.lost_over_50m} of the ${change.measured} points`} measured here.`,
                    `${change.from} ও ${change.to} সালের বর্ষার পরের ছবির মধ্যে, এখানে মাপা ${change.measured}টি জায়গার মধ্যে ${change.lost_over_50m}টিতে নদী ৫০ মিটারের বেশি জমি নিয়েছে।`,
                  )}
                </p>
              )}
              <p>{say(area.checks.en, area.checks.bn)}</p>
              {near && <p>{say('Found from your location. Union borders on our map are old, so check the name.', 'আপনার অবস্থান থেকে পাওয়া। আমাদের মানচিত্রে ইউনিয়নের সীমানা পুরোনো, তাই নামটি মিলিয়ে নিন।')}</p>}
            </div>
          }
        >
          <ListenButton text={answerSpeech(name, answer, lang)} about={name} />
          <button type="button" onClick={() => setSharing(true)} className="btn btn-sm btn-quiet !min-h-[40px]">
            <Share2 className="h-4 w-4" aria-hidden="true" />
            {say('Share as a picture', 'ছবি হিসেবে পাঠান')}
          </button>
          <button type="button" onClick={() => void copyText(message).then(setCopied)} className="btn btn-sm btn-quiet !min-h-[40px]">
            <Copy className="h-4 w-4" aria-hidden="true" />
            {say('Copy a message', 'বার্তা কপি করুন')}
          </button>
        </Answer>
      </div>
      <div role="status" className="text-sm">
        {copied && <p className="mt-3 text-accent-text">{say('Copied. Paste it in WhatsApp, Messenger or an SMS.', 'কপি হয়েছে। হোয়াটসঅ্যাপ, মেসেঞ্জার বা এসএমএসে পেস্ট করুন।')}</p>}
        {copied === false && <p className="mt-3 text-mist">{say('Select this text and copy it:', 'এই লেখাটি বেছে নিয়ে কপি করুন:')}</p>}
      </div>
      {copied === false && <textarea readOnly rows={8} value={message} aria-label={say('Message', 'বার্তা')} className="control mt-2 !h-auto py-3 text-sm" />}
      {nearest && (
        <button type="button" onClick={() => selectPlace(nearest.id, 'map')} className="btn btn-light mt-5 !h-auto !whitespace-normal text-left">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
          {say(`Nearest watched place: ${nearest.label} (${nearest.km} km)`, `সবচেয়ে কাছের নজরদারির এলাকা: ${nearest.label_bn || nearest.label} (${nearest.km} কিমি)`)}
        </button>
      )}

      {(['bank', 'pond'] as const).map(
        (kind) =>
          area.visits[kind].length > 0 && (
            <section key={kind} className="mt-12">
              <h2 className={h2}>{kind === 'bank' ? say('Riverbanks to check first', 'যে পাড়গুলো আগে দেখবেন') : say('Ponds to check first', 'যে পুকুরগুলো আগে দেখবেন')}</h2>
              <ol className="mt-3 border-t border-line">
                {area.visits[kind].map((spot, i) => (
                  <SpotRow key={spot.code} spot={spot} place={i + 1} />
                ))}
              </ol>
            </section>
          ),
      )}

      {(area.banks || area.ponds) && (
        <section className="mt-12">
          <h2 className={h2}>{say('Files to print or share', 'ছাপানো বা পাঠানোর ফাইল')}</h2>
          <AreaDownloads area={area} className="mt-2" />
        </section>
      )}
      {area.below.length > 0 && (
        <section className="mt-12">
          <h2 className={`${h2} mb-2`}>{say('Areas with warnings here', 'এখানে যেসব এলাকায় সতর্কতা আছে')}</h2>
          <AreaList rows={area.below} onOpen={onOpen} columns />
        </section>
      )}
      {area.above.length > 0 && (
        <div className="mt-8 flex flex-wrap gap-2">
          {area.above.map((a) => (
            <button key={a.id} type="button" onClick={() => onOpen(a.id)} className="btn btn-sm btn-quiet !min-h-[40px]">
              {say(`All of ${a.name} ${kindWord(a.kind)}`, `পুরো ${a.name_bn} ${kindWord(a.kind)}`)}
            </button>
          ))}
        </div>
      )}
      {sharing && (
        <ShareCardDialog
          placeId={area.id.replace(/[^a-z0-9]/gi, '-')}
          onClose={() => setSharing(false)}
          link={`tab=area&area=${encodeURIComponent(area.id)}`}
          content={(l) => ({ place: l === 'bn' ? area.name_bn : area.name, district: l === 'bn' ? area.within_bn : area.within, answer: careful.answer[l] })}
        />
      )}
    </div>
  );
}

function SpotRow({ spot, place }: { spot: AreaSpot; place: number }) {
  const { showWarning } = useWorkspace();
  return (
    <li className="grid grid-cols-[38px_minmax(0,1fr)] gap-x-2 border-b border-hair py-5 sm:grid-cols-[52px_minmax(0,1fr)_auto]">
      <span className="tabular text-[26px] font-extrabold leading-none text-sand">{place}</span>
      <div className="min-w-0 text-sm leading-relaxed text-mist">
        <p className="text-base font-bold leading-snug text-foam">{say(spot.name_en, spot.name_bn)}</p>
        <p className="mt-1">{say(spot.where_en, spot.where_bn)}</p>
        <p>{say(spot.why_en, spot.why_bn)}</p>
        <p className="mt-1 text-xs text-haze">
          {say('Code', 'কোড')}: <span translate="no" className="select-all font-semibold text-foam">{spot.code}</span>
        </p>
      </div>
      <div className="col-start-2 mt-3 flex flex-wrap items-start gap-2 sm:col-start-3 sm:mt-0 sm:flex-col">
        <button type="button" onClick={() => showWarning(spot.kind, spot.lat, spot.lon, spot.site)} className="btn btn-sm btn-light !min-h-[40px]">
          <MapPin className="h-4 w-4" aria-hidden="true" />
          {say('On the map', 'মানচিত্রে')}
        </button>
        <a href={spot.directions} target="_blank" rel="noreferrer" className="btn btn-sm btn-quiet !min-h-[40px]">
          <Navigation className="h-4 w-4" aria-hidden="true" />
          {say('Directions', 'পথ দেখুন')}
        </a>
      </div>
    </li>
  );
}
