// Reading aloud with the voice built into the phone or computer. Nothing is sent to us.
type Lang = 'en' | 'bn';
export type SpeechResult = 'ok' | 'unsupported' | 'no-voice';

/** Short pieces: some phones stop in the middle of a long text. */
export function speechPieces(text: string): string[] {
  return text.replace(/\s+/g, ' ').trim().split(/(?<=[।!?]|\.(?=\s))\s*/).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/** 'no-voice' only when the list of voices is known and holds none for the language. */
export function pickVoice<T extends { lang: string }>(voices: T[], lang: Lang): T | null | undefined {
  if (!voices.length) return undefined;
  const mine = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === (lang === 'bn' ? 'bn' : 'en'));
  return mine.find((v) => /-BD$/i.test(v.lang)) || mine[0] || null;
}

let stopCurrent: (() => void) | null = null;

export function stopSpeaking() {
  const stop = stopCurrent;
  stopCurrent = null;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  stop?.();
}

/** The list of voices often arrives a moment after the page. */
function voicesReady(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((done) => {
    const finish = () => { synth.removeEventListener?.('voiceschanged', finish); window.clearTimeout(timer); done(synth.getVoices()); };
    const timer = window.setTimeout(finish, 800);
    synth.addEventListener?.('voiceschanged', finish);
  });
}

export async function speak(text: string, lang: Lang, onEnd: () => void): Promise<SpeechResult> {
  if (!('speechSynthesis' in window)) return 'unsupported';
  stopSpeaking();
  let ended = false;
  const end = () => { if (!ended) { ended = true; onEnd(); } };
  stopCurrent = end;
  const voice = pickVoice(await voicesReady(), lang);
  if (ended) return 'ok'; // stopped while the voices were loading
  if (voice === null) {
    stopCurrent = null;
    return 'no-voice';
  }
  const pieces = speechPieces(text);
  if (!pieces.length) { stopSpeaking(); return 'ok'; }
  // Some devices list no voices, or accept the text and stay silent: if nothing starts, say so instead of waiting.
  let started: (r: SpeechResult) => void = () => undefined;
  const result = new Promise<SpeechResult>((done) => { started = done; });
  const timer = window.setTimeout(() => { started('no-voice'); if (!ended) stopSpeaking(); }, 5000);
  stopCurrent = () => { window.clearTimeout(timer); end(); started('ok'); };
  pieces.forEach((piece, i) => {
    const u = new SpeechSynthesisUtterance(piece);
    u.lang = lang === 'bn' ? 'bn-BD' : 'en-US';
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    u.rate = 0.92;
    u.onstart = () => { window.clearTimeout(timer); started('ok'); };
    u.onerror = (e) => { window.clearTimeout(timer); end(); started(e.error === 'canceled' || e.error === 'interrupted' ? 'ok' : 'no-voice'); };
    if (i === pieces.length - 1) u.onend = end;
    window.speechSynthesis.speak(u);
  });
  return result;
}
