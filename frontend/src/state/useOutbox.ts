import { useCallback, useEffect, useState } from 'react';
import { prepareOffline } from '../utils/offline';
import { sendWaiting, useWaitingReports, type SentReport } from '../utils/outbox';

/** After the page itself has loaded, so that keeping a copy does not slow down the first visit. */
const COPY_AFTER_MS = 4000;
const TRY_AGAIN_MS = 30_000;

/** Reports written without a connection: they leave by themselves as soon as the server answers again. */
export function useOutbox(apiOnline: boolean | null, onSent: () => void) {
  const waitingReports = useWaitingReports();
  const [sentLate, setSentLate] = useState<SentReport[]>([]);
  const toSend = waitingReports.filter((report) => !report.problem).length;

  useEffect(() => {
    if (!apiOnline || !toSend) return;
    const send = () =>
      void sendWaiting().then((sent) => {
        if (!sent.length) return;
        setSentLate((before) => [...before, ...sent]);
        onSent();
      });
    send();
    // a short break is over before anybody noticed it, so `apiOnline` alone would not start a second try
    window.addEventListener('online', send);
    const timer = window.setInterval(send, TRY_AGAIN_MS);
    return () => {
      window.removeEventListener('online', send);
      window.clearInterval(timer);
    };
  }, [apiOnline, toSend, onSent]);

  useEffect(() => {
    const timer = window.setTimeout(() => void prepareOffline(), COPY_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return { waitingReports, sentLate, dismissSentLate: useCallback(() => setSentLate([]), []) };
}
