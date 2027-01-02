import { useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { say } from '../../i18n/localise';

interface SheetProps {
  title: ReactNode;
  /** One or two lines under the title. */
  intro?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** 'narrow' is the report sheet of the design (440 px); 'wide' is for lists and tables. */
  size?: 'narrow' | 'medium' | 'wide';
  /** 'side' slides in from the right edge and keeps the picture behind it in view. */
  place?: 'centre' | 'side';
  /** Stays at the bottom while the content scrolls: the main action. */
  footer?: ReactNode;
  /** Only text, nothing to press: the text itself then takes the focus, so that the arrow keys can scroll it. */
  reading?: boolean;
}

const WIDTH = { narrow: 'sm:max-w-[440px]', medium: 'sm:max-w-[640px]', wide: 'sm:max-w-[980px]' };

/** A window over the current screen. On phones it rises from the bottom edge, where the thumb is. */
export function Sheet({ title, intro, onClose, children, size = 'narrow', place = 'centre', footer, reading }: SheetProps) {
  const titleId = useId();
  const ref = useDialogFocus<HTMLDivElement>(true, onClose);
  const side = place === 'side';
  return createPortal(
    <div
      className={`fade-in fixed inset-0 z-[70] flex bg-[rgba(2,10,11,0.55)] backdrop-blur-[8px] ${
        side ? 'items-end justify-end sm:items-stretch' : 'items-end justify-center sm:items-center sm:p-6'
      }`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`sheet-in flex max-h-[92dvh] w-full flex-col overflow-hidden border border-line bg-[rgba(8,24,27,0.96)] shadow-sheet ${WIDTH[size]} ${
          side ? 'rounded-t-[26px] sm:max-h-none sm:rounded-l-[26px] sm:rounded-tr-none' : 'rounded-t-[26px] sm:rounded-[26px]'
        }`}
      >
        <header className="flex items-start justify-between gap-3 px-6 pb-3 pt-6 sm:px-7 sm:pt-7">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[22px] font-extrabold leading-tight tracking-[-0.01em] text-foam">
              {title}
            </h2>
            {intro && <div className="mt-2 text-sm leading-relaxed text-mist">{intro}</div>}
          </div>
          <button type="button" onClick={onClose} className="btn-icon -mr-2 -mt-2" aria-label={say('Close', 'বন্ধ করুন')}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div
          {...(reading ? { tabIndex: 0, role: 'region', 'aria-labelledby': titleId } : {})}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-text sm:px-7"
        >
          {children}
        </div>
        {footer && <footer className="border-t border-hair px-6 pt-4 pb-[calc(1rem+var(--safe-bottom))] sm:px-7">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
