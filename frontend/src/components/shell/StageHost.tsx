import { Suspense, useEffect, useState, type ReactNode } from 'react';
import type { StageId } from '../../state/route.ts';
import { Waiting } from '../ui/Notes';
import { Guard } from './Guard';

/** Long enough for the cross-fade between screens. */
const FADE_MS = 950;

/**
 * One full-screen stage. It is built when first opened, or earlier when `warm` says it will be needed next.
 * `keep`: it then stays (the map, which is slow to build); otherwise it is removed after it has faded out, so 3D
 * scenes stop using the graphics card.
 */
export function StageHost({
  id,
  now,
  label,
  keep = false,
  warm = false,
  scroll = false,
  className = '',
  children,
}: {
  id: StageId;
  now: StageId;
  label: string;
  keep?: boolean;
  warm?: boolean;
  /** A page that scrolls below the header and above the dock. */
  scroll?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const on = id === now;
  const [built, setBuilt] = useState(on);
  // drawn once while still invisible, so that the first opening fades in too
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (on) {
      setBuilt(true);
      const frame = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(frame);
    }
    setShown(false);
    if (keep) return;
    const timer = window.setTimeout(() => setBuilt(false), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [on, keep]);
  useEffect(() => {
    if (warm) setBuilt(true);
  }, [warm]);

  if (!built && !on) return null;
  const content = (
    <Guard name={id}>
      <Suspense fallback={<div className="grid h-full min-h-[60vh] place-items-center"><Waiting className="w-56" /></div>}>{children}</Suspense>
    </Guard>
  );
  return (
    <section id={`stage-${id}`} aria-label={label} className={`stage ${on && shown ? 'is-on' : ''} ${className}`}>
      {scroll ? (
        <div className="page-scroll">{content}</div>
      ) : (
        content
      )}
    </section>
  );
}
