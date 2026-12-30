import { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { say } from '../../i18n/localise';
import type { GivenPassword } from './AccountBook';

/** The only moment this password can be read. It goes away with a press, and with the page. */
export function TemporaryPassword({ given, onHide }: { given: GivenPassword; onHide: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  // it may have been asked for far down the list
  useEffect(() => {
    setCopied(null);
    box.current?.focus();
    box.current?.scrollIntoView({ block: 'nearest' });
  }, [given]);
  const copy = () =>
    // the clipboard is missing on plain http pages; the password can still be selected by hand
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(given.password))
      .then(
        () => setCopied('yes'),
        () => setCopied('no'),
      );
  return (
    <div ref={box} tabIndex={-1} role="group" aria-labelledby="given-password" className="fade-in mt-8 border-y-2 border-place bg-deep px-4 py-6 sm:px-7">
      <p id="given-password" className="text-sm font-semibold text-place-text">
        {say(`Temporary password for ${given.username}, shown only now`, `${given.username}-এর সাময়িক পাসওয়ার্ড, শুধু এখনই দেখা যাবে`)}
      </p>
      <p className="mt-2.5 break-all text-[26px] font-bold leading-tight tracking-wide text-foam">
        <code translate="no" className="select-all">
          {given.password}
        </code>
      </p>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-mist">
        {say('Give it to them in person or by phone. At the first login they choose their own password.', 'সরাসরি বা ফোনে জানান। প্রথমবার লগইন করে তাঁরা নিজের পাসওয়ার্ড দেবেন।')}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void copy()} className="btn btn-light">
          <Copy className="h-[18px] w-[18px]" aria-hidden="true" />
          {say('Copy', 'কপি করুন')}
        </button>
        <button type="button" onClick={onHide} className="btn btn-quiet">
          {say('Done, hide it', 'হয়েছে, লুকান')}
        </button>
        <span role="status" className="text-sm text-foam">
          {copied === 'yes' ? say('Copied', 'কপি হয়েছে') : copied === 'no' ? say('Could not copy. Select the password and copy it yourself.', 'কপি করা গেল না। পাসওয়ার্ডটি বেছে নিজে কপি করুন।') : ''}
        </span>
      </div>
    </div>
  );
}
