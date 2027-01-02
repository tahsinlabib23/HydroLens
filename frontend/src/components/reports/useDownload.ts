import { useCallback, useEffect, useRef, useState } from 'react';
import { say } from '../../i18n/localise';
import { fetchFile, FileFailed, saveFile, type FileProblem, type Progress } from './download.ts';

export type DownloadState = { is: 'idle' } | ({ is: 'loading' } & Progress) | { is: 'saved' } | { is: 'failed'; problem: FileProblem };

/** One file: start, progress, cancel, and what went wrong. It stops when the window closes. */
export function useDownload(url: string, name: string) {
  const [state, setState] = useState<DownloadState>({ is: 'idle' });
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const start = useCallback(async () => {
    if (running.current) return;
    const stop = new AbortController();
    running.current = stop;
    setState({ is: 'loading', loaded: 0, total: null });
    try {
      const blob = await fetchFile(url, (p) => !stop.signal.aborted && setState({ is: 'loading', ...p }), stop.signal);
      saveFile(blob, name);
      setState({ is: 'saved' });
    } catch (error) {
      if (stop.signal.aborted) return;
      const problem = error instanceof FileFailed ? error.problem : 'broken_off';
      setState({ is: 'failed', problem });
      if (problem === 'login') window.dispatchEvent(new Event('login-ended'));
    } finally {
      if (running.current === stop) running.current = null;
    }
  }, [url, name]);

  const cancel = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setState({ is: 'idle' });
  }, []);
  return { state, start, cancel };
}

export const problemWords = (problem: FileProblem): string =>
  ({
    offline: () => say('Cannot reach the server. Check your connection and try again.', 'সার্ভারে পৌঁছানো যাচ্ছে না। সংযোগ দেখে আবার চেষ্টা করুন।'),
    login: () => say('Please log in first.', 'আগে লগইন করুন।'),
    gone: () => say('The server no longer has this file. The other files of this check may still work. A new satellite check makes it again.', 'সার্ভারে এই ফাইলটি আর নেই। এই পর্যবেক্ষণের অন্য ফাইলগুলো থাকতে পারে। নতুন স্যাটেলাইট পর্যবেক্ষণ চালালে ফাইলটি আবার তৈরি হবে।'),
    not_made: () => say('The server could not make this file. A program it needs may be missing there. Try again later, or take one of the other files.', 'সার্ভার ফাইলটি তৈরি করতে পারেনি। সেখানে দরকারি কোনো প্রোগ্রাম না-ও থাকতে পারে। পরে আবার চেষ্টা করুন, অথবা অন্য একটি ফাইল নিন।'),
    too_many: () => say('Too many files in a short time. Wait a few minutes and try again.', 'অল্প সময়ে অনেক ফাইল চাওয়া হয়েছে। কয়েক মিনিট পরে আবার চেষ্টা করুন।'),
    broken_off: () => say('The download broke off before the end. Nothing was saved. Try again.', 'ডাউনলোড মাঝপথে থেমে গেছে। কিছু সংরক্ষণ হয়নি। আবার চেষ্টা করুন।'),
  })[problem]();
