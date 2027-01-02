import { lazy, useEffect, useState } from 'react';
import { Dock } from './components/shell/Dock';
import { Notices } from './components/shell/Notices';
import { Overlays } from './components/shell/Overlays';
import { StageHost } from './components/shell/StageHost';
import { TopBar } from './components/shell/TopBar';
import { say } from './i18n/localise';
import HeroStage from './stages/HeroStage';
import type { StageId } from './state/route.ts';
import { useWorkspace, WorkspaceProvider } from './state/Workspace';

const loadGlobe = () => import('./stages/GlobeStage');
const loadMap = () => import('./stages/MapStage');

const GlobeStage = lazy(loadGlobe);
const MapStage = lazy(loadMap);
const AreaStage = lazy(() => import('./stages/AreaStage'));
const CompareStage = lazy(() => import('./stages/CompareStage'));
const ReviewStage = lazy(() => import('./stages/ReviewStage'));
const HydrologyStage = lazy(() => import('./stages/HydrologyStage'));
const CommunityStage = lazy(() => import('./stages/CommunityStage'));
const OpsStage = lazy(() => import('./stages/OpsStage'));

/** Fetch the next screens while the visitor reads the first one, and build the map while they look at the globe. */
function useHeadStart(stage: StageId): boolean {
  const [mapNext, setMapNext] = useState(false);
  useEffect(() => {
    if (stage !== 'hero' && stage !== 'globe') return;
    const timer = window.setTimeout(() => {
      void loadGlobe();
      void loadMap();
      if (stage === 'globe') setMapNext(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [stage]);
  return mapNext;
}

function Screens() {
  const { stage } = useWorkspace();
  // the picture that index.html shows before the app arrives; the opening screen has faded in over its own by then
  useEffect(() => {
    const timer = window.setTimeout(() => document.getElementById('opening-still')?.remove(), 1200);
    return () => window.clearTimeout(timer);
  }, []);
  const mapNext = useHeadStart(stage);
  const names: Record<StageId, string> = {
    hero: say('Overview', 'সারসংক্ষেপ'),
    globe: say('Pilots', 'জায়গা'),
    map: say('Map', 'মানচিত্র'),
    area: say('Find my area', 'আমার এলাকা'),
    compare: say('Before and after', 'আগে ও পরে'),
    review: say('Satellite and AI review', 'স্যাটেলাইট ও এআই যাচাই'),
    hydrology: say('Water, land and rain', 'পানি, মাটি ও বৃষ্টি'),
    community: say('Field notebook', 'মাঠের খাতা'),
    ops: say('Official desk', 'কর্মকর্তার ডেস্ক'),
  };
  const name = names[stage];
  useEffect(() => {
    document.title = stage === 'hero' ? say('HydroLens — See the river change', 'হাইড্রোলেন্স — নদীর বদল দেখুন') : `${name} · HydroLens`;
  }, [stage, name]);

  return (
    <>
      {/* the address after # names the screen, so this link moves the focus itself */}
      <a
        href="#main"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {say('Skip to main content', 'মূল অংশে যান')}
      </a>
      <TopBar />
      <main id="main" tabIndex={-1} className="focus-visible:!outline-none">
        <p className="sr-only" aria-live="polite">
          {name}
        </p>
        <StageHost id="hero" now={stage} label={names.hero}>
          <HeroStage />
        </StageHost>
        <StageHost id="globe" now={stage} label={names.globe} className="bg-black">
          <GlobeStage />
        </StageHost>
        <StageHost id="map" now={stage} label={names.map} keep warm={mapNext}>
          <MapStage />
        </StageHost>
        <StageHost id="area" now={stage} label={names.area} scroll>
          <AreaStage />
        </StageHost>
        <StageHost id="compare" now={stage} label={names.compare} keep>
          <CompareStage />
        </StageHost>
        <StageHost id="review" now={stage} label={names.review} scroll>
          <ReviewStage />
        </StageHost>
        <StageHost id="hydrology" now={stage} label={names.hydrology} scroll>
          <HydrologyStage />
        </StageHost>
        <StageHost id="community" now={stage} label={names.community} scroll>
          <CommunityStage />
        </StageHost>
        <StageHost id="ops" now={stage} label={names.ops} scroll>
          <OpsStage />
        </StageHost>
      </main>
      <Dock />
      <Notices />
      <Overlays />
    </>
  );
}

export function App() {
  return (
    <WorkspaceProvider>
      <Screens />
    </WorkspaceProvider>
  );
}

export default App;
