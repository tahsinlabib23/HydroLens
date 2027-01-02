import { useEffect, useRef, useState } from 'react';
import { SendHorizontal, X } from 'lucide-react';
import { api, type AssistantAction } from '../../api/client';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { usePhone } from '../../hooks/useMedia';
import { say } from '../../i18n/localise';
import { useRemote } from '../../state/useRemote';
import { useWorkspace } from '../../state/Workspace';
import { ListenButton } from '../common/ListenButton';
import { Nothing, Problem, Waiting } from '../ui/Notes';
import { AssistantMark } from './AssistantMark';
import { examples, problemText } from './assistantWords';

/** `problem` holds the server's code, so that the words follow the language of the page. */
type Turn = { role: 'user' | 'model'; text: string; problem?: string; opened?: boolean; action?: AssistantAction };

/** How many earlier messages go along with a question. The server takes no more. */
const REMEMBERED = 8;
const LONGEST_QUESTION = 1500;

/** Chat button and window. Answers come from the server's assistant, which reads this app's saved results. */
export function AssistantChat() {
  const { tourStep, assistantOpen, setAssistantOpen } = useWorkspace();
  const status = useRemote('assistant-status', api.getAssistantStatus);
  const phone = usePhone();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);

  // the round button is taken away while the window is open, so the keyboard is brought back to it here
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !assistantOpen && document.activeElement === document.body) button.current?.focus();
    wasOpen.current = assistantOpen;
  }, [assistantOpen]);

  if (tourStep !== null) return null;
  if (assistantOpen) return <ChatWindow status={status} turns={turns} setTurns={setTurns} busy={busy} setBusy={setBusy} phone={phone} />;
  if (phone || !status.data?.enabled) return null; // on phones it opens from "More"
  const ask = say('Ask a question', 'প্রশ্ন করুন');
  return (
    <button
      ref={button}
      type="button"
      onClick={() => setAssistantOpen(true)}
      aria-label={ask}
      aria-haspopup="dialog"
      className="glass group fixed bottom-6 right-6 z-40 grid h-14 w-14 place-items-center rounded-full shadow-dock transition duration-300 ease-river hover:-translate-y-0.5 print:hidden"
    >
      <AssistantMark className="h-9 w-9" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-full right-0 mb-2 whitespace-nowrap rounded-[10px] border border-line bg-[rgba(8,24,27,0.96)] px-3 py-1.5 text-[13px] font-semibold text-foam opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
        {ask}
      </span>
    </button>
  );
}

interface ChatWindowProps {
  status: ReturnType<typeof useRemote<{ enabled: boolean }>>;
  turns: Turn[];
  setTurns: (change: (before: Turn[]) => Turn[]) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  phone: boolean;
}

