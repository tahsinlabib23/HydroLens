import { say } from '../../i18n/localise';
import type { StageId } from '../../state/route.ts';
import { useWorkspace } from '../../state/Workspace';
import { HydroLensLogo } from '../layout/HydroLensLogo';

/** On these screens the place list offers the places of both modules, so phones get the room of the switch. */
const PAGES: ReadonlySet<StageId> = new Set(['area', 'review', 'hydrology', 'community', 'ops']);

/** Name and home link, the two modules, language, and the reports of the open place. */
export function TopBar() {
  const { activeModule, selectModule, toggleLang, lang, goTo, openDialog, stage, textSize } = useWorkspace();
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50 print:hidden">
      <button
        type="button"
        onClick={() => goTo('hero')}
        aria-label={say('HydroLens. Go to the opening screen', 'হাইড্রোলেন্স। শুরুর পাতায় যান')}
        aria-current={stage === 'hero' ? 'page' : undefined}
        className="pointer-events-auto absolute left-4 top-[calc(8px+var(--safe-top))] flex min-h-[44px] items-center gap-2.5 rounded-lg text-left min-[721px]:left-6 min-[721px]:top-[13px] [@media(max-height:500px)_and_(min-width:600px)]:!top-1.5"
      >
        <HydroLensLogo className="h-[30px] w-[30px] shrink-0" />
        {/* with larger letters a narrow phone has no room for the word beside the buttons: the mark stays */}
        <span className={`text-base font-extrabold leading-tight tracking-[-0.01em] text-foam [text-shadow:0_1px_14px_rgba(0,0,0,0.55)] min-[721px]:text-lg ${textSize > 100 ? 'max-[460px]:hidden' : ''}`}>
          HydroLens
        </span>
      </button>

      <nav
        aria-label={say('What to watch', 'কী দেখবেন')}
        className={`glass pill-row pointer-events-auto absolute left-1/2 top-[calc(60px+var(--safe-top))] -translate-x-1/2 min-[721px]:top-5 [@media(max-height:500px)_and_(min-width:600px)]:!top-2 ${
          PAGES.has(stage) ? 'max-[720px]:!hidden' : ''
        }`}
      >
        {(['charlife', 'canalwatch'] as const).map((module) => (
          <button
            key={module}
            type="button"
            aria-pressed={activeModule === module}
            onClick={() => selectModule(module)}
            title={module === 'charlife' ? say('Riverbanks and chars', 'নদীতীর ও চর') : say('Canals, ponds and wetlands', 'খাল, পুকুর ও জলাভূমি')}
            className="pill-choice relative before:absolute before:inset-x-0 before:-inset-y-2 max-[720px]:!px-[15px] max-[720px]:!text-[13px]"
          >
            {module === 'charlife' ? say('CharLife', 'চরলাইফ') : say('CanalWatch', 'ক্যানালওয়াচ')}
          </button>
        ))}
      </nav>

      <div className="pointer-events-auto absolute right-4 top-[calc(10px+var(--safe-top))] flex gap-2 min-[721px]:right-6 min-[721px]:top-5 [@media(max-height:500px)_and_(min-width:600px)]:!top-2.5">
        <button
          type="button"
          onClick={toggleLang}
          lang={lang === 'en' ? 'bn' : 'en'}
          aria-label={lang === 'en' ? 'বাংলায় দেখুন' : 'Show in English'}
          className="glass min-h-[40px] rounded-full px-3.5 text-[12.5px] font-bold text-foam transition duration-300 ease-river hover:-translate-y-px min-[721px]:px-[18px] min-[721px]:text-[13.5px]"
        >
          {lang === 'en' ? 'বাংলা' : 'English'}
        </button>
        <button
          type="button"
          onClick={() => openDialog('evidence')}
          aria-haspopup="dialog"
          title={say('Download reports, map files and evidence', 'রিপোর্ট, মানচিত্র ফাইল ও প্রমাণ ডাউনলোড')}
          className="min-h-[40px] rounded-full bg-accent px-3.5 text-[12.5px] font-bold text-accent-ink transition duration-300 ease-river hover:-translate-y-px hover:bg-accent-strong min-[721px]:px-[18px] min-[721px]:text-[13.5px]"
        >
          {say('Reports', 'রিপোর্টসমূহ')}
        </button>
      </div>
    </header>
  );
}
