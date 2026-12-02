import {
  FileText,
  LayoutDashboard,
  Satellite,
  ShieldCheck,
  Users,
  Waves,
} from 'lucide-react';
import type { ModuleId, NavTab } from '../../types/canalwatch';
import { UI_TEXT, type UiLang } from '../../utils/i18n';

interface SidebarProps {
  activeTab: NavTab;
  activeModule: ModuleId;
  apiOnline: boolean;
  lang: UiLang;
  onSelectTab: (tab: NavTab) => void;
  onSelectModule: (mod: ModuleId) => void;
  onOpenReports: () => void;
}

export function Sidebar({
  activeTab,
  activeModule,
  apiOnline,
  lang,
  onSelectTab,
  onSelectModule,
  onOpenReports,
}: SidebarProps) {
  const t = UI_TEXT[lang];
  const NAV_ITEMS: Array<{ id: NavTab; label: string; hint: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: t.navOverview, hint: '1:1 rivers, hotspots & impact', icon: LayoutDashboard },
    { id: 'review', label: t.navReview, hint: 'Before/after swipe & AI models', icon: Satellite },
    { id: 'hydrology', label: t.navHydrology, hint: 'CHIRPS rain & erosion forecast', icon: Waves },
    { id: 'community', label: t.navCommunity, hint: 'Field photos & GPS pins', icon: Users },
    { id: 'ops', label: t.navOps, hint: 'Assign & track enforcement', icon: ShieldCheck },
  ];

  return (
    <aside className="w-full lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-emerald-950/10 flex flex-col justify-between print:hidden">
      <div className="p-4 space-y-6">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-brand-600 text-white grid place-items-center shadow-sm">
            <Waves className="w-5 h-5" />
          </div>
          <div>
            <div className="text-base font-extrabold tracking-tight text-slate-900">
              Hydro<span className="text-brand-600">Lens</span>
            </div>
            <div className="text-[11px] font-medium text-slate-500">{t.brandSub}</div>
          </div>
        </div>

        {/* Workspace Navigation */}
        <div>
          <div className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {t.workspace}
          </div>
          <nav className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-1 gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.hint}
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition text-left ${
                    active
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.label}</span>
                    <span
                      className={`hidden lg:block text-[10px] font-normal truncate ${
                        active ? 'text-emerald-100/90' : 'text-slate-400'
                      }`}
                    >
                      {item.hint}
                    </span>
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenReports}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.navReports}</span>
            </button>
          </nav>
        </div>

        {/* Monitoring Modules */}
        <div className="hidden lg:block">
          <div className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {t.modules}
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => onSelectModule('charlife')}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition ${
                activeModule === 'charlife'
                  ? 'border-char-500/40 bg-orange-50/70 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-char-500 shrink-0" />
              <div>
                <div className="text-xs font-bold leading-tight">CharLife</div>
                <div className="text-[11px] text-slate-500">{t.charlifeDesc}</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectModule('canalwatch')}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition ${
                activeModule === 'canalwatch'
                  ? 'border-canal-500/40 bg-cyan-50/70 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-canal-500 shrink-0" />
              <div>
                <div className="text-xs font-bold leading-tight">CanalWatch</div>
                <div className="text-[11px] text-slate-500">{t.canalwatchDesc}</div>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Footer status */}
      <div className="hidden lg:block p-4 border-t border-emerald-950/10 space-y-2.5">
        <div
          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold ${
            apiOnline ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${apiOnline ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`} />
          {apiOnline ? t.apiLive : t.apiConnecting}
        </div>
        <a
          href="/legacy"
          className="block text-center text-[11px] text-slate-400 hover:text-slate-600 underline"
        >
          {t.classicUi}
        </a>
      </div>
    </aside>
  );
}
