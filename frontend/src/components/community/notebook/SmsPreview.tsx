import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { useRemote } from '../../../state/useRemote';
import { useWorkspace } from '../../../state/Workspace';
import { Choice } from '../../ui/Choice';
import { Field } from '../../ui/Field';
import { WhenReady } from '../../ui/Notes';

const TYPING_PAUSE_MS = 450;
const COPIED_MS = 1800;

/** Drafts a text message for the people of a place. HydroLens only shows it: nothing is sent from here. */
export function SmsPreview() {
  const { activeRegionId, microzones, lang } = useWorkspace();
  const [template, setTemplate] = useState<'bank_watch' | 'screening_review' | 'field_verification'>('bank_watch');
  const [language, setLanguage] = useState<'bn' | 'en'>(lang);
  const [zone, setZone] = useState('');
  const [askedZone, setAskedZone] = useState('');
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setAskedZone(zone.trim()), TYPING_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [zone]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const message = useRemote(
    activeRegionId && [activeRegionId, language, template, askedZone].join('|'),
    () => api.previewSms({ region_id: activeRegionId!, language, template_id: template, zone_code: askedZone || undefined }),
    activeRegionId,
  );
  const text = message.data?.body || message.data?.message || '';
  const parts = message.data?.estimated_segments ?? message.data?.segments;
  const copy = () => {
    if (!navigator.clipboard) setCopied('failed');
    else navigator.clipboard.writeText(text).then(() => setCopied('yes'), () => setCopied('failed'));
  };
  const codes = (microzones?.features || []).map((f) => String(f.properties?.zone_code || '')).filter(Boolean);

  return (
    <section aria-labelledby="sms-title" className="border-t border-hair">
      <div className="mx-auto grid max-w-[1240px] items-center gap-x-20 gap-y-10 px-5 pb-16 pt-16 sm:px-8 md:grid-cols-[minmax(0,1fr)_300px] lg:pr-24">
        <div className="min-w-0">
          <h2 id="sms-title" className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-foam sm:text-[30px]">
            {say('A text message for volunteers', 'স্বেচ্ছাসেবকদের জন্য এসএমএস')}
          </h2>
          <p className="mt-2 max-w-[54ch] text-[15px] leading-relaxed text-mist">
            {say('Not everyone has a smartphone. See how a warning reads on a simple phone, then copy it. This is only a preview: HydroLens sends nothing.', 'সবার স্মার্টফোন নেই। সাধারণ ফোনে বার্তাটি কেমন দেখাবে তা দেখুন, তারপর কপি করুন। এটি শুধু নমুনা: HydroLens কিছু পাঠায় না।')}
          </p>
          <fieldset className="mt-7">
            <legend className="field-label">{say('What is it about?', 'বার্তাটি কী নিয়ে?')}</legend>
            <div className="border-t border-hair">
              {(
                [
                  ['bank_watch', say('Keep an eye on the riverbank', 'নদীর পাড়ের দিকে নজর রাখুন')],
                  ['screening_review', say('A change seen from the satellite', 'স্যাটেলাইটে দেখা পরিবর্তন')],
                  ['field_verification', say('Please go, look and take a photo', 'গিয়ে দেখুন ও ছবি তুলুন')],
                ] as const
              ).map(([id, name]) => (
                <label key={id} className="flex min-h-[48px] cursor-pointer items-center gap-3 border-b border-hair text-[15px] font-semibold text-foam has-[:not(:checked)]:text-mist hover:text-foam">
                  <input type="radio" name="sms-about" checked={template === id} onChange={() => setTemplate(id)} className="h-4 w-4 shrink-0 accent-accent" />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-5">
            <div>
              <span className="field-label">{say('Language of the message', 'বার্তার ভাষা')}</span>
              <Choice label={say('Language of the message', 'বার্তার ভাষা')} value={language} onChange={setLanguage} options={[{ value: 'bn', label: 'বাংলা' }, { value: 'en', label: 'English' }]} />
            </div>
            <Field label={say('Watch zone code', 'নজরদারি এলাকার কোড')} optional={say('optional', 'ঐচ্ছিক')} className="w-full sm:w-52">
              {(ids) => (
                <>
                  <input {...ids} list="sms-zones" maxLength={80} value={zone} onChange={(e) => setZone(e.target.value)} placeholder="C-04" className="control !min-h-[50px]" />
                  <datalist id="sms-zones">
                    {codes.map((code) => (
                      <option key={code} value={code} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[300px]">
          <div className="rounded-[34px] border border-white/20 bg-tide p-3 pb-5 shadow-sheet">
            <div aria-hidden="true" className="mx-auto mb-3 mt-1 h-1 w-14 rounded-full bg-white/20" />
            <div className="flex min-h-[300px] flex-col justify-end rounded-[16px] bg-[#d5ddc9] p-3 text-[#10201c]">
              <WhenReady of={message} waiting={<span className="text-[#10201c]">{say('Writing the message…', 'বার্তা লেখা হচ্ছে…')}</span>}>
                {() => (
                  <p lang={language} className="whitespace-pre-wrap rounded-[14px] rounded-bl-[4px] bg-white/70 px-3.5 py-3 text-[15px] leading-relaxed [overflow-wrap:anywhere]">
                    {text}
                  </p>
                )}
              </WhenReady>
            </div>
            <Keys />
          </div>
          <p className="mt-4 text-center text-xs leading-relaxed text-mist" role="status">
            {message.data?.character_count != null && parts != null
              ? say(`${message.data.character_count} characters, sent as ${parts} ${parts === 1 ? 'message' : 'messages'}. Networks charge for each.`, `${message.data.character_count} অক্ষর, ${parts}টি এসএমএস হিসেবে যাবে। প্রতিটির আলাদা খরচ।`)
              : null}
          </p>
          <button type="button" disabled={!text} onClick={copy} className="btn btn-quiet mx-auto mt-3 flex">
            {copied === 'yes' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copied === 'yes' ? say('Copied', 'কপি হয়েছে') : copied === 'failed' ? say('Copying is blocked. Select the text', 'কপি করা যাচ্ছে না। লেখা বেছে নিন') : say('Copy the message', 'বার্তা কপি করুন')}
          </button>
        </div>
      </div>
    </section>
  );
}

/** The keys of a simple phone, so that nobody mistakes the drawing for a message that was sent. */
function Keys() {
  return (
    <div aria-hidden="true" className="mt-4 grid grid-cols-3 gap-x-3 gap-y-2 px-4">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((key) => (
        <span key={key} className="grid h-7 place-items-center rounded-full bg-white/[0.07] text-[11px] font-semibold text-haze">
          {key}
        </span>
      ))}
    </div>
  );
}
