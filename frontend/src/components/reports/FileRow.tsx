import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDownToLine, Check, RotateCw, X } from 'lucide-react';
import { say } from '../../i18n/localise';
import { megabytes, sizeOf } from './download.ts';
import { problemWords, useDownload } from './useDownload';

interface RowProps {
  /** the ending of the file, drawn on its sheet: PDF, ZIP */
  ending: string;
  name: ReactNode;
  about: ReactNode;
}

/** One file of the check on the server: what it is, how big, and its download with progress. */
export function FileRow({ ending, name, about, url, fileName, bytes }: RowProps & { url: string; fileName: string; bytes?: number | null }) {
  const { state, start, cancel } = useDownload(url, fileName);
  const loading = state.is === 'loading';
  const share = loading && state.total ? Math.round((100 * state.loaded) / state.total) : null;
  const mb = (n: number) => say(`${megabytes(n)} MB`, `${megabytes(n)} মেগাবাইট`);
  return (
    <li className="border-t border-hair first:border-t-0">
      <Row ending={ending} name={name} about={about} size={bytes ? mb(bytes) : null}>
        {loading ? (
          <button type="button" onClick={cancel} className="btn-icon" aria-label={say(`Stop the download: ${fileName}`, `ডাউনলোড থামান: ${fileName}`)}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : (
          <SaveButton onClick={start} saved={state.is === 'saved'} name={name} />
        )}
      </Row>
      <div aria-live="polite">
        {loading && (
          <div className="pb-4 pl-[58px] pr-2">
            <div className="h-1 overflow-hidden rounded-full bg-white/10">
              <div className={`h-full rounded-full bg-accent ${share === null ? 'swell' : 'transition-[width] duration-300 ease-river'}`} style={share === null ? undefined : { width: `${share}%` }} />
            </div>
            <p className="tabular mt-1.5 text-xs text-mist">
              {!state.loaded
                ? say('The server is preparing the file…', 'সার্ভার ফাইলটি তৈরি করছে…')
                : state.total
                  ? say(`${megabytes(state.loaded)} of ${megabytes(state.total)} MB`, `${megabytes(state.total)} মেগাবাইটের মধ্যে ${megabytes(state.loaded)}`)
                  : mb(state.loaded)}
            </p>
          </div>
        )}
        {state.is === 'saved' && <p className="pb-4 pl-[58px] pr-2 text-xs text-accent-text">{say('Saved to your downloads.', 'আপনার ডাউনলোড ফোল্ডারে রাখা হয়েছে।')}</p>}
        {state.is === 'failed' && <p className="pb-4 pl-[58px] pr-2 text-xs leading-relaxed text-place-text">{problemWords(state.problem)}</p>}
      </div>
    </li>
  );
}

/** The marked areas are already here, so there is nothing to wait for. */
export function ReadyRow({ onSave, ready, waiting, onRetry, ...row }: RowProps & { onSave: () => void; ready: boolean; waiting: ReactNode; onRetry?: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <li className="border-t border-hair first:border-t-0">
      <Row {...row} size={ready ? null : waiting}>
        {onRetry ? (
          <button type="button" onClick={onRetry} className="btn-icon" aria-label={say('Try again', 'আবার চেষ্টা করুন')} title={say('Try again', 'আবার চেষ্টা করুন')}>
            <RotateCw className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        ) : (
          <SaveButton
            onClick={() => {
              onSave();
              setSaved(true);
            }}
            saved={saved}
            disabled={!ready}
            name={row.name}
          />
        )}
      </Row>
      <div aria-live="polite">{saved && <p className="pb-4 pl-[58px] pr-2 text-xs text-accent-text">{say('Saved to your downloads.', 'আপনার ডাউনলোড ফোল্ডারে রাখা হয়েছে।')}</p>}</div>
    </li>
  );
}

function Row({ ending, name, about, size, children }: RowProps & { size: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 py-3.5">
      <Sheetlet ending={ending} />
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-bold leading-snug text-foam">{name}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-mist">{about}</p>
        {size && <p className="tabular mt-0.5 text-2xs text-haze">{size}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SaveButton({ onClick, saved, disabled, name }: { onClick: () => void; saved: boolean; disabled?: boolean; name: ReactNode }) {
  const word = saved ? say('Save again', 'আবার নিন') : say('Download', 'ডাউনলোড');
  const Icon = saved ? Check : ArrowDownToLine;
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={typeof name === 'string' ? `${word}: ${name}` : word} title={word} className="btn btn-quiet !h-11 !w-11 !p-0">
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </button>
  );
}

/** A small sheet of paper with the ending of the file on it. */
function Sheetlet({ ending }: { ending: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 42 50" className="h-[50px] w-[42px] shrink-0" fill="none">
      <path d="M4 1.5h22L38 13v35.5H4z" className="fill-tide stroke-white/25" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M26 1.5V13h12" className="stroke-white/25" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M10 20c5-4 8 4 13 0s7 2 9 0" className="stroke-accent-text/70" strokeWidth="1.4" strokeLinecap="round" />
      <text x="21" y="40" textAnchor="middle" className="fill-foam text-[9.5px] font-bold">
        {ending}
      </text>
    </svg>
  );
}

/** The size of a file on the server, asked for without fetching it. */
export function useFileSize(url: string | null): number | null {
  const [size, setSize] = useState<{ url: string; bytes: number | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    void sizeOf(url, stop.signal).then((bytes) => !stop.signal.aborted && setSize({ url, bytes }));
    return () => stop.abort();
  }, [url]);
  return size?.url === url ? size.bytes : null;
}
