import { HelpCircle } from 'lucide-react';

interface InfoTipProps {
  text: string;
}

export function InfoTip({ text }: InfoTipProps) {
  return (
    <span className="relative inline-flex items-center group align-middle">
      <button
        type="button"
        aria-label={text}
        className="text-slate-400 hover:text-brand-600 focus:outline-none focus:text-brand-600 inline-flex items-center"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-56 px-2.5 py-2 rounded-lg bg-slate-900 text-white text-[11px] font-normal leading-snug shadow-lg z-50 text-left"
      >
        {text}
      </span>
    </span>
  );
}
