import { useEffect, useMemo, useRef, useState } from 'react';
import { Layers } from 'lucide-react';
import { CornerNote } from '../components/shell/CornerNote';
import { PlacePills } from '../components/shell/PlacePills';
import { BangladeshMap, type BangladeshMapHandle } from '../components/map/BangladeshMap';
import type { FeatureAction, MapGround, MapInsets, MapPick, MapStatus } from '../components/map/mapTypes';
import { AreaPanel, AreaPeek } from '../components/map/workspace/AreaFile';
import { DrawingBar } from '../components/map/workspace/DrawingBar';
import { EvidenceCard } from '../components/map/workspace/EvidenceCard';
import { LayerChips } from '../components/map/workspace/LayerChips';
import { LayersPanel } from '../components/map/workspace/LayersPanel';
import { MapButtons } from '../components/map/workspace/MapButtons';
import { CountryNote, FirstVisitNote } from '../components/map/workspace/MapNotes';
import { PlaceSearch } from '../components/map/workspace/PlaceSearch';
import { ScanCard, ScanRunning } from '../components/map/workspace/ScanCard';
import { Timeline } from '../components/map/workspace/Timeline';
import { useHeight, usePlaceFile } from '../components/map/workspace/useRoom';
import { useLow, useMedia, usePhone } from '../hooks/useMedia';
import { say } from '../i18n/localise';
import { useWorkspace } from '../state/Workspace';
import { useUser } from '../utils/session';

/** Header and dock in pixels, as --bar and --dock in index.css. */
const FRAME = { phone: { bar: 112, dock: 84 }, wide: { bar: 84, dock: 96 }, low: { bar: 62, dock: 70 } };
/** A side panel with its margins. */
const SIDE = 376;
const CLOSE_LOOK = 16.2;
const OF_CHECK = new Set<string>(['water-loss', 'new-water', 'detail', 'high-vv']);
/** On tablets the map's scale and credits lie just above the timeline, also while a card is open over it. */
const CREDITS_ABOVE_TIMELINE = '[&_.cw-map-hud]:!bottom-[calc(var(--dock)+62px)]';

