import { ArrowRight } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import '../components/hero/hero.css';
import { RiverView } from '../components/hero/RiverView';
import { SEPTEMBER } from '../components/hero/scene/season.ts';
import { SeasonBar } from '../components/hero/SeasonBar';
import { CornerNote } from '../components/shell/CornerNote';
import { say } from '../i18n/localise';
import { useWorkspace } from '../state/Workspace';

/** The opening screen: a river through the year, what HydroLens does, and the way to the map. */
export default function HeroStage() {
  const { stage, activeModule, dialog, goTo } = useWorkspace();
  const [month, setMonth] = useState(SEPTEMBER);
  const [playing, setPlaying] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const active = stage === 'hero' && dialog === null;
  const onReady = useCallback((ready: boolean) => setSceneReady(ready), []);

  return (
    <div className="absolute inset-0 overflow-hidden bg-abyss">
      <RiverView month={month} active={active} horizonAt={button} ready={sceneReady} onReady={onReady} />
      <div className="absolute inset-0 flex flex-col items-center justify-center px-6 pb-[110px] text-center min-[721px]:pb-[300px] [@media(max-height:500px)]:pb-[112px] [@media(max-height:500px)]:pt-[68px]">
        <h1 className="rise text-[clamp(38px,min(6.6vw,15vh),96px)] font-extrabold leading-[1.02] tracking-[-0.025em] [text-shadow:0_2px_40px_rgba(0,0,0,0.45)] max-[720px]:text-[clamp(38px,11.4vw,56px)] [@media(max-height:500px)]:text-[36px] [:lang(bn)_&]:leading-[1.3]">
          {say('See the river change.', 'নদীর বদল দেখুন।')}
        </h1>
        <p className="rise rise-2 mt-5 [@media(max-height:500px)]:mt-2 max-w-[600px] text-balance text-[clamp(16px,1.4vw,20px)] font-medium leading-normal text-[#e6efed] [text-shadow:0_1px_14px_rgba(0,0,0,0.75)]">
          {activeModule === 'canalwatch'
            ? say(
                'HydroLens uses satellite images to find canals, ponds and wetlands that are filling up or shrinking. Its marks show where people should check. They are not proof.',
                'কোন খাল, পুকুর বা জলাভূমি ভরাট হচ্ছে বা ছোট হয়ে যাচ্ছে, হাইড্রোলেন্স তা স্যাটেলাইট ছবি দেখে খোঁজে। চিহ্নিত জায়গা মানে সেখানে গিয়ে যাচাই করা দরকার, সেটি প্রমাণ নয়।',
              )
            : say(
                'HydroLens uses satellite images to find eroding riverbanks and shifting chars. Its marks show where people should check. They are not proof.',
                'কোথায় নদীর পাড় ভাঙছে আর চর সরে যাচ্ছে, হাইড্রোলেন্স তা স্যাটেলাইট ছবি দেখে খোঁজে। চিহ্নিত জায়গা মানে সেখানে গিয়ে যাচাই করা দরকার, সেটি প্রমাণ নয়।',
              )}
        </p>
        <button
          ref={button}
          type="button"
          onClick={() => goTo('map')}
          className="rise rise-3 mt-[34px] inline-flex flex-none [@media(max-height:500px)]:mt-3"
        >
          <span className="group inline-flex items-center gap-3.5 rounded-full bg-accent py-2.5 pl-[26px] pr-2.5 text-base font-bold text-accent-ink shadow-cta transition-[transform,background-color] duration-[450ms] ease-river hover:-translate-y-0.5 hover:bg-accent-strong active:scale-[0.98]">
            {say('See the map', 'মানচিত্র দেখুন')}
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[rgba(3,33,29,0.16)] transition-transform duration-[450ms] ease-river group-hover:translate-x-0.5">
              <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
            </span>
          </span>
        </button>
      </div>
      {sceneReady && (
        <SeasonBar month={month} onMonth={setMonth} playing={playing && active} onPlaying={setPlaying} />
      )}
      <CornerNote side="left">{sceneReady ? say('River scene: illustration', 'নদীর দৃশ্যটি আঁকা') : say('River picture: illustration', 'নদীর ছবিটি শুধু বোঝানোর জন্য')}</CornerNote>
      <CornerNote side="right">{say('Satellite marks are signs to check, not proof', 'স্যাটেলাইটের চিহ্ন যাচাইয়ের জন্য, প্রমাণ নয়')}</CornerNote>
    </div>
  );
}
