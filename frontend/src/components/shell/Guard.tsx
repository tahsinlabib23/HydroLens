import { Component, type ErrorInfo, type ReactNode } from 'react';
import { say } from '../../i18n/localise';
import { Problem } from '../ui/Notes';

/** One broken part must not take the whole page with it. */
export class Guard extends Component<{ children: ReactNode; name: string }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.name}]`, error, info.componentStack);
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="grid h-full place-items-center p-8">
        <Problem
          message={say('This part stopped working. The rest of HydroLens still works.', 'এই অংশটি কাজ করা বন্ধ করেছে। হাইড্রোলেন্সের বাকি অংশ চলছে।')}
          onRetry={() => this.setState({ broken: false })}
        />
      </div>
    );
  }
}
