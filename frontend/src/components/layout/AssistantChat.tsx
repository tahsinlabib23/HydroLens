import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { ListenButton } from '../common/ListenButton';
import { api, type AssistantAction } from '../../api/client';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface AssistantChatProps {
  lang: 'en' | 'bn';
  placeId: string;
  hidden?: boolean;
  onAction: (action: AssistantAction) => void;
}

type Turn = { role: 'user' | 'model'; text: string; failed?: boolean };

const ERRORS: Record<string, [string, string]> = {
  not_configured: ['The assistant is not switched on yet.', 'সহকারী এখনো চালু করা হয়নি।'],
  bad_setup: ['The assistant is not set up correctly. Please tell the site owner.', 'সহকারীর সেটিং ঠিক নেই। সাইটের মালিককে জানান।'],
  too_fast: ['Too many questions at once. Wait a minute and try again.', 'একসঙ্গে অনেক প্রশ্ন এসেছে। এক মিনিট পরে আবার চেষ্টা করুন।'],
  daily_limit: ["Today's questions are used up. Please come back tomorrow.", 'আজকের প্রশ্নের সীমা শেষ। আগামীকাল আবার আসুন।'],
  visitor_limit: ['You have asked many questions today. Please come back tomorrow.', 'আজ আপনি অনেক প্রশ্ন করেছেন। আগামীকাল আবার আসুন।'],
  too_many: ['Too many requests. Wait a minute and try again.', 'অনেকবার অনুরোধ এসেছে। এক মিনিট পরে আবার চেষ্টা করুন।'],
  busy: ['The assistant is busy. Try again in a minute.', 'সহকারী এখন ব্যস্ত। এক মিনিট পরে আবার চেষ্টা করুন।'],
  no_answer: ['No answer came back. Try asking in another way.', 'উত্তর পাওয়া যায়নি। অন্যভাবে জিজ্ঞেস করুন।'],
};
const OFFLINE: [string, string] = ['Could not reach the assistant. Check the connection and try again.', 'সহকারীর সঙ্গে যোগাযোগ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'];

const EXAMPLES: Array<[string, string]> = [
  ['Which riverbanks are most at risk?', 'কোন নদীতীর সবচেয়ে ঝুঁকিতে?'],
  ['What changed in Ramchandrapur Khal?', 'রামচন্দ্রপুর খালে কী বদলেছে?'],
  ['How do I report a filled pond?', 'পুকুর ভরাটের খবর কীভাবে জানাব?'],
];

/** Glossy chat bubble with its tail at the bottom right, lit from the top left. */
function AssistantIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="3 4 58 55" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="assistant-bubble" cx="0.65" cy="0.28" r="0.8">
          <stop offset="0" stopColor="#b6f5d8" />
          <stop offset="0.4" stopColor="#25b487" />
          <stop offset="1" stopColor="#06493a" />
        </radialGradient>
      </defs>
      <path
        transform="translate(64 0) scale(-1 1)"
        fill="url(#assistant-bubble)"
        d="M32 6C17 6 5 15.5 5 28c0 7 3.5 12.5 9 16.5L12 57l12-7c2.6.6 5.2.9 8 .9 15 0 27-9.8 27-22.4S47 6 32 6Z"
      />
      <ellipse cx="21" cy="15" rx="7" ry="3.5" transform="rotate(-25 21 15)" fill="#fff" opacity="0.6" />
      <circle cx="21" cy="29" r="3.4" fill="#fff" />
      <circle cx="32" cy="29" r="3.4" fill="#fff" />
      <circle cx="43" cy="29" r="3.4" fill="#fff" />
    </svg>
  );
}

