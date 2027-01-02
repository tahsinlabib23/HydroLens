import { useRef, useState, type ChangeEvent } from 'react';
import { Download, FileUp } from 'lucide-react';
import { isOffline } from '../../../api/client';
import { say } from '../../../i18n/localise';

type Outcome = { ok: boolean; text: string; detail?: string } | null;

/**
 * An empty template to download and, for officials, the filled file to hand in. The server checks every record and
 * takes the file only as a whole; its own words name the record that is wrong.
 */
export function RecordFile({ template, name, onFile, onUnsure }: { template: string; name: string; onFile?: (collection: unknown) => Promise<string>; /** The answer was lost: show what the server has now. */ onUnsure?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onFile) return;
    setBusy(true);
    setOutcome(null);
    try {
      let collection: unknown;
      try {
        collection = JSON.parse(await file.text());
      } catch {
        setOutcome({ ok: false, text: say('This file is not GeoJSON. Fill in the template and save it as .geojson.', 'ফাইলটি GeoJSON নয়। টেমপ্লেট পূরণ করে .geojson হিসেবে সংরক্ষণ করুন।') });
        return;
      }
      setOutcome({ ok: true, text: await onFile(collection) });
    } catch (error) {
      if (isOffline(error)) {
        onUnsure?.();
        setOutcome({ ok: false, text: say('The connection broke, so it is not known whether the file arrived. Look at the list before you upload it again.', 'সংযোগ কেটে গেছে, তাই ফাইলটি পৌঁছেছে কি না জানা যায়নি। আবার দেওয়ার আগে তালিকা দেখে নিন।') });
      } else setOutcome({ ok: false, text: say('The server did not take the file. Nothing was saved.', 'সার্ভার ফাইলটি নেয়নি। কিছুই জমা হয়নি।'), detail: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <a href={template} download className="btn btn-sm btn-quiet !min-h-[40px]">
          <Download className="h-4 w-4" aria-hidden="true" />
          {say(`Empty template: ${name}`, `খালি টেমপ্লেট: ${name}`)}
        </a>
        {onFile && (
          <>
            <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn btn-sm btn-quiet !min-h-[40px]">
              <FileUp className="h-4 w-4" aria-hidden="true" />
              {busy ? say('Checking the file…', 'ফাইল দেখা হচ্ছে…') : say('Upload the filled file', 'পূরণ করা ফাইল দিন')}
            </button>
            <input ref={input} type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={pick} className="hidden" tabIndex={-1} aria-label={say(`Filled file: ${name}`, `পূরণ করা ফাইল: ${name}`)} />
          </>
        )}
      </div>
      {outcome && (
        <p role={outcome.ok ? 'status' : 'alert'} className={`mt-2.5 text-[13px] leading-relaxed ${outcome.ok ? 'text-leaf' : 'text-loss-text'}`}>
          {outcome.text}
          {outcome.detail && <span className="mt-0.5 block text-mist">{outcome.detail}</span>}
        </p>
      )}
    </div>
  );
}
