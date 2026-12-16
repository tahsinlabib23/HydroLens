import { useId, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface InfoTipProps {
  text: string;
}

const TIP_WIDTH = 256;

/** Small "?" button. Hover or keyboard focus shows the explanation; screen readers get it as a description. */
export function InfoTip({ text }: InfoTipProps) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  // Keep the tooltip on screen: centre it, unless the icon is close to the left or right edge
  const [align, setAlign] = useState<'center' | 'left' | 'right'>('center');
  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const mid = r.left + r.width / 2;
    if (mid - TIP_WIDTH / 2 < 8) setAlign('left');
    else if (mid + TIP_WIDTH / 2 > window.innerWidth - 8) setAlign('right');
    else setAlign('center');
  };
  const pos =
    align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2';
  return (
    <span className="relative inline-flex items-center group align-middle font-normal" onMouseEnter={place}>
      <button
        ref={btn}
        type="button"
        aria-label="More information"
        aria-describedby={id}
        onFocus={place}
        className="text-slate-500 hover:text-brand-600 focus-visible:text-brand-600 inline-flex items-center justify-center w-6 h-6 -m-1 rounded-full"
      >
        <HelpCircle className="w-4 h-4" aria-hidden="true" />
      </button>
      <span
        id={id}
        role="tooltip"
        className={`pointer-events-none hidden group-hover:block group-focus-within:block absolute bottom-full ${pos} mb-1.5 w-64 max-w-[80vw] px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-normal leading-snug shadow-lg z-50 text-left normal-case`}
      >
        {text}
      </span>
    </span>
  );
}
