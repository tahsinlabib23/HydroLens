import { useEffect, useRef, useState } from 'react';
import { say } from '../../../i18n/localise';

const Recognition = () => (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

/** Whether this browser can turn speech into text (Chrome, Edge and Safari can; Firefox cannot). */
export const canListen = () => Boolean(Recognition());

/** Speaking instead of typing. `onText` gets each finished sentence. */
export function useVoiceInput(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const running = useRef<any>(null);
  const heard = useRef(onText);
  heard.current = onText;

  const stop = () => {
    try {
      running.current?.stop();
    } catch {
      /* it had already stopped */
    }
    setListening(false);
  };
  const start = () => {
    setTrouble(null);
    try {
      const voice = new (Recognition())();
      voice.lang = say('en-GB', 'bn-BD');
      voice.interimResults = false;
      voice.maxAlternatives = 1;
      voice.onresult = (event: any) => {
        const text = String(event?.results?.[0]?.[0]?.transcript || '').trim();
        if (text) heard.current(text);
      };
      voice.onerror = (event: any) => {
        setListening(false);
        if (event?.error === 'aborted') return;
        setTrouble(
          event?.error === 'not-allowed'
            ? say('The browser may not use the microphone. Allow it in the browser settings, or type.', 'ব্রাউজারের মাইক্রোফোন ব্যবহারের অনুমতি নেই। ব্রাউজারের সেটিংসে অনুমতি দিন, অথবা লিখুন।')
            : say('Could not hear that. Try again, or press one of the lines below.', 'কথা শোনা যায়নি। আবার বলুন, অথবা নিচের কোনো লেখায় চাপ দিন।'),
        );
      };
      voice.onend = () => setListening(false);
      running.current = voice;
      voice.start();
      setListening(true);
    } catch {
      setListening(false);
      setTrouble(say('The microphone cannot be used now. Please type.', 'মাইক্রোফোন এখন ব্যবহার করা যাচ্ছে না। লিখে দিন।'));
    }
  };

  useEffect(
    () => () => {
      try {
        running.current?.abort();
      } catch {
        /* nothing was running */
      }
    },
    [],
  );
  return { listening, trouble, toggle: () => (listening ? stop() : start()) };
}
