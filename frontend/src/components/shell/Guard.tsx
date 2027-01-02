import { Component, type ErrorInfo, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { say } from '../../i18n/localise';
import { Problem } from '../ui/Notes';

interface GuardProps {
  children: ReactNode;
  name: string;
  /** For a window over the page: the message then lies over the page too, and can be closed. */
  onClose?: () => void;
  /** The part is not open now: its failure is no news yet. */
  quiet?: boolean;
}

/** The code of a part could not be fetched: no connection, or a newer version of the site has replaced it. */
const isMissingCode = (error: unknown) =>
  /dynamically imported module|importing a module script failed|preload css|loading chunk/i.test(error instanceof Error ? error.message : String(error));

/** One broken part must not take the whole page with it. */
export class Guard extends Component<GuardProps, { error: unknown }> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('unknown') };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.name}]`, error, info.componentStack);
  }
  /** React remembers code that failed to load, so only a new page can fetch it. The address keeps the screen and the place. */
  retry = () => (isMissingCode(this.state.error) ? window.location.reload() : this.setState({ error: null }));
  render() {
    const { error } = this.state;
    const { onClose, quiet, children } = this.props;
    if (error === null) return children;
    if (quiet) return null;
    const problem = (
      <Problem
        message={
          isMissingCode(error)
            ? say('This part could not be loaded. Check your connection, then load the page again.', 'এই অংশটি আনা যায়নি। সংযোগ দেখে পাতাটি আবার খুলুন।')
            : say('This part stopped working. The rest of HydroLens still works.', 'এই অংশটি কাজ করা বন্ধ করেছে। হাইড্রোলেন্সের বাকি অংশ চলছে।')
        }
        retryLabel={isMissingCode(error) ? say('Load the page again', 'পাতাটি আবার খুলুন') : undefined}
        onRetry={this.retry}
      />
    );
    if (!onClose) return <div className="grid h-full place-items-center p-8">{problem}</div>;
    return (
      <div className="glass fixed inset-x-3 bottom-[calc(var(--dock)+8px)] z-[80] mx-auto flex max-w-lg items-start justify-between gap-3 rounded-2xl !bg-[rgba(8,24,27,0.96)] p-4 shadow-dock print:hidden">
        {problem}
        <button type="button" onClick={onClose} aria-label={say('Close', 'বন্ধ করুন')} className="btn-icon shrink-0">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    );
  }
}
