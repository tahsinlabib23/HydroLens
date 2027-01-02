/** Fetching a file with progress. The answer is checked first, so an error page is never saved as a "report". */

export type FileProblem = 'offline' | 'gone' | 'not_made' | 'too_many' | 'broken_off' | 'login';

export class FileFailed extends Error {
  readonly problem: FileProblem;
  constructor(problem: FileProblem) {
    super(problem);
    this.problem = problem;
  }
}

export interface Progress {
  loaded: number;
  /** null when the server does not say how big the file is */
  total: number | null;
}

/** What a refused download means for the reader. */
export function problemOf(status: number): FileProblem {
  if (status === 401) return 'login';
  if (status === 404 || status === 410) return 'gone';
  if (status === 429) return 'too_many';
  return 'not_made';
}

const isFile = (type: string | null) => !/^(text\/html|application\/json)/i.test(type || '');

export async function fetchFile(url: string, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new FileFailed('offline');
  }
  const type = res.headers.get('content-type');
  if (!res.ok || !isFile(type)) throw new FileFailed(res.ok ? 'not_made' : problemOf(res.status));
  const total = Number(res.headers.get('content-length')) || null;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  onProgress({ loaded, total });
  try {
    const reader = res.body!.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      loaded += value.length;
      onProgress({ loaded, total });
    }
  } catch (error) {
    if (signal.aborted) throw error;
    throw new FileFailed('broken_off');
  }
  if (!loaded || (total !== null && loaded < total && !res.headers.get('content-encoding'))) throw new FileFailed('broken_off');
  return new Blob(parts, { type: type || 'application/octet-stream' });
}

/** The size of a file without fetching it: one byte is asked for, and the answer tells the whole length. */
export async function sizeOf(url: string, signal: AbortSignal): Promise<number | null> {
  try {
    const res = await fetch(url, { signal, headers: { Range: 'bytes=0-0' } });
    void res.body?.cancel().catch(() => {});
    return res.status === 206 ? sizeFromRange(res.headers.get('content-range')) : null;
  } catch {
    return null; // the size is only a help, the download itself says what is wrong
  }
}

/** "bytes 0-0/28530769" */
export function sizeFromRange(header: string | null): number | null {
  const size = Number(/\/(\d+)$/.exec(header || '')?.[1]);
  return size > 0 ? size : null;
}

/** "28.5", "7.1" or "0.06" */
export const megabytes = (bytes: number): string => {
  const mb = bytes / 1_000_000;
  return mb >= 0.1 ? mb.toFixed(1) : Math.max(mb, 0.01).toFixed(2);
};

export function saveFile(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000); // the browser needs it until the file is written
}
