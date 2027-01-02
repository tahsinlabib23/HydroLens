import { Check, Download, X } from 'lucide-react';
import { say } from '../../i18n/localise';
import { megabytes } from '../reports/download.ts';
import { problemWords, useDownload } from '../reports/useDownload';

/** A button for one file of the check. A refused file is explained here instead of replacing the page with the server's answer. */
export function SaveFile({ url, fileName, name, small = false }: { url: string; fileName: string; name: string; small?: boolean }) {
  const { state, start, cancel } = useDownload(url, fileName);
  const loading = state.is === 'loading';
  const Icon = loading ? X : state.is === 'saved' ? Check : Download;
  const got = loading && state.loaded ? megabytes(state.loaded) : null;
  return (
    <div className={small ? '' : 'lg:w-full'}>
      <button type="button" onClick={loading ? cancel : () => void start()} aria-label={loading ? say(`Stop: ${name}`, `থামান: ${name}`) : name} className={`btn btn-quiet tabular ${small ? 'btn-sm min-h-[40px]' : 'lg:w-full'}`}>
        <Icon className="h-4 w-4" aria-hidden="true" />
        {!loading ? name : got ? say(`${got} MB so far`, `${got} মেগাবাইট এসেছে`) : say('Being prepared…', 'তৈরি হচ্ছে…')}
      </button>
      <p aria-live="polite" className={`max-w-[250px] text-xs leading-relaxed ${state.is === 'failed' ? 'mt-1.5 text-place-text' : 'sr-only'}`}>
        {state.is === 'failed' ? problemWords(state.problem) : state.is === 'saved' ? say('Saved to your downloads.', 'আপনার ডাউনলোড ফোল্ডারে রাখা হয়েছে।') : ''}
      </p>
    </div>
  );
}
