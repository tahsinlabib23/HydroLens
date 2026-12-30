import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { say } from '../../../i18n/localise';

/**
 * One of the three steps. It opens in place, and gets its tick only when it holds something that can be sent.
 * `picture`: what it holds, small, at the right edge of the closed step.
 */
export function Step({
  number,
  title,
  line,
  done,
  trouble,
  open,
  onToggle,
  picture,
  children,
}: {
  number: number;
  title: string;
  line: ReactNode;
  done: boolean;
  trouble?: boolean;
  open: boolean;
  onToggle: () => void;
  picture?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const card = useRef<HTMLLIElement>(null);
  // the step above has just closed, or this one is taller than the window: begin reading at its title
  useEffect(() => {
    if (!open) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = requestAnimationFrame(() => card.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return (
    <li
      ref={card}
      className={`overflow-hidden rounded-2xl border transition-colors duration-300 ease-river ${
        trouble ? 'border-loss' : done ? 'border-accent bg-accent/[0.12]' : open ? 'border-white/25' : 'border-line hover:border-accent'
      }`}
    >
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex min-h-[72px] w-full items-center gap-3.5 rounded-2xl px-[18px] py-3 text-left focus-visible:!outline-offset-[-3px]">
          <span className={`grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full text-[13px] font-extrabold ${done ? 'bg-accent text-accent-ink' : 'bg-accent-strong/[0.18] text-accent-text'}`}>
            {done ? <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /> : number}
            {done && <span className="sr-only">{say('Done:', 'হয়েছে:')}</span>}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold leading-snug text-foam">{title}</span>
            <span className={`mt-0.5 block text-[13px] font-medium leading-snug ${trouble ? 'text-loss-text' : 'text-mist'}`}>{line}</span>
          </span>
          {!open && picture}
          <ChevronDown className={`h-4 w-4 shrink-0 ${picture && !open ? 'max-[420px]:hidden' : ''} text-haze transition-transform duration-300 ease-river ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </h3>
      <div id={id} hidden={!open} className="fade-in px-[18px] pb-[18px] pt-1">
        {open && children}
      </div>
    </li>
  );
}
