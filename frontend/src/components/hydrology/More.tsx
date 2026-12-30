import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** Details a reader can ask for. The content is built when it is first opened, so slow sources are only asked then. */
export function More({ title, hint, children, className = '' }: { title: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className={`group border-y border-line ${className}`} onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-6 py-3.5 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-base font-semibold text-foam">{title}</span>
          {hint && <span className="mt-0.5 block text-sm leading-relaxed text-mist">{hint}</span>}
        </span>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-mist transition-transform duration-500 ease-river group-open:rotate-180" />
      </summary>
      <div className="pb-9 pt-4">{opened && children}</div>
    </details>
  );
}
