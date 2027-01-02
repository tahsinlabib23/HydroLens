import { useCallback, useEffect, useState } from 'react';
import { prepareOffline } from '../utils/offline';
import { sendWaiting, useWaitingReports, type SentReport } from '../utils/outbox';

/** After the page itself has loaded, so that keeping a copy does not slow down the first visit. */
const COPY_AFTER_MS = 4000;
/** The pause grows while nothing gets through: every try counts against the server's limit for reports. */
const TRY_AGAIN_MS = 30_000;
const LONGEST_PAUSE_MS = 10 * 60_000;

/** Reports written without a connection: they leave by themselves as soon as the server answers again. */
export function useOutbox(apiOnline: boolean | null, onSent: () => void) {
  const waitingReports = useWaitingReports();
  const [sentLate, setSentLate] = useState<SentReport[]>([]);
  const toSend = waitingReports.filter((report) => !report.problem).length;

  useEffect(() => {
    if (!apiOnline || !toSend) return;
    let pause = TRY_AGAIN_MS;
    let timer = 0;
    let stopped = false;
    const send = async () => {
      window.clearTimeout(timer);
      const sent = await sendWaiting();
      if (sent.length) {
        setSentLate((before) => [...before, ...sent]);
        onSent();
      }
      if (stopped) return;
      timer = window.setTimeout(send, pause);
      pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
    };
    void send();
    // a short break is over before anybody noticed it, so `apiOnline` alone would not start a second try
    const back = () => {
      pause = TRY_AGAIN_MS;
      void send();
    };
    window.addEventListener('online', back);
    return () => {
      stopped = true;
      window.removeEventListener('online', back);
      window.clearTimeout(timer);
    };
  }, [apiOnline, toSend, onSent]);

  useEffect(() => {
    const timer = window.setTimeout(() => void prepareOffline(), COPY_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return { waitingReports, sentLate, dismissSentLate: useCallback(() => setSentLate([]), []) };
}
