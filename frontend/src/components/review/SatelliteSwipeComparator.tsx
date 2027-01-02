import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Minus, Plus, ScanSearch } from 'lucide-react';
import { useLow, useMedia, usePhone } from '../../hooks/useMedia';
import { say } from '../../i18n/localise';
import { useWorkspace } from '../../state/Workspace';
import type { AnalysisSummary, RegionItem } from '../../types/canalwatch';
import { DateTags } from '../compare/DateTags';
import { Divider } from '../compare/Divider';
import { openingShare } from '../compare/dividerPlace.ts';
import { KindChoice, PictureKey, type ChangeSteps } from '../compare/PicturePanel';
import type { Bounds } from '../compare/projection.ts';
import { SharpNote } from '../compare/SharpNote';
import { usePictures } from '../compare/usePictures';
import { radarFilled } from '../compare/words';
import type { Covered } from '../compare/PictureMap';
import { spotOf, usePictureMap } from '../compare/usePictureMap';
import { cardFor, hoverText } from '../map/featureCards';
import type { Thing } from '../map/engine/sheets.ts';
import type { FeatureAction, MapPick } from '../map/mapTypes';
import { EvidenceCard } from '../map/workspace/EvidenceCard';
import { useHeight } from '../map/workspace/useRoom';

interface SatelliteSwipeComparatorProps {
  /** the full record of the check; null shows only the place */
  analysis: AnalysisSummary | null;
  regionId?: string | null;
  /** 'full': fills a screen, with the controls floating over the river. 'page': a picture in the page, controls below. */
  layout?: 'full' | 'page';
  /** false while the screen is not on show: downloads stop */
  on?: boolean;
  /** 'full' only: stands at the foot of the screen (on phones above the choice of picture) */
  footer?: (keyOpen: boolean) => ReactNode;
  /** 'full' only: more inside the frame, such as the place list */
  children?: ReactNode;
}

const VIGNETTE =
  'pointer-events-none absolute inset-0 z-[5] bg-[radial-gradient(120%_95%_at_50%_45%,transparent_56%,rgba(4,16,15,0.5)_100%),linear-gradient(180deg,rgba(4,16,15,0.6)_0%,transparent_19%,transparent_78%,rgba(4,16,15,0.55)_100%)]';

/** Pixels under the date tags above and the card of a change below, on phones. */
const PHONE_CARD: Covered = { above: 218, below: 416, sides: 0 };
/** Where the picture is free of the date tags on tablets. */
const UNDER_TAGS = 170;

/** The box round the watched area, west south east north. */
function boundsOf(region: RegionItem | undefined): Bounds | null {
  if (!region) return null;
  const box: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const visit = (value: any): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value) && typeof value[0] === 'number') {
      box[0] = Math.min(box[0], value[0]);
      box[1] = Math.min(box[1], value[1]);
      box[2] = Math.max(box[2], value[0]);
      box[3] = Math.max(box[3], value[1]);
    } else for (const inner of Array.isArray(value) ? value : [value.features, value.geometry, value.geometries, value.coordinates]) visit(inner);
  };
  visit(region.geometry_json);
  if (Number.isFinite(box[0])) return box;
  const [lat, lng] = region.center;
  return [lng - 0.06, lat - 0.05, lng + 0.06, lat + 0.05];
}

/**
 * Two satellite dates of one place with a line to drag between them. Both sides are one map, so they always show the
 * same ground: the earlier date left of the line, the later one right of it.
 */