function ChatWindow({ status, turns, setTurns, busy, setBusy, phone }: ChatWindowProps) {
  const { lang, mapViewMode, activeRegionId, runAssistantAction, setAssistantOpen, dialog, openDialog, drawMode } = useWorkspace();
  const [text, setText] = useState('');
  const box = useDialogFocus<HTMLDivElement>(true, () => !dialog && setAssistantOpen(false), phone);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const on = status.data?.enabled === true;

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns, busy]);

  const act = useRef(runAssistantAction);
  act.current = runAssistantAction;
  const drawing = useRef(drawMode);
  drawing.current = drawMode;
  const send = async (question: string) => {
    const message = question.trim();
    if (!message || busy) return;
    // a question that failed, and the note about it, are not part of the talk
    const history = turns
      .filter((turn, i) => !turn.problem && !turns[i + 1]?.problem)
      .slice(-REMEMBERED)
      .map(({ role, text: said }) => ({ role, text: said }));
    setTurns((before) => [...before, { role: 'user', text: message }]);
    setText('');
    setBusy(true);
    const from = window.location.hash;
    try {
      const answer = await api.askAssistant({ message, history, lang, place_id: mapViewMode === 'pilot' ? activeRegionId || '' : '' });
      const action: AssistantAction | null = answer.action;
      // the person has closed the window, moved on or is drawing: offer it, do not pull them away
      const still = box.current !== null && window.location.hash === from && drawing.current === 'none';
      setTurns((before) => [...before, { role: 'model', text: answer.answer, opened: Boolean(action) && still, action: (!still && action) || undefined }]);
      if (action && still) act.current(action);
    } catch (error: any) {
      setTurns((before) => [...before, { role: 'model', text: '', problem: error?.code || 'offline' }]);
      setText((now) => (now.trim() ? now : message)); // not over what has been typed meanwhile
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  };

  return (
    <div
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-modal={phone}
      aria-labelledby="assistant-title"
      className={`sheet-in fixed inset-x-0 bottom-0 z-[65] flex flex-col bg-deep text-foam focus:outline-none min-[721px]:inset-auto min-[721px]:bottom-6 min-[721px]:right-6 ${on ? 'top-0 min-[721px]:h-[min(500px,calc(100dvh-var(--bar)-32px))]' : 'rounded-t-[26px] border border-line pb-[var(--safe-bottom)] shadow-sheet'} min-[721px]:w-[372px] min-[721px]:overflow-hidden min-[721px]:rounded-[20px] min-[721px]:border min-[721px]:border-line min-[721px]:bg-[rgba(7,26,29,0.97)] min-[721px]:shadow-dock print:hidden`}
    >
      <header className={`flex items-center gap-2.5 border-b border-hair py-2 pl-4 pr-2 ${on ? 'max-[720px]:pt-[calc(8px+var(--safe-top))]' : ''}`}>
        <AssistantMark className="h-7 w-7 shrink-0" />
        <h2 id="assistant-title" className="flex-1 text-base font-extrabold tracking-[-0.01em]">
          {say('Ask HydroLens', 'হাইড্রোলেন্সকে জিজ্ঞেস করুন')}
        </h2>
        <button type="button" onClick={() => setAssistantOpen(false)} aria-label={say('Close the assistant', 'সহকারী বন্ধ করুন')} className="btn-icon">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      {!on ? (
        <div className="flex-1 overflow-y-auto p-5">
          {status.state === 'error' ? (
            <Problem message={status.message} onRetry={status.reload} />
          ) : status.state === 'loading' || status.state === 'idle' ? (
            <Waiting>{say('Looking whether the assistant is on…', 'সহকারী চালু আছে কি না দেখা হচ্ছে…')}</Waiting>
          ) : (
            <SwitchedOff onGuide={() => openDialog('guide')} />
          )}
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-4" aria-live="polite">
            {turns.length === 0 && (
              <div>
                <p className="text-sm leading-relaxed text-mist">{say('Ask about rivers, canals, ponds, rain or how to use this site.', 'নদী, খাল, পুকুর, বৃষ্টি বা এই সাইট ব্যবহার নিয়ে জিজ্ঞেস করুন।')}</p>
                <ul className="mt-3 border-t border-hair">
                  {examples().map((question) => (
                    <li key={question} className="border-b border-hair">
                      <button type="button" onClick={() => void send(question)} disabled={busy} className="min-h-[46px] w-full py-2.5 text-left text-sm font-semibold leading-snug text-accent-text hover:text-foam">
                        {question}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {turns.map((turn, i) => (
              <Said
                key={i}
                turn={turn}
                onLook={
                  turn.action
                    ? () => {
                        act.current(turn.action!);
                        if (phone) setAssistantOpen(false);
                      }
                    : phone && turn.opened
                      ? () => setAssistantOpen(false)
                      : undefined
                }
              />
            ))}
            {busy && (
              <div className="w-28 pt-1">
                <div className="h-0.5 overflow-hidden rounded-full bg-white/10">
                  <div className="swell h-full rounded-full bg-accent" />
                </div>
                <p className="mt-2 text-xs text-mist">{say('Looking it up…', 'খুঁজে দেখা হচ্ছে…')}</p>
              </div>
            )}
            <div ref={end} />
          </div>

          <form
            className="border-t border-hair px-3 pt-3 pb-[calc(10px+var(--safe-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={field}
                data-autofocus={phone ? undefined : true}
                value={text}
                rows={phone ? 2 : 1}
                maxLength={LONGEST_QUESTION}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(text);
                  }
                }}
                aria-label={say('Your question', 'আপনার প্রশ্ন')}
                aria-describedby="assistant-hint"
                placeholder={say('Write your question', 'আপনার প্রশ্ন লিখুন')}
                className="control flex-1 resize-none [field-sizing:content] max-h-[120px] max-[720px]:!text-base"
              />
              <button type="submit" disabled={busy || !text.trim()} aria-label={say('Send', 'পাঠান')} title={say('Send', 'পাঠান')} className="btn btn-primary !h-11 !w-11 shrink-0 !p-0">
                <SendHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>
            <p id="assistant-hint" className="mt-2 px-1 text-2xs text-haze">
              {say("Google's AI answers, and it can be wrong. Write no names or phone numbers.", 'গুগলের এআই উত্তর দেয়, ভুল হতে পারে। নাম বা ফোন নম্বর লিখবেন না।')}
            </p>
          </form>
        </>
      )}
    </div>
  );
}

function Said({ turn, onLook }: { turn: Turn; onLook?: () => void }) {
  const mine = turn.role === 'user';
  return (
    <div className={mine ? 'flex justify-end' : ''}>
      <p
        className={`whitespace-pre-line break-words text-sm leading-relaxed ${
          mine ? 'max-w-[86%] rounded-[14px] rounded-br-[4px] bg-shoal px-3.5 py-2 text-foam' : turn.problem ? 'text-place-text' : 'text-foam/95'
        }`}
      >
        <span className="sr-only">{mine ? say('You:', 'আপনি:') : say('Assistant:', 'সহকারী:')} </span>
        {turn.problem ? problemText(turn.problem) : turn.text}
      </p>
      {!mine && !turn.problem && <ListenButton text={turn.text} lang={/[\u0980-\u09ff]/.test(turn.text) ? 'bn' : 'en'} className="mt-2" />}
      {onLook && (
        <button type="button" onClick={onLook} className="btn btn-quiet mt-2.5">
          {say('Show it to me', 'আমাকে দেখান')}
        </button>
      )}
    </div>
  );
}

function SwitchedOff({ onGuide }: { onGuide: () => void }) {
  return (
    <>
      <Nothing title={say('The assistant is not switched on on this server', 'এই সার্ভারে সহকারী চালু করা নেই')}>
        {say('Everything else works without it. The guide explains the map and its colours.', 'এটি ছাড়াও বাকি সব কাজ করে। মানচিত্র ও রং বুঝতে নির্দেশিকা দেখুন।')}
      </Nothing>
      <button type="button" onClick={onGuide} className="btn btn-quiet mt-5">
        {say('How to read the map', 'মানচিত্র যেভাবে পড়বেন')}
      </button>
    </>
  );
}
