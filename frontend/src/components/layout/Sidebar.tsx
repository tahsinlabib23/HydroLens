import {
  FileText,
  LayoutDashboard,
  MapPinned,
  Satellite,
  ShieldCheck,
  Users,
  Waves,
} from 'lucide-react';
import type { ModuleId, NavTab } from '../../types/canalwatch';
import { UI_TEXT, type UiLang } from '../../utils/i18n';
import { HydroLensLogo } from './HydroLensLogo';

interface SidebarProps {
  activeTab: NavTab;
  activeModule: ModuleId;
  apiOnline: boolean;
  lang: UiLang;
  onSelectTab: (tab: NavTab) => void;
  onSelectModule: (mod: ModuleId) => void;
  onOpenReports: () => void;
  simple: boolean;
}

// a picture above a word on phones, beside it on larger screens
const NAV_BUTTON = 'w-full min-h-[52px] sm:min-h-[44px] flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-0.5 sm:gap-3 px-1 sm:px-3 py-1 sm:py-2 '
  + 'rounded-xl text-sm font-semibold transition-colors text-center sm:text-left';

export function Sidebar({
  activeTab,
  activeModule,
  apiOnline,
  lang,
  onSelectTab,
  onSelectModule,
  onOpenReports,
  simple,
}: SidebarProps) {
  const t = UI_TEXT[lang];
  const tt = (en: string, bn: string) => (lang === 'bn' ? bn : en);
  // `short` is for the small buttons on phones
  const NAV_ITEMS: Array<{ id: NavTab; label: string; short: string; hint: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: t.navOverview, short: t.navOverview, hint: t.navOverviewHint, icon: LayoutDashboard },
    { id: 'area', label: t.navArea, short: tt('My area', 'আমার এলাকা'), hint: t.navAreaHint, icon: MapPinned },
    { id: 'review', label: t.navReview, short: tt('Before/after', 'আগে-পরে'), hint: t.navReviewHint, icon: Satellite },
    { id: 'hydrology', label: t.navHydrology, short: tt('Banks, rain', 'পাড় ও বৃষ্টি'), hint: t.navHydrologyHint, icon: Waves },
    { id: 'community', label: t.navCommunity, short: tt('Reports', 'রিপোর্ট'), hint: t.navCommunityHint, icon: Users },
    { id: 'ops', label: t.navOps, short: tt('Officials', 'কর্মকর্তা'), hint: t.navOpsHint, icon: ShieldCheck },
  ];
  const MODULES: Array<{ id: ModuleId; name: string; desc: string; dot: string; on: string }> = [
    { id: 'charlife', name: t.charlifeName, desc: t.charlifeDesc, dot: 'bg-char-500', on: 'border-char-500 bg-orange-50 ring-1 ring-char-500/30' },
    { id: 'canalwatch', name: t.canalwatchName, desc: t.canalwatchDesc, dot: 'bg-canal-500', on: 'border-canal-500 bg-cyan-50 ring-1 ring-canal-500/30' },
  ];

  return (
    <aside
      lang={lang}
      className="w-full lg:w-72 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-surface-line flex flex-col justify-between print:hidden lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto"
    >
      <div className="p-2 sm:p-4 space-y-2 sm:space-y-5">
        <div className="flex items-center gap-2 sm:block sm:space-y-5">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <HydroLensLogo className="w-10 h-10 shrink-0" />
          <div className="sr-only sm:not-sr-only min-w-0">
            <div className="text-lg font-extrabold tracking-tight text-ink leading-tight">
              Hydro<span className="text-brand-600">Lens</span>
            </div>
            <div className="hidden sm:block text-xs text-ink-muted">{t.brandSub}</div>
          </div>
        </div>

        {/* What to watch: shown on every screen size */}
        <section aria-labelledby="watch-heading" className="flex-1 min-w-0">
          <h2 id="watch-heading" className="sr-only sm:not-sr-only px-1 mb-2 text-xs font-semibold text-ink-muted block">
            {t.modules}
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5 sm:gap-2" role="group" aria-labelledby="watch-heading">
            {MODULES.map((m) => {
              const on = activeModule === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelectModule(m.id)}
                  className={`w-full min-h-[44px] sm:min-h-[48px] flex items-center sm:items-start gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-1 sm:py-2.5 rounded-xl border text-left transition-colors ${
                    on ? `${m.on} text-ink` : 'border-surface-line bg-white text-ink-soft hover:bg-surface-sunk'
                  }`}
                >
                  <span className={`sm:mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${m.dot}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold leading-tight">{m.name}</span>
                    <span className="hidden sm:block text-xs text-ink-muted mt-0.5">{m.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        </div>

        {!apiOnline && (
          <p role="status" className="lg:hidden flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold bg-amber-50 text-amber-900 border border-amber-200">
            <span className="w-2 h-2 rounded-full bg-amber-600 shrink-0" aria-hidden="true" />
            {tt('No connection to the site. You can still write a report.', 'সাইটের সঙ্গে সংযোগ নেই। রিপোর্ট লেখা যাবে।')}
          </p>
        )}

        {/* Main sections */}
        <nav aria-label={t.workspace}>
          <h2 className="sr-only sm:not-sr-only px-1 mb-2 text-xs font-semibold text-ink-muted block">{t.workspace}</h2>
          <ul className="grid grid-cols-4 sm:grid-cols-3 lg:grid-cols-1 gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onSelectTab(item.id)}
                    className={`${NAV_BUTTON} ${
                      active ? 'bg-brand-600 text-white shadow-sm' : 'text-ink-soft hover:bg-surface-sunk hover:text-ink'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span className="sm:hidden leading-tight">{item.short}</span>
                    <span className="hidden sm:block min-w-0 flex-1">
                      <span className="block leading-tight">{item.label}</span>
                      <span className={`hidden lg:block text-xs font-normal mt-0.5 ${active ? 'text-emerald-50' : 'text-ink-muted'}`}>
                        {item.hint}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={onOpenReports}
                className={`${NAV_BUTTON} text-ink-soft hover:bg-surface-sunk hover:text-ink`}
              >
                <FileText className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden leading-tight">{tt('Downloads', 'ডাউনলোড')}</span>
                <span className="hidden sm:block min-w-0 flex-1">
                  <span className="block leading-tight">{t.navReports}</span>
                  <span className="hidden lg:block text-xs font-normal mt-0.5 text-ink-muted">{t.navReportsHint}</span>
                </span>
              </button>
            </li>
          </ul>
        </nav>
      </div>

      {/* Footer status */}
      <div className="hidden lg:block p-4 border-t border-surface-line space-y-2">
        <div
          role="status"
          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold ${
            apiOnline ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${apiOnline ? 'bg-emerald-600' : 'bg-amber-600 animate-pulse'}`} aria-hidden="true" />
          {apiOnline ? t.apiLive : t.apiConnecting}
        </div>
        {!simple && (
          <a href="/legacy" className="block text-center text-xs text-ink-muted hover:text-ink underline py-1">
            {t.classicUi}
          </a>
        )}
      </div>
    </aside>
  );
}
