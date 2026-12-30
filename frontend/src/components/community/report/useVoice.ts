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

/** Reads the three steps aloud, for people who would rather listen than read. */
export function useReadAloud() {
  const [speaking, setSpeaking] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const available = 'speechSynthesis' in window;
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const toggle = () => {
    const speech = window.speechSynthesis;
    speech.cancel();
    if (speaking) {
      setSpeaking(false);
      return;
    }
    const lang = say('en-GB', 'bn-BD');
    const voices = speech.getVoices();
    if (voices.length > 0 && !voices.some((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)))) {
      setTrouble(say('This device has no English voice.', 'এই যন্ত্রে বাংলা কণ্ঠ নেই।'));
      return;
    }
    const text = new SpeechSynthesisUtterance(
      say(
        'To send a report. One: add a photo, if it is safe where you stand. Two: mark the place with your phone, or on the map. Three: choose what you see. Then press Send report.',
        'রিপোর্ট পাঠাতে: এক, নিরাপদ জায়গা থেকে একটি ছবি দিন। দুই, ফোনের লোকেশন বা মানচিত্র দিয়ে জায়গাটি দেখান। তিন, কী দেখছেন তা বেছে নিন। তারপর রিপোর্ট পাঠান বাটনে চাপ দিন।',
      ),
    );
    text.lang = lang;
    text.rate = 0.9;
    text.onend = () => setSpeaking(false);
    text.onerror = () => setSpeaking(false);
    setTrouble(null);
    setSpeaking(true);
    speech.speak(text);
  };
  return { available, speaking, trouble, toggle };
}