/** Chat button and window. Answers come from the server's assistant, which reads this app's saved results. */
export function AssistantChat({ lang, placeId, hidden = false, onAction }: AssistantChatProps) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const boxRef = useDialogFocus<HTMLDivElement>(open && !hidden, () => setOpen(false), false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const bn = lang === 'bn';
  const tt = (en: string, b: string) => (bn ? b : en);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [turns, busy, open]);

  const send = async (question: string) => {
    const message = question.trim();
    if (!message || busy) return;
    const history = turns.filter((x, i) => !x.failed && !turns[i + 1]?.failed).slice(-8).map(({ role, text: said }) => ({ role, text: said }));
    setTurns((prev) => [...prev, { role: 'user', text: message }]);
    setText('');
    setBusy(true);
    try {
      const res = await api.askAssistant({ message, history, lang, place_id: placeId });
      setTurns((prev) => [...prev, { role: 'model', text: res.answer }]);
      if (res.action) onAction(res.action);
    } catch (err: any) {
      const [en, b] = ERRORS[err?.code] || OFFLINE;
      setTurns((prev) => [...prev, { role: 'model', text: tt(en, b), failed: true }]);
      setText(message);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  if (hidden) return null;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tt('Ask a question', 'প্রশ্ন করুন')}
        className="group fixed bottom-5 right-5 z-40 h-16 w-16 grid place-items-center rounded-2xl transition motion-safe:hover:scale-105 print:hidden"
      >
        <AssistantIcon className="w-16 h-16 drop-shadow-[0_6px_8px_rgba(6,40,34,0.4)] group-hover:brightness-110" />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-full mr-3 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          {tt('Ask a question', 'প্রশ্ন করুন')}
        </span>
      </button>
    );
  }

  return (
    <div
      ref={boxRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-labelledby="assistant-title"
      lang={lang}
      className="fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-40 w-[calc(100vw-1.5rem)] max-w-[400px] h-[min(560px,calc(100dvh-1.5rem))] flex flex-col bg-white text-ink rounded-2xl shadow-2xl border border-surface-line focus:outline-none print:hidden"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-surface-line">
        <h2 id="assistant-title" className="text-base font-extrabold flex items-center gap-2"><AssistantIcon className="w-9 h-9 shrink-0" />{tt('HydroLens assistant', 'হাইড্রোলেন্স সহকারী')}</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={tt('Close assistant', 'সহকারী বন্ধ করুন')}
          className="h-10 w-10 grid place-items-center rounded-lg hover:bg-slate-100"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3" aria-live="polite">
        {turns.length === 0 && (
          <div className="space-y-2">
            <p className="text-sm">{tt('Ask about rivers, canals, ponds, rain or how to use this site.', 'নদী, খাল, পুকুর, বৃষ্টি বা এই সাইট ব্যবহার নিয়ে জিজ্ঞেস করুন।')}</p>
            {EXAMPLES.map(([en, b]) => (
              <button
                key={en}
                type="button"
                onClick={() => send(tt(en, b))}
                className="block w-full text-left min-h-10 px-3 py-2 rounded-lg border border-surface-line text-sm font-semibold hover:bg-slate-50"
              >
                {tt(en, b)}
              </button>
            ))}
          </div>
        )}
        {turns.map((turn, i) => (
          <div key={i} className={turn.role === 'user' ? 'flex justify-end' : 'flex flex-col items-start gap-1.5'}>
            <p
              className={`max-w-[88%] px-3 py-2 rounded-xl text-sm leading-relaxed whitespace-pre-line break-words ${
                turn.role === 'user' ? 'bg-emerald-900 text-white' : turn.failed ? 'bg-amber-50 text-amber-950 border border-amber-200' : 'bg-slate-100'
              }`}
            >
              <span className="sr-only">{turn.role === 'user' ? tt('You:', 'আপনি:') : tt('Assistant:', 'সহকারী:')} </span>
              {turn.text}
            </p>
            {turn.role !== 'user' && !turn.failed && <ListenButton lang={/[\u0980-\u09ff]/.test(turn.text) ? 'bn' : 'en'} about={tt('this answer', 'এই উত্তর')} text={turn.text} />}
          </div>
        ))}
        {busy && <p className="text-sm text-slate-600">{tt('Looking it up…', 'খুঁজে দেখা হচ্ছে…')}</p>}
        <div ref={endRef} />
      </div>

      <form
        className="border-t border-surface-line p-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={text}
            rows={2}
            maxLength={1500}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(text);
              }
            }}
            aria-label={tt('Your question', 'আপনার প্রশ্ন')}
            placeholder={tt('Write your question', 'আপনার প্রশ্ন লিখুন')}
            className="flex-1 resize-none rounded-lg border border-surface-line px-3 py-2 text-base sm:text-sm"
          />
          <button
            type="submit"
            disabled={busy || !text.trim()}
            aria-label={tt('Send', 'পাঠান')}
            className="h-11 w-11 shrink-0 grid place-items-center rounded-lg bg-emerald-900 text-white hover:bg-emerald-800 disabled:opacity-40"
          >
            <Send className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p className="text-xs text-slate-600">
          {tt(
            'AI answers can be wrong.',
            'এআইয়ের উত্তর ভুল হতে পারে।'
          )}
        </p>
      </form>
    </div>
  );
}
