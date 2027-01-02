import { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { localise, say } from '../../i18n/localise';
import { speak, stopSpeaking } from '../../utils/speech';

interface ListenButtonProps {
  /** What to read. In Bangla English numbers and known phrases are changed to Bangla first. */
  text: string;
  /** The language of `text`, when it is not the one of the page. */
  lang?: 'en' | 'bn';
  /** What is read, for screen readers ("Listen: rain"). */
  about?: string;
  className?: string;
}

/** Reads a text aloud with the voice of the phone or computer. */
export function ListenButton({ text, lang = say('en', 'bn') as 'en' | 'bn', about, className = '' }: ListenButtonProps) {
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState<'no-voice' | 'unsupported' | null>(null);
  const mounted = useRef(true);
  const reading = useRef(false);
  const finish = () => {
    reading.current = false;
    if (mounted.current) setOn(false);
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (reading.current) stopSpeaking();
    };
  }, []);
  // another place or language: the old text must not go on
  useEffect(() => {
    if (reading.current) stopSpeaking();
    setProblem(null);
  }, [text, lang]);

  const press = async () => {
    setProblem(null);
    if (on) {
      stopSpeaking();
      return;
    }
    reading.current = true;
    setOn(true);
    const result = await speak(lang === 'bn' ? String(localise(text)) : text, lang, finish);
    if (result === 'ok') return;
    finish();
    if (mounted.current) setProblem(result);
  };

  return (
    <span className={`inline-flex flex-col items-start gap-1.5 print:hidden ${className}`}>
      <button type="button" onClick={() => void press()} aria-pressed={on} aria-label={about && `${on ? say('Stop', 'থামান') : say('Listen', 'শুনুন')}: ${about}`} className="btn btn-sm btn-quiet !min-h-[40px]">
        {on ? <Square className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
        {on ? say('Stop', 'থামান') : say('Listen', 'শুনুন')}
      </button>
      {problem && (
        <span role="status" className="max-w-xs text-xs leading-relaxed text-place-text">
          {problem === 'unsupported'
            ? say('This browser cannot read aloud.', 'এই ব্রাউজার পড়ে শোনাতে পারে না।')
            : lang === 'bn'
              ? say('This device has no Bangla voice. Add one under text-to-speech in its settings.', 'এই ফোন বা কম্পিউটারে বাংলা কণ্ঠ নেই। সেটিংসে “টেক্সট-টু-স্পিচ” থেকে বাংলা যোগ করুন।')
              : say('This device has no English voice. Add one under text-to-speech in its settings.', 'এই ফোন বা কম্পিউটারে ইংরেজি কণ্ঠ নেই। সেটিংসে “টেক্সট-টু-স্পিচ” থেকে যোগ করুন।')}
        </span>
      )}
    </span>
  );
}