export function SatelliteSwipeComparator({ analysis, regionId, layout = 'page', on = true, footer, children }: SatelliteSwipeComparatorProps) {
  const work = useWorkspace();
  const { regions, lang, activeModule, analysisGeoJson, selectedAnalysisId } = work;
  const low = useLow();
  const phone = usePhone() && !low; // sideways it gets the wide layout, in one row above and one below
  const full = layout === 'full';
  const wide = useMedia('(min-width: 1400px)');
  const veryWide = useMedia('(min-width: 1560px)');
  /** on tablets the key would cover half of the earlier picture: it opens on demand, as on phones */
  const roomy = useMedia('(min-width: 1180px)');
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [foot, footHeight] = useHeight<HTMLDivElement>();

  const placeId = regionId || analysis?.region_id || '';
  const region = regions.find((r) => r.id === placeId);
  const place = useMemo(() => boundsOf(region), [region]);
  const pictures = usePictures({ check: analysis, regionId: placeId, place, on });
  const { sides } = pictures;
  const changes = analysis && analysis.id === selectedAnalysisId ? analysisGeoJson : null;

  const [share, setShare] = useState(50);
  const [marks, setMarks] = useState(true);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Thing | null>(null);
  const [under, setUnder] = useState<{ thing: Thing; x: number; y: number } | null>(null);
  useEffect(() => setPicked(null), [analysis?.id, placeId, on]);
  useEffect(() => setOpen(false), [placeId]);

  // where the panels stand, so that no area is written half behind one of them
  const [covered, setCovered] = useState('');
  useEffect(() => {
    const edge = frame.current?.getBoundingClientRect();
    if (!edge) return;
    const panels = [...frame.current!.querySelectorAll('[data-over-picture]')].map((el) => el.getBoundingClientRect());
    setCovered(panels.map((r) => [r.left - edge.left, r.top - edge.top, r.right - edge.left, r.bottom - edge.top].map(Math.round).join()).join(';'));
  });

  const key = `${placeId}:${analysis?.id ?? ''}`;
  const name = region?.label ?? '';
  const label = say(
    `Satellite pictures of ${name}. The arrow keys move the map, plus and minus change the zoom.`,
    `${name} এলাকার স্যাটেলাইট ছবি। তীরচিহ্নের বোতামে মানচিত্র সরে, যোগ ও বিয়োগে কাছে-দূরে হয়।`,
  );
  const { map, things, reset } = usePictureMap(box, {
    key,
    framed: full || Boolean(sides),
    place, pictures, changes, marks, share, label, lang,
    clearAbove: layout === 'page' ? 60 : low ? 84 : phone ? 214 : 122,
    clearBelow: layout === 'page' ? 0 : low ? 66 : phone ? 250 : 76,
    covered,
    picked: picked?.key ?? null,
    bare: !analysis,
    events: {
      onPick: (thing) => {
        setPicked(thing);
        if (thing) setOpen(false);
      },
      onUnder: (thing, x, y) => setUnder((now) => (thing ? { thing, x, y } : now && null)),
    },
  });

  // cloud or the edge of the satellite's path can leave one half without a picture: the line opens where both dates show enough
  const lineMovedFor = useRef('');
  const { line } = pictures;
  useEffect(() => {
    if (!pictures.pair || pictures.shown === 'photo' || !map.current || lineMovedFor.current.startsWith(key)) return;
    lineMovedFor.current = key;
    const made = map.current;
    made.whenStill(() => {
      if (map.current === made && lineMovedFor.current === key) setShare(openingShare(line === null ? null : made.shareOf(line)));
    });
  }, [key, line, pictures.pair]);
  const moveLine = (to: number) => {
    lineMovedFor.current = `${key} by hand`;
    setShare(to);
  };

  const contextOf = (thing: Thing) => ({ module: region?.module ?? activeModule, check: analysis, index: thing.index, collection: changes, simple: work.simple });
  const pick = useMemo<MapPick | null>(() => {
    const card = picked && cardFor(picked.layer, picked.properties, contextOf(picked));
    // "compare" leads to this very screen
    return card ? { key: picked!.key, layer: picked!.layer, at: spotOf(picked!), card: { ...card, actions: card.actions.filter((a) => a.do !== 'compare') } } : null;
  }, [picked, analysis, lang]);

  /** What the panels leave free for a change: above them on upright tablets, between them on tablets that lie. */
  const freePart = (): Covered => {
    if (!full || (roomy && !phone)) return { above: 0, below: 0, sides: 0 };
    if (phone) return PHONE_CARD;
    const height = frame.current!.clientHeight;
    const top = Math.min(height, ...[...frame.current!.querySelectorAll('[data-over-picture="foot"]')].map((el) => el.getBoundingClientRect().top));
    if (top - UNDER_TAGS >= 220) return { above: UNDER_TAGS, below: height - top, sides: 0 };
    return { above: UNDER_TAGS, below: footHeight + 80, sides: 2 * 360 };
  };
  /** The change comes to the middle, and so does the line: both dates of it are in view. */
  const showChange = (thing: Thing) => {
    map.current?.zoomToChange(thing, freePart());
    moveLine(50);
  };
  const act = (action: FeatureAction) => {
    if (!pick) return;
    if (action.do === 'zoom') showChange(picked!);
    else if (action.do === 'history') work.plotSpotHistory(action.analysisId, action.index);
    else if (action.do === 'report') {
      work.setReportPoint(pick.at);
      work.openDialog('report');
    }
  };
  const steps: ChangeSteps = {
    count: things.length,
    at: picked ? things.findIndex((t) => t.key === picked.key) : -1,
    go: (to) => {
      const thing = things[to];
      if (!thing) return;
      setPicked(thing);
      showChange(thing);
    },
  };

  if (layout === 'page' && !sides) return null;

  const early = Math.round(share);
  const spoken = say(`${early}% earlier picture, ${100 - early}% later picture`, `${early}% আগের ছবি, ${100 - early}% পরের ছবি`);
  const evidence = pick && <EvidenceCard pick={pick} onAction={act} onClose={() => setPicked(null)} />;
  const keyProps = { pictures, marks, onMarks: setMarks, steps, radarHelped: radarFilled(analysis) };
  const top = full ? (phone ? 'top-[calc(var(--bar)+50px)]' : 'top-[calc(var(--bar)+44px)]') : 'top-3';

  const keyButton = (
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto flex min-h-[44px] shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-bold text-accent-text">
      {say('Key', 'চিহ্ন')}
      <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-river ${open ? '' : 'rotate-180'}`} aria-hidden="true" />
    </button>
  );
  const zoom = (
    <div data-over-picture className={`glass absolute z-20 flex divide-white/10 overflow-hidden rounded-[14px] ${phone ? 'w-11 flex-col divide-y' : 'divide-x'} ${full ? (phone ? 'right-3 top-[calc(var(--bar)+108px)]' : low ? 'right-5 top-[calc(var(--bar)+100px)]' : 'right-5 top-[calc(var(--bar)+90px)]') : 'right-3 top-[68px]'}`}>
      {[
        { name: say('Zoom in', 'কাছে আনুন'), icon: Plus, press: () => map.current?.zoomBy(1), off: phone },
        { name: say('Zoom out', 'দূরে নিন'), icon: Minus, press: () => map.current?.zoomBy(-1), off: phone },
        { name: say('Show the whole place', 'পুরো এলাকা দেখান'), icon: ScanSearch, press: reset, off: false },
      ].map(({ name: title, icon: Icon, press, off }) =>
        off ? null : (
          <button key={title} type="button" onClick={press} aria-label={title} title={title} className="grid h-11 w-11 place-items-center text-foam/85 transition duration-300 ease-river -outline-offset-2 hover:bg-white/10 hover:text-foam">
            <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        ),
      )}
    </div>
  );

  const picture = (
    <>
      <div ref={box} className="compare-map absolute inset-0 z-0" />
      <div aria-hidden="true" className={VIGNETTE} />
      {sides && <Divider share={share} onShare={moveLine} frame={frame} spoken={spoken} />}
      <DateTags pictures={pictures} className={`${top} ${full && !phone ? 'inset-x-5' : 'inset-x-3'}`} />
      {!(phone && open) && zoom}
      {under && !phone && (
        <p
          aria-hidden="true"
          className="glass pointer-events-none absolute z-30 max-w-[260px] rounded-[10px] px-3 py-1.5 text-xs font-semibold text-foam"
          style={{ left: under.x + 14, top: under.y + 14, transform: under.x > (frame.current?.clientWidth ?? 0) - 300 ? 'translateX(calc(-100% - 28px))' : undefined }}
        >
          {hoverText(under.thing.layer, under.thing.properties, contextOf(under.thing))}
        </p>
      )}
    </>
  );

  if (!full)
    return (
      <div>
        <div ref={frame} className="relative isolate h-[min(64vh,560px)] min-h-[400px] overflow-hidden rounded-[20px] border border-line">
          {picture}
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-2 [&>*]:pointer-events-auto">
            <SharpNote pictures={pictures} />
            {evidence && <div className="flex max-h-[300px] w-full max-w-[400px] flex-col self-end">{evidence}</div>}
          </div>
        </div>
        <KindChoice pictures={pictures} className="mt-4" />
        <div className="mt-4">
          <PictureKey {...keyProps} wide />
        </div>
      </div>
    );

  if (phone)
    return (
      <div ref={frame} className="absolute inset-0 isolate overflow-hidden">
        {picture}
        {children}
        <div className="pointer-events-none absolute inset-x-3 bottom-[var(--dock)] z-30 flex max-h-[calc(100dvh-var(--dock)-var(--bar)-112px)] flex-col items-center justify-end gap-2 [&>*]:pointer-events-auto">
          {!evidence && <SharpNote pictures={pictures} />}
          {evidence ||
            (sides && (
              <div className="glass flex min-h-0 w-full flex-col rounded-[18px] !bg-[rgba(6,20,23,0.8)]">
                <div className="min-h-0 overflow-y-auto overscroll-contain px-3.5 pb-1 pt-3">
                  {footer?.(open)}
                  {open && (
                    <div className="mt-3 border-t border-hair pt-3">
                      <PictureKey {...keyProps} />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 px-2.5 pb-2.5 pt-1.5">
                  <KindChoice pictures={pictures} className="min-w-0 [scrollbar-width:none]" />
                  {keyButton}
                </div>
              </div>
            ))}
        </div>
      </div>
    );

  if (low)
    return (
      <div ref={frame} className="absolute inset-0 isolate overflow-hidden">
        {picture}
        {children}
        <div className={`pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 ${top}`}>
          {!open && <SharpNote pictures={pictures} />}
        </div>
        <div className="pointer-events-none absolute inset-x-5 bottom-[var(--dock)] z-30 flex max-h-[calc(100dvh-var(--dock)-var(--bar)-4px)] flex-col items-center justify-end gap-2 [&>*]:pointer-events-auto">
          {evidence && <div data-over-picture="foot" className="flex min-h-0 w-[340px] flex-col self-end">{evidence}</div>}
          {sides && !evidence && open && (
            <div data-over-picture="foot" className="glass min-h-0 w-[336px] self-start overflow-y-auto overscroll-contain rounded-[18px] !bg-[rgba(6,20,23,0.8)] p-3.5">
              <PictureKey {...keyProps} />
            </div>
          )}
          {sides && !evidence && (
            <div data-over-picture="foot" className="glass flex w-full shrink-0 items-center gap-3 rounded-[16px] py-1.5 pl-4 pr-2">
              {footer?.(open)}
              <KindChoice pictures={pictures} className="shrink-0" />
              {keyButton}
            </div>
          )}
        </div>
      </div>
    );

  const above = `calc(var(--dock) + ${footHeight + 4}px)`;
  return (
    <div ref={frame} className="absolute inset-0 isolate overflow-hidden">
      {picture}
      {children}
      <div className={`pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 ${top}`}>
        <SharpNote pictures={pictures} />
      </div>
      {sides && (
        <div data-over-picture="foot" className={`glass absolute left-5 z-20 max-h-[calc(100dvh-var(--bar)-220px)] overflow-y-auto rounded-[18px] p-3 ${roomy ? 'w-[292px]' : 'w-[336px]'}`} style={{ bottom: wide ? 66 : above }}>
          {roomy && <KindChoice pictures={pictures} className="mb-3 flex w-full [&>button]:flex-1 [&>button]:!px-2" />}
          {(roomy || open) && <PictureKey {...keyProps} />}
          {!roomy && (
            <div className={`flex items-center gap-1 ${open ? 'mt-3' : ''}`}>
              <KindChoice pictures={pictures} className="flex min-w-0 flex-1 [&>button]:flex-1 [&>button]:!px-2" />
              {keyButton}
            </div>
          )}
        </div>
      )}
      {evidence && (
        <div data-over-picture="foot" className="absolute right-5 z-30 flex w-[340px] flex-col" style={{ bottom: veryWide ? 104 : above, maxHeight: `calc(100dvh - var(--bar) - ${veryWide ? 200 : footHeight + 160}px)` }}>
          {evidence}
        </div>
      )}
      <div ref={foot} data-over-picture className="absolute left-1/2 z-20 w-[min(800px,calc(100%-40px))] -translate-x-1/2" style={{ bottom: 'calc(var(--dock) - 8px)' }}>
        {footer?.(open)}
      </div>
    </div>
  );
}
