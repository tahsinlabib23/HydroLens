import type { ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import { say } from '../../i18n/localise';
import type { Remote } from '../../state/useRemote';

/** Work in progress: a slow swell, like water, with words that say what is being waited for. */
export function Waiting({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return (
    <div role="status" className={`max-w-sm ${className}`}>
      <div className="h-0.5 overflow-hidden rounded-full bg-white/10">
        <div className="swell h-full rounded-full bg-accent" />
      </div>
      <p className="mt-2.5 text-sm text-mist">{children || say('Loading…', 'আনা হচ্ছে…')}</p>
    </div>
  );
}

/** There is nothing here, or this server does not have it. Says why, and what the user can do instead. */
export function Nothing({ title, children, className = '' }: { title: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={`border-l-2 border-white/20 py-1 pl-4 ${className}`}>
      <p className="text-sm font-semibold text-foam">{title}</p>
      {children && <div className="mt-1 text-sm leading-relaxed text-mist">{children}</div>}
    </div>
  );
}

/** Something went wrong, in the server's own words, with a way to try again. */
export function Problem({ message, onRetry, retryLabel, className = '' }: { message: ReactNode; onRetry?: () => void; retryLabel?: string; className?: string }) {
  return (
    <div role="alert" className={`border-l-2 border-loss py-1 pl-4 ${className}`}>
      <p className="text-sm leading-relaxed text-foam">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-sm btn-quiet mt-2.5">
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          {retryLabel ?? say('Try again', 'আবার চেষ্টা করুন')}
        </button>
      )}
    </div>
  );
}

/** Draws `children` once the data is there, and the matching note before that. */
export function WhenReady<T>({
  of,
  waiting,
  missing,
  children,
}: {
  of: Remote<T>;
  waiting?: ReactNode;
  /** Shown when the server does not have this data. */
  missing?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (of.data !== null) return <>{children(of.data)}</>;
  if (of.state === 'error') return <Problem message={of.message} onRetry={of.reload} />;
  if (of.state === 'missing') return <>{missing ?? <Nothing title={say('Not available on this server.', 'এই সার্ভারে এটি নেই।')}>{of.message}</Nothing>}</>;
  if (of.state === 'ready') return <>{missing ?? <Nothing title={say('No data.', 'তথ্য নেই।')} />}</>;
  return <Waiting>{waiting}</Waiting>;
}
