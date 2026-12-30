import { Mic, Plus, Square } from 'lucide-react';
import { say } from '../../../i18n/localise';
import { Field } from '../../ui/Field';
import { KindPicture } from '../KindPicture';
import { kindText, REPORT_KINDS } from '../reportKinds';
import { dayOf, type Draft } from './draft';
import { canListen, useVoiceInput } from './useVoice';

/** The server's own limits. */
const LONGEST_NOTE = 1000;
const LONGEST_NAME = 120;

const joined = (note: string, more: string) => (note.trim() ? `${note.trim()} · ${more}` : more).slice(0, LONGEST_NOTE);

export function WordsStep({ draft, error, edit }: { draft: Draft; error?: string | null; edit: (part: Partial<Draft>) => void }) {
  const voice = useVoiceInput((text) => edit({ note: joined(draft.note, text) }));
  const phrases = (kindText(draft.category)?.phrases || []).map((p) => say(...p)).filter((p) => !draft.note.includes(p));

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="field-label">{say('What do you see?', 'কী দেখছেন?')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {REPORT_KINDS.map(({ id, name }) => {
            const on = draft.category === id;
            return (
              <label
                key={id}
                className={`flex min-h-[92px] cursor-pointer flex-col justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors duration-200 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-text ${
                  on ? 'border-foam bg-white/10' : 'border-line hover:border-white/30'
                }`}
              >
                <input type="radio" name="report-kind" value={id} checked={on} onChange={() => edit({ category: id })} className="sr-only" />
                <KindPicture kind={id} className="h-[34px] w-[60px]" />
                <span className="text-[13px] font-semibold leading-snug text-foam">{say(...name)}</span>
              </label>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-[13px] font-semibold leading-snug text-loss-text">
            {error}
          </p>
        )}
      </fieldset>

      <div>
        <Field label={say('One line about it', 'এক লাইনে লিখুন')} optional={say('may stay empty', 'না লিখলেও চলবে')}>
          {(ids) => (
            <textarea
              {...ids}
              rows={2}
              maxLength={LONGEST_NOTE}
              value={draft.note}
              onChange={(e) => edit({ note: e.target.value })}
              placeholder={say('For example: 20 metres fell last night', 'যেমন: গত রাতে ২০ মিটার ভেঙেছে')}
              className="control resize-y leading-relaxed"
            />
          )}
        </Field>
        <div className="mt-2 flex flex-wrap gap-2">
          {canListen() && (
            <button type="button" onClick={voice.toggle} aria-pressed={voice.listening} className={`btn btn-sm !min-h-[40px] ${voice.listening ? 'btn-light' : 'btn-quiet'}`}>
              {voice.listening ? <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
              {voice.listening ? say('Listening. Press to stop', 'শুনছি। থামাতে চাপ দিন') : say('Speak instead', 'মুখে বলুন')}
            </button>
          )}
          {phrases.map((phrase) => (
            <button key={phrase} type="button" onClick={() => edit({ note: joined(draft.note, phrase) })} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-left text-xs font-semibold leading-snug text-mist transition-colors duration-200 hover:border-white/30 hover:text-foam">
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {phrase}
            </button>
          ))}
        </div>
        {voice.trouble && (
          <p role="alert" className="mt-2 text-[13px] leading-snug text-place-text">
            {voice.trouble}
          </p>
        )}
      </div>

      <div className="grid gap-x-3 gap-y-4 min-[400px]:grid-cols-2">
        <Field label={say('Seen on', 'কবে দেখেছেন')}>
          {(ids) => <input {...ids} type="date" value={draft.seenDate} max={dayOf()} onChange={(e) => edit({ seenDate: e.target.value || dayOf() })} className="control [color-scheme:dark]" />}
        </Field>
        <Field label={say('Your name', 'আপনার নাম')} optional={say('optional', 'ঐচ্ছিক')}>
          {(ids) => <input {...ids} autoComplete="name" maxLength={LONGEST_NAME} value={draft.reporter} onChange={(e) => edit({ reporter: e.target.value })} className="control" />}
        </Field>
      </div>
    </div>
  );
}