/** The map screen: the map fills the window, everything else floats over it. */
export default function MapStage() {
  const work = useWorkspace();
  const { stage, lang, activeRegion, activeRegionId, selectedAnalysisId, mapViewMode, drawMode, scanTarget, scanLooking, scanError, scanRunning, guideSeen } = work;
  const low = useLow();
  const phone = usePhone() && !low; // sideways it gets the wide layout, in one row above and one below
  const roomy = useMedia('(min-width: 1280px)');
  const medium = useMedia('(min-width: 1181px)');
  const map = useRef<BangladeshMapHandle>(null);
  const [status, setStatus] = useState<MapStatus | null>(null);
  const [ground, setGround] = useState<MapGround>('satellite');
  const [picked, setPicked] = useState<MapPick | null>(null);
  const [names, setNames] = useState<'asking' | 'here' | 'failed'>('asking');
  const [layersOpen, setLayersOpen] = useState(false);
  const [weakPonds, setWeakPonds] = useState(false);
  const [fileOpen, setFileOpen] = usePlaceFile(roomy, useMedia('(min-width: 1600px)'));
  const [peekOpen, setPeekOpen] = useState(false);

  const country = mapViewMode === 'bangladesh';
  const drawing = drawMode !== 'none';
  const scanCard = Boolean(scanTarget || scanLooking || scanError);
  const [stack, stackHeight] = useHeight<HTMLDivElement>(phone && peekOpen);

  const userId = useUser()?.id;
  // what was pressed belongs to one place, one check, one language and one login
  useEffect(() => setPicked(null), [activeRegionId, selectedAnalysisId, mapViewMode, drawMode, lang, userId]);
  // a shape whose layer is switched off is no longer there to read about
  const { visibleLayers } = work;
  useEffect(() => setPicked((now) => (now && (visibleLayers as Partial<Record<string, boolean>>)[now.layer] === false ? null : now)), [visibleLayers]);
  useEffect(() => setPicked((now) => (now?.layer === 'pond-loss' && !weakPonds ? null : now)), [weakPonds]);
  useEffect(() => setPeekOpen(false), [mapViewMode, drawing, phone]);
  useEffect(() => setWeakPonds(false), [activeRegionId]);
  useEffect(() => {
    if (drawing) setLayersOpen(false);
  }, [drawing]);

  const openFile = (open: boolean) => {
    if (open && !roomy) {
      // one panel at a time where the map would be squeezed
      setLayersOpen(false);
      setPicked(null);
    }
    setFileOpen(open);
  };
  const openLayers = (open: boolean) => {
    if (open && !roomy && fileOpen) setFileOpen(false);
    setLayersOpen(open);
  };
  const { mapTarget, analysisGeoJson } = work;
  const pick = (next: MapPick | null) => {
    // still the areas of the check before: their dates and numbers would be told wrong
    if (next && OF_CHECK.has(next.layer) && !analysisGeoJson) return;
    if (next) setPeekOpen(false);
    if (next && !roomy && fileOpen) setFileOpen(false);
    setPicked(next);
  };
  // a spot chosen from a list opens its facts as soon as the map has the shapes of the check
  const opened = useRef<typeof mapTarget>(null);
  useEffect(() => {
    if (!analysisGeoJson || mapTarget?.spot === undefined || opened.current === mapTarget) return;
    const spot = map.current?.pickOf(mapTarget.spot);
    if (!spot) return;
    opened.current = mapTarget;
    pick(spot);
  }, [mapTarget, analysisGeoJson, status?.ready]);
  const act = (action: FeatureAction) => {
    if (!picked) return;
    const [lng, lat] = picked.at;
    if (action.do === 'compare') work.goTo('compare');
    else if (action.do === 'history') work.plotSpotHistory(action.analysisId, action.index);
    else if (action.do === 'zoom') map.current?.flyTo(lat, lng, CLOSE_LOOK);
    else if (action.do === 'open-place') work.selectPlace(action.regionId);
    else {
      work.setReportPoint([lng, lat]);
      work.openDialog('report');
    }
  };

  // without the list of places there is nothing to say about one; the app's own notice tells why
  const nowhere = !activeRegion && work.placesState !== 'loading' && work.placesState !== 'idle';
  const file = !country && !nowhere && fileOpen && !drawing;
  const frame = low ? FRAME.low : phone ? FRAME.phone : FRAME.wide;
  const insets = useMemo<MapInsets>(() => {
    const bottom = frame.dock + stackHeight;
    if (phone) return { top: frame.bar + (drawing ? 0 : 96), right: 0, bottom, left: 0 };
    if (drawing) return { top: frame.bar, right: 0, bottom: frame.dock + (medium ? 74 : 92), left: scanCard ? SIDE : 0 };
    return { top: frame.bar + 34, right: layersOpen ? SIDE : file ? 240 : 0, bottom, left: file ? SIDE : 0 };
  }, [frame, phone, medium, drawing, scanCard, layersOpen, file, stackHeight]);

  const placeName = country || !activeRegion ? say('all of Bangladesh', 'পুরো বাংলাদেশ') : activeRegion.label;
  const firstVisit = !guideSeen && !country && !drawing && Boolean(selectedAnalysisId) && !picked && !layersOpen;
  const layers = { ground, onGround: setGround, status, weakPonds, onWeakPonds: setWeakPonds };
  const slab = 'glass rounded-[16px]';

  const search = !drawing && (
    <div className={phone ? 'absolute inset-x-3 top-[var(--bar)] z-30' : 'relative z-30 shrink-0'}>
      <PlaceSearch map={map} names={names} />
    </div>
  );
  const pills = !drawing && (
    <div
      className={`absolute z-20 [mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-14px),transparent)] ${
        phone ? 'inset-x-0 top-[calc(var(--bar)+52px)]' : 'left-[368px] right-2 top-[calc(var(--bar)-7px)] min-[1240px]:right-[368px]'
      }`}
    >
      <PlacePills withCountry className="mx-auto w-fit max-w-full px-3.5 py-0.5" />
    </div>
  );
  const theMap = (
    <div role="region" aria-label={say(`Map: ${placeName}. Use the zoom buttons, the places or the search to move around.`, `মানচিত্র: ${placeName}। সরাতে জুম বোতাম, জায়গার তালিকা বা খোঁজার ঘর ব্যবহার করুন।`)} className={`absolute inset-0 ${phone || medium || drawing ? '' : CREDITS_ABOVE_TIMELINE}`}>
      <BangladeshMap ref={map} active={stage === 'map'} ground={ground} insets={insets} picked={picked} weakPonds={weakPonds} onPick={pick} onStatus={setStatus} onNames={setNames} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[5] bg-[radial-gradient(120%_95%_at_50%_45%,transparent_52%,rgba(4,16,15,0.55)_100%),linear-gradient(180deg,rgba(4,16,15,0.62)_0%,transparent_20%,transparent_76%,rgba(4,16,15,0.6)_100%)]"
      />
      {status?.engine === 'none' && (
        <p role="alert" className="absolute inset-0 grid place-items-center px-8 text-center text-sm text-mist">
          {say('The map could not be loaded. Reload the page to try again.', 'মানচিত্র আনা যায়নি। পাতাটি আবার লোড করে দেখুন।')}
        </p>
      )}
    </div>
  );
  const evidence = picked && !drawing && <EvidenceCard pick={picked} onAction={act} onClose={() => setPicked(null)} />;

  if (phone)
    return (
      <div className="absolute inset-0 overflow-hidden">
        {search}
        {pills}
        <div className={`absolute right-3 z-10 flex flex-col gap-2 ${drawing ? 'top-[calc(var(--bar)+4px)]' : 'top-[calc(var(--bar)+104px)]'}`}>
          {!drawing && (
            <button type="button" aria-haspopup="dialog" onClick={() => openLayers(true)} aria-label={say('Layers and legend', 'স্তর ও চিহ্নের মানে')} className="glass grid h-11 w-11 place-items-center rounded-[14px] text-foam">
              <Layers className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          )}
          {!picked && !scanCard && !firstVisit && <MapButtons map={map} phone />}
        </div>
        {theMap}
        <div ref={stack} className="absolute inset-x-3 bottom-[var(--dock)] z-20 flex max-h-[calc(100dvh-var(--dock)-var(--bar)-104px)] flex-col justify-end gap-2">
          {drawing || scanCard ? (
            scanCard && <ScanCard />
          ) : evidence ? (
            evidence
          ) : (
            <>
              {scanRunning && <ScanRunning />}
              {firstVisit && !peekOpen && <FirstVisitNote />}
              {country ? (
                <div className={slab}>
                  <CountryNote />
                </div>
              ) : nowhere ? null : (
                <AreaPeek open={peekOpen} onOpen={setPeekOpen}>
                  <Timeline />
                </AreaPeek>
              )}
            </>
          )}
        </div>
        {drawing && !scanCard && <DrawingBar map={map} shift={0} />}
        {layersOpen && <LayersPanel phone onClose={() => openLayers(false)} {...layers} />}
      </div>
    );

  return (
    <div className="absolute inset-0 overflow-hidden">
      <div
        className={`pointer-events-none absolute left-5 top-[calc(var(--bar)-8px)] z-30 flex w-[340px] flex-col items-start gap-2.5 [&>*]:pointer-events-auto ${
          medium ? 'bottom-[112px]' : low ? 'bottom-[calc(var(--dock)+4px)]' : 'bottom-[calc(var(--dock)+112px)]'
        }`}
      >
        <div className="w-full shrink-0">{search}</div>
        {scanCard ? (
          <div className="min-h-0 w-full">
            <ScanCard />
          </div>
        ) : (
          !drawing && scanRunning && (
            <div className="w-full shrink-0">
              <ScanRunning />
            </div>
          )
        )}
      </div>
      {pills}
      <div
        className={`pointer-events-none absolute right-5 z-20 flex flex-col items-end gap-2.5 [&>*]:pointer-events-auto ${drawing ? 'top-[calc(var(--bar)+4px)]' : 'top-[calc(var(--bar)+46px)]'} ${
          medium ? 'bottom-[104px]' : 'bottom-[calc(var(--dock)+112px)]'
        }`}
      >
        {low && !drawing && (
          <button type="button" onClick={() => openLayers(true)} aria-expanded={layersOpen} aria-label={say('Layers and legend', 'স্তর ও চিহ্নের মানে')} title={say('Layers and legend', 'স্তর ও চিহ্নের মানে')} className="glass grid h-11 w-11 place-items-center rounded-[14px] text-foam">
            <Layers className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}
        {low && layersOpen && <LayersPanel phone onClose={() => openLayers(false)} {...layers} />}
        {!drawing &&
          !low &&
          (layersOpen ? (
            <div className="flex min-h-0 w-[340px] flex-col">
              <LayersPanel phone={false} onClose={() => openLayers(false)} {...layers} />
            </div>
          ) : (
            <LayerChips riverSeen={Boolean(status?.riverSeen)} allOpen={false} onAll={() => openLayers(true)} />
          ))}
        <div className="w-[208px] shrink-0">
          <MapButtons map={map} phone={false} />
        </div>
        {firstVisit && fileOpen && (
          <div className={roomy ? 'absolute right-[220px] top-0 w-[272px]' : 'w-[272px]'}>
            <FirstVisitNote />
          </div>
        )}
      </div>
      {theMap}
      <div
        ref={stack}
        className="pointer-events-none absolute z-20 mx-auto flex max-h-[calc(100dvh-var(--dock)-var(--bar)-52px)] max-w-[760px] [@media(min-height:660px)]:max-h-[calc(100dvh-var(--dock)-var(--bar)-132px)] flex-col items-center justify-end gap-2.5 [&>*]:pointer-events-auto"
        style={{
          bottom: 'calc(var(--dock) - 8px)',
          left: medium && file ? SIDE : roomy && layersOpen ? SIDE : 20,
          right: roomy && (file || layersOpen) ? SIDE : medium && layersOpen ? SIDE : 20,
        }}
      >
        {evidence && <div className="flex min-h-0 w-[min(410px,100%)] flex-col">{evidence}</div>}
        {!drawing && !(low && (evidence || file)) && (country || !nowhere) && <div className={`${slab} ${country ? 'max-w-[600px]' : 'w-full'}`}>{country ? <CountryNote /> : <Timeline />}</div>}
      </div>
      {/* beside the card of a spot where there is room, below it on tablets; on a sideways phone the card is enough */}
      {drawing && !(low && scanCard) && <DrawingBar map={map} shift={medium ? insets.left / 2 : 0} />}
      {!drawing && !country && !scanCard && !nowhere && (
        <div
          className={`pointer-events-none absolute left-5 top-[calc(var(--bar)+46px)] z-20 flex w-[340px] flex-col items-start [&>*]:pointer-events-auto ${medium ? 'bottom-[112px]' : low ? (fileOpen ? 'bottom-[var(--dock)]' : 'bottom-[calc(var(--dock)+60px)]') : 'bottom-[calc(var(--dock)+112px)]'} ${
            scanRunning ? 'mt-[92px]' : ''
          }`}
        >
          <AreaPanel open={fileOpen} onOpen={openFile} />
          {firstVisit && !fileOpen && (
            <div className="mt-2.5 w-[300px]">
              <FirstVisitNote />
            </div>
          )}
        </div>
      )}
      <CornerNote side="right">
        {say('Signs to check, not proof', 'যাচাইয়ের চিহ্ন, প্রমাণ নয়')}
      </CornerNote>
    </div>
  );
}
