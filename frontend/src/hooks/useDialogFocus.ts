import { useEffect, useRef } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The open windows, the newest last. */
const opened: Array<{ modal: boolean }> = [];
/** The one the keyboard belongs to: a card or panel lying under a window must not close with it. */
const onTop = () => [...opened].reverse().find((dialog) => dialog.modal) || opened.at(-1);

/**
 * Keyboard behaviour for a dialog: moves focus inside when it opens, keeps Tab / Shift+Tab inside
 * when `modal`, closes on Escape, and returns focus to whatever opened it.
 */
export function useDialogFocus<T extends HTMLElement>(open: boolean, onClose: () => void, modal = true) {
  const ref = useRef<T | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const box = ref.current;
    // [data-autofocus] marks a better first stop than the close button, such as the first field of a form
    const first = box?.querySelector<HTMLElement>('[data-autofocus]') || box?.querySelector<HTMLElement>(FOCUSABLE);
    (first || box)?.focus();

    const me = { modal };
    opened.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (onTop() !== me) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (!modal || e.key !== 'Tab' || !ref.current) return;
      const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      } else if (!ref.current.contains(document.activeElement)) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onKey);

    // What had the focus may be replaced (a list by the answer it waited for) or switched off. The browser then drops the
    // focus to the page behind; it stays in the window instead.
    let later = 0;
    const keepInside = () => {
      if (onTop() === me && (!document.activeElement || document.activeElement === document.body)) ref.current?.focus({ preventScroll: true });
    };
    const watch = new MutationObserver(() => {
      keepInside();
      window.clearTimeout(later);
      later = window.setTimeout(keepInside, 60); // a button that was switched off loses the focus only after the next drawing
    });
    if (modal && box) watch.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => {
      watch.disconnect();
      window.clearTimeout(later);
      opened.splice(opened.indexOf(me), 1);
      document.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open, modal]);

  return ref;
}
