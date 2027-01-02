import { useEffect, useRef, useState } from 'react';
import { say } from '../../../i18n/localise';
import { setPending } from './reportStore';

const Recognition = () => (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

/** Whether this browser can turn speech into text (Chrome, Edge and Safari can; Firefox cannot). */
export const canListen = () => Boolean(Recognition());

/** Speaking instead of typing. `onText` gets each finished sentence. */
export function useVoiceInput(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const running = useRef<any>(null);
  const listen = (on: boolean) => {
    setListening(on);
    setPending({ voice: on });
  };
  const heard = useRef(onText);
  heard.current = onText;

  const stop = () => {
    try {
      running.current?.stop();
    } catch {
      /* it had already stopped */
    }
    setListening(false); // the last words may still come: see onend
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
        if (running.current !== voice) return; // an earlier one that ends late
        listen(false);
        const why = event?.error;
        if (why === 'aborted') return;
        setTrouble(
          why === 'network'
            ? say('Speaking instead of typing needs an internet connection. Please type.', 'লেখার বদলে বলতে হলে ইন্টারনেট লাগে। লিখে দিন।')
            : why === 'audio-capture'
              ? say('No microphone was found. Please type.', 'মাইক্রোফোন পাওয়া যায়নি। লিখে দিন।')
              : why === 'not-allowed' || why === 'service-not-allowed'
            ? say('The browser may not use the microphone. Allow it in the browser settings, or type.', 'ব্রাউজারের মাইক্রোফোন ব্যবহারের অনুমতি নেই। ব্রাউজারের সেটিংসে অনুমতি দিন, অথবা লিখুন।')
            : say('Could not hear that. Try again, or press one of the lines below.', 'কথা শোনা যায়নি। আবার বলুন, অথবা নিচের কোনো লেখায় চাপ দিন।'),
        );
      };
      voice.onend = () => running.current === voice && listen(false);
      running.current = voice;
      voice.start();
      listen(true);
    } catch {
      listen(false);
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
      if (running.current) setPending({ voice: false });
      running.current = null;
    },
    [],
  );
  return { listening, trouble, toggle: () => (listening ? stop() : start()) };
}
