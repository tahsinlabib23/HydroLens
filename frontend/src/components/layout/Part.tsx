import { Component, type ErrorInfo, type ReactNode } from 'react';

/** Around the whole app, in both languages: the language setting may be what broke. Single screens have shell/Guard. */
export class WholePage extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('The page failed', error, info.componentStack);
  }
  componentDidUpdate() {
    if (this.state.broken) document.getElementById('opening-still')?.remove();
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main role="alert" className="relative z-10 grid min-h-dvh place-items-center bg-abyss p-6 text-center">
        <div className="max-w-md">
          <p lang="bn" className="text-xl font-extrabold text-foam">
            পাতাটি দেখানো যাচ্ছে না
          </p>
          <p lang="bn" className="mt-1.5 text-sm text-mist">
            কিছু একটা ভুল হয়েছে। পাতাটি আবার খুলুন।
          </p>
          <p lang="en" className="mt-6 text-xl font-extrabold text-foam">
            This page could not be shown
          </p>
          <p lang="en" className="mt-1.5 text-sm text-mist">
            Something went wrong. Please load the page again.
          </p>
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary mt-6">
            <span lang="bn">আবার খুলুন</span> · Load again
          </button>
          <p className="mt-5 text-sm">
            <a className="btn-text" href="/lite">
              <span lang="bn">হালকা সংস্করণ</span> · Light version
            </a>
          </p>
        </div>
      </main>
    );
  }
}
