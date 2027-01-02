import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { say } from '../../i18n/localise';

/** A part of the page. If it breaks, the rest of the page stays and this part says what to do. */
class Guard extends Component<{ shown: ReactNode; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('A part of the page failed', error, info.componentStack);
  }
  render() {
    return this.state.broken ? this.props.shown : this.props.children;
  }
}

const reload = () => window.location.reload();
const BUTTON = 'mt-3 min-h-[44px] px-5 rounded-xl bg-brand-600 text-white text-sm font-semibold';

/** `floating` is for windows over the page; `quiet` parts just stay away when they break. */
export function Part({ children, loading, floating, quiet }: { children: ReactNode; loading?: ReactNode; floating?: boolean; quiet?: boolean }) {
  const broken = quiet ? null : (
    <div role="alert" className={`rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950 ${floating ? 'fixed inset-x-4 bottom-4 z-[2000] mx-auto max-w-md shadow-xl' : ''}`}>
      <p className="font-bold">{say('This part could not be shown.', 'এই অংশটি দেখানো যাচ্ছে না।')}</p>
      <p className="mt-1">{say('Check your connection and load the page again. The other parts still work.', 'সংযোগ দেখে পাতাটি আবার খুলুন। অন্য অংশগুলো কাজ করছে।')}</p>
      <button type="button" onClick={reload} className={BUTTON}>{say('Load again', 'আবার খুলুন')}</button>
    </div>
  );
  return (
    <Guard shown={broken}>
      <Suspense fallback={loading ?? (floating || quiet ? null : <div role="status">{say('Loading…', 'লোড হচ্ছে…')}</div>)}>{children}</Suspense>
    </Guard>
  );
}

/** Around the whole page, in both languages: the language setting may be what broke. */
export function WholePage({ children }: { children: ReactNode }) {
  return (
    <Guard shown={(
      <main role="alert" className="min-h-dvh grid place-items-center p-6 text-center">
        <div className="max-w-md">
          <p lang="bn" className="text-lg font-bold">পাতাটি দেখানো যাচ্ছে না</p>
          <p lang="bn" className="mt-1 text-sm">কিছু একটা ভুল হয়েছে। পাতাটি আবার খুলুন।</p>
          <p lang="en" className="mt-4 text-lg font-bold">This page could not be shown</p>
          <p lang="en" className="mt-1 text-sm">Something went wrong. Please load the page again.</p>
          <button type="button" onClick={reload} className={BUTTON}>আবার খুলুন · Load again</button>
          <p className="mt-4 text-sm"><a className="underline" href="/lite">হালকা সংস্করণ · Light version</a></p>
        </div>
      </main>
    )}>{children}</Guard>
  );
}
