import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { say } from '../../i18n/localise';
import { shareAfterKey, shareAt } from './dividerPlace.ts';

/** The white line with its grip. Dragging it anywhere along its height, or the arrow keys, moves it. */
export function Divider({ share, onShare, frame, spoken }: { share: number; onShare: (share: number) => void; frame: RefObject<HTMLElement>; spoken: string }) {
  const grab = useRef<number | null>(null);

  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const box = frame.current!.getBoundingClientRect();
    grab.current = e.clientX - (box.left + (box.width * share) / 100);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (grab.current === null) return;
    const box = frame.current!.getBoundingClientRect();
    onShare(shareAt(e.clientX, grab.current, box.left, box.width));
  };
  const end = () => {
    grab.current = null;
  };
  const key = (e: KeyboardEvent) => {
    const next = shareAfterKey(share, e.key, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    onShare(next);
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={say('Line between the two pictures', 'দুই ছবির মাঝের রেখা')}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share)}
      aria-valuetext={spoken}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={key}
      style={{ left: `${share}%` }}
      className="group absolute inset-y-0 z-10 w-11 -translate-x-1/2 cursor-ew-resize touch-none select-none outline-none"
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_6px_rgba(0,0,0,0.45)]" />
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-1/2 grid h-[46px] w-[46px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-[#0a2422] shadow-[0_6px_22px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-river group-active:scale-95 group-focus-visible:outline group-focus-visible:outline-[3px] group-focus-visible:outline-offset-[3px] group-focus-visible:outline-accent"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M3 12h18" />
        </svg>
      </span>
    </div>
  );
}
