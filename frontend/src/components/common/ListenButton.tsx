import { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { localise } from '../../i18n/localise';
import { speak, stopSpeaking } from '../../utils/speech';

interface ListenButtonProps {
  /** What to read. In Bangla mode English numbers and known phrases are changed to Bangla first. */
  text: string;
  lang: 'en' | 'bn';
  /** what is read, for screen readers ("Listen: rain") */
  about?: string;
  className?: string;
}

export function ListenButton({ text, lang, about, className = '' }: ListenButtonProps) {
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState('');
  const mounted = useRef(true);
  const reading = useRef(false);
  const finish = () => { reading.current = false; if (mounted.current) setOn(false); };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (reading.current) stopSpeaking(); };
  }, []);
  // another place or language: the old text must not go on
  useEffect(() => { if (reading.current) stopSpeaking(); setProblem(''); }, [text, lang]);

  const bn = lang === 'bn';
  const press = async () => {
    setProblem('');
    if (on) { stopSpeaking(); return; }
    reading.current = true;
    setOn(true);
    const result = await speak(String(localise(text)), lang, finish);
    if (result === 'ok') return;
    finish();
    if (mounted.current) {
      setProblem(result === 'no-voice'
        ? bn ? 'এই ফোন বা কম্পিউটারে বাংলা কণ্ঠ নেই। ফোনের সেটিংসে “টেক্সট-টু-স্পিচ” থেকে বাংলা যোগ করুন।' : 'This device has no English voice. Add one under text-to-speech in its settings.'
        : bn ? 'এই ব্রাউজার পড়ে শোনাতে পারে না।' : 'This browser cannot read aloud.');
    }
  };

  return (
    <span className={`inline-flex flex-col items-start gap-1 print:hidden ${className}`}>
      <button
        type="button"
        onClick={press}
        aria-pressed={on}
        className="min-h-[44px] px-3.5 rounded-xl border border-emerald-700/40 bg-white text-emerald-900 text-sm font-semibold hover:bg-emerald-50 inline-flex items-center gap-2"
      >
        {on ? <Square className="w-4 h-4" aria-hidden="true" /> : <Volume2 className="w-4 h-4" aria-hidden="true" />}
        {on ? (bn ? 'থামান' : 'Stop') : bn ? 'শুনুন' : 'Listen'}
        {about && <span className="sr-only">: {about}</span>}
      </button>
      {problem && <span role="status" className="text-xs text-amber-900 max-w-xs">{problem}</span>}
    </span>
  );
}
