import { useEffect } from 'react';

// An open window has an entry of its own in the browser's history, so that Back (on a phone: the gesture everybody uses)
// closes the window and not the screen under it. The address stays the same.
const MARK = 'hydrolensWindow';

/** Is the entry on top the one of a window? */
export const isWindowEntry = () => Boolean(window.history.state?.[MARK]);

export function useWindowEntry(open: boolean) {
  useEffect(() => {
    if (open) {
      if (!isWindowEntry()) window.history.pushState({ [MARK]: true }, '');
      return;
    }
    // Closed with its button: take the entry away again. Not at once, because what closed the window may also have
    // opened another window, or a screen (which takes the place of the entry, see useRoute).
    const timer = window.setTimeout(() => isWindowEntry() && window.history.back(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);
}
