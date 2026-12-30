import { RotateCw } from 'lucide-react';

/** Starts a check on the server and shows that it is running. */
export function RunButton({ busy, onRun, children }: { busy: boolean; onRun: () => void; children: string }) {
  return (
    <button type="button" disabled={busy} onClick={onRun} className="btn btn-primary">
      <RotateCw className={`h-[18px] w-[18px] ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
      {children}
    </button>
  );
}

/** What went wrong with the check, in the server's words. */
export function RunError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-4 border-l-2 border-loss py-0.5 pl-3.5 text-sm leading-relaxed text-foam">
      {message}
    </p>
  );
}
