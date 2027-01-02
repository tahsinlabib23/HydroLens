import { localise, say } from '../../../i18n/localise.ts';
import type { AnalysisSummary, LayerKey, ModuleId, ObservationItem, RegionItem } from '../../../types/canalwatch';
import { spotArea } from '../featureCards.ts';
import type { MapInsets, MapPick, MapStatus } from '../mapTypes';
import { drawDrawn, type Drawn } from './drawings.ts';
import { Flow } from './flow.ts';
import { StreamFinder } from './flowPlan.ts';
import { flatX, flatY, meets, shapeOf, viewOf, type View } from './geo.ts';
import { drawNames, forgetNames, placeNames, type NamedLine, type Placed, type Taken } from './names.ts';
import { readObservedWater, type ObservedWater } from './observedWater.ts';
import { withCamera, type MapClass } from './mapCamera.ts';
import { withGround } from './mapGround.ts';
import { withPointing } from './mapPointing.ts';
import { WATERWAYS_FROM, withRivers, type Waterway } from './mapRivers.ts';
import { drawPicked, drawSheet, drawThing, sheetOf, type Sheet, type Thing } from './sheets.ts';
import {
  drawArea, drawFlags, drawPlaces, drawReport, flagsOf, placeLabelsOf, placeSigns, reportSigns, type Flag, type PlacedSign, type PlaceSign, type ReportSign,
} from './signs.ts';

interface MapCalls {
  onPick: (pick: MapPick | null) => void;
  /** a press while something is being drawn */
  onPress: (point: [lng: number, lat: number]) => void;
  /** a watched place was pressed */
  onPlace: (region: RegionItem) => void;
  onStatus: (status: MapStatus) => void;
}

const WIDER = 1.4; // the drawn marks reach this much beyond the screen, so that dragging shows no edge

/**
 * Our look and our behaviour on top of the classic engine (/bangladesh-map.js), which gives the camera, the keyboard, the
 * search and the country's shapes. Leaflet's version (leafletMap.ts) builds on this one.
 *
 * Three canvases lie on each other: the ground (when no picture shows it), the flow, and the marks.
 * No field initialisers here: the classic constructor already calls the methods below.
 */
export function createDrawnMap(Classic: MapClass): MapClass {
  class DrawnMap extends withPointing(withGround(withRivers(withCamera(Classic)))) {
    // ------------------------------------------------------------ setting up and taking down

    _setupDOM() {
      super._setupDOM();
      this.northEl.remove();
      const under = (name: string) => {
        const canvas = document.createElement('canvas');
        canvas.className = name;
        this.container.insertBefore(canvas, this.canvas);
        return canvas;
      };
      this.groundCanvas = under('cw-map-ground');
      this.flowCanvas = under('cw-map-flow');
      this.ringEl = document.createElement('div');
      this.ringEl.className = 'cw-map-ring';
      this.ringEl.hidden = true;
      this.crossEl = document.createElement('div');
      this.crossEl.className = 'cw-map-cross';
      this.container.append(this.ringEl, this.crossEl);
      // the scale and the running coordinates say nothing without the picture; the credits are for everybody
      for (const part of this.hudEl.children) part.setAttribute('aria-hidden', 'true');
      this.hudEl.append(this.attrEl);
      this.attrEl.removeAttribute('aria-hidden');

      this.calls = { onPick() {}, onPress() {}, onPlace() {}, onStatus() {} } as MapCalls;
      this.insets = { top: 0, right: 0, bottom: 0, left: 0 } as MapInsets;
      this.sheets = new Map<LayerKey, Sheet>();
      this.shown = {} as Record<LayerKey, boolean>;
      this.places = [] as PlaceSign[];
      this.placed = [] as PlacedSign[];
      this.reports = [] as ReportSign[];
      this.flags = [] as Flag[];
      this.names = [] as Placed[];
      this.waterways = [] as Waterway[];
      this.pools = [] as Waterway[];
      this.drawnTold = [];
      this.module = 'charlife';
      this.marksDirty = this.layoutDirty = true;
      this.active = true;
      this.flow = new Flow(this.flowCanvas, () => this._view(), () => this.dpr || 1);
      this.finder = new StreamFinder();
      this.fontsReady = () => {
        forgetNames();
        this._touch();
      };
      document.fonts?.addEventListener('loadingdone', this.fontsReady);
    }

    destroy() {
      document.fonts?.removeEventListener('loadingdone', this.fontsReady);
      this._resizeObserver?.disconnect();
      this._stopAnimation();
      cancelAnimationFrame(this.animFrame);
      window.clearTimeout(this._settleTimer);
      window.clearTimeout(this._viewportFetchTimer);
      window.clearTimeout(this.planTimer);
      this._viewportFetchController?.abort();
      this.planStop?.abort();
      this.waterStop?.abort();
      this.flow.destroy();
      this.finder.destroy();
      this.gone = true;
      for (const canvas of [this.canvas, this.groundCanvas, this.flowCanvas, this._baseCanvas, this.marks?.canvas]) if (canvas) canvas.width = canvas.height = 0;
      this.container.innerHTML = '';
    }

    resize() {
      const before = this.sized;
      const sameSize = this.width === Math.round(this.container.clientWidth) && this.height === Math.round(this.container.clientHeight);
      super.resize();
      this.sized = this.width > 40 && this.height > 40;
      for (const canvas of [this.groundCanvas, this.flowCanvas]) {
        if (!canvas) continue;
        canvas.width = this.canvas.width;
        canvas.height = this.canvas.height;
      }
      this._touch();
      if (this.sized && this.goal && (!before || (!sameSize && !this.moved))) this.go(this.goal, false);
    }

    scheduleRender() {
      if (this.gone) return;
      super.scheduleRender();
    }

    _touch() {
      this.marksDirty = this.layoutDirty = true;
      this.scheduleRender();
    }

    // ------------------------------------------------------------ what React tells the map

    setCalls(calls: MapCalls) {
      this.calls = calls;
    }

    setActive(active: boolean, still: boolean) {
      this.active = active;
      this.still = still;
      this._runFlow();
      if (active) this._planSoon();
    }

    setShown(shown: Record<LayerKey, boolean>) {
      this.shown = shown;
      this._runFlow();
      this._planSoon();
      this._touch();
    }

    /** The shapes of one layer, or null when there are none. `features` keep their number in the server's list. */
    setSheet(layer: LayerKey, collection: any, features: Array<{ feature: any; index: number }> | null) {
      if (features?.length) this.sheets.set(layer, sheetOf(layer, collection, features));
      else this.sheets.delete(layer);
      if (layer === 'water-loss') this._nameLargest();
      this._findPicked();
      this._touch();
    }

    /** The three largest losses carry a numbered flag with their size. */
    _nameLargest() {
      const area = (t: Thing) => Number(t.properties.area_hectares ?? Number(t.properties.area_m2) / 10000) || t.size / 1e6;
      const tops: Thing[] = [...(this.sheets.get('water-loss')?.things || [])].sort((a: Thing, b: Thing) => area(b) - area(a)).slice(0, 3);
      this.tops = tops.map((thing, i) => ({ thing, number: String(localise(i + 1)), text: spotArea(thing.properties) }));
    }

    setContext(module: ModuleId, check: AnalysisSummary | null, simple = false) {
      this.module = module;
      this.simple = simple;
      this.check = check;
      this._touch();
    }

    setPlaces(places: Array<{ region: RegionItem; label: string }>, openId: string | null) {
      this.places = placeSigns(places);
      this.openId = openId;
      super.setPilots(places.map((p) => p.region), openId);
      const open = places.find((p) => p.region.id === openId)?.region;
      this.area = open?.geometry_json ? shapeOf(open.geometry_json)?.box || null : null;
      this._touch();
    }

    setReports(reports: ObservationItem[]) {
      this.reports = reportSigns(reports);
      this._touch();
    }

    setDrawn(drawn: Drawn) {
      const newSpot = drawn.scan !== this.drawn?.scan;
      this.drawn = drawn;
      if (newSpot) this._keepPickedClear();
      const drawing = drawn.drawMode !== 'none';
      this.setDoubleClickZoom(!drawing);
      this.container.classList.toggle('cw-drawing-mode', drawing);
      this.scheduleRender();
    }

    setPicked(pick: MapPick | null) {
      const before: MapPick | null = this.picked;
      if (pick?.key === before?.key && pick?.at[0] === before?.at[0] && pick?.at[1] === before?.at[1]) return;
      this.picked = pick;
      this._findPicked();
      this.scheduleRender();
      this._keepPickedClear();
    }

    _findPicked() {
      const pick: MapPick | null = this.picked;
      const known: Thing | undefined = pick ? this.sheets.get(pick.layer)?.things.find((t: Thing) => t.key === pick.key) : undefined;
      this.pickedThing = known || (pick && this.pressedWay?.key === pick.key ? this.pressedWay : null);
    }

    setLanguage(lang: 'en' | 'bn') {
      const before = this.language;
      super.setLanguage(lang);
      this.canvas.setAttribute('aria-label', say(
        'Map. Move it with the arrow keys, plus and minus to zoom, 0 for all of Bangladesh, Enter to press what is under the cross in the middle.',
        'মানচিত্র। সরাতে তীর চিহ্নের বোতাম, বড়-ছোট করতে প্লাস ও মাইনাস, পুরো বাংলাদেশ দেখতে ০, আর মাঝখানের ক্রস চিহ্নের জায়গাটি বেছে নিতে এন্টার চাপুন।',
      ));
      this.canvas.setAttribute('aria-roledescription', say('map', 'মানচিত্র'));
      if (before !== this.language) {
        this._nameLargest();
        this._touch();
      }
      this._showCredit();
    }

    _showCredit() {
      this.attrEl.textContent = say('Rivers and canals: © OpenStreetMap contributors. Borders: geoBoundaries', 'নদী ও খাল: © OpenStreetMap-এর অবদানকারীরা। সীমানা: geoBoundaries');
    }

    setPlaceLabels(data: any) {
      super.setPlaceLabels(data);
      // "Ward No-12 (Part)" and the like crowd the map; they stay in this.placeLabels for the search
      this.townNames = this.placeLabels.filter((p: any) => !/^ward\b/i.test(p.name_en || ''));
      this._touch();
    }

    setBasemap(data: any) {
      super.setBasemap(data);
      this.basemapRivers = this.basemapPools = this.basemapCanals = null;
      this._showCredit();
      this._planSoon();
      this._touch();
    }

    /** The river as the open check saw it. */
    async setObservedWater(url: string | null) {
      if (url === this.waterUrl) return;
      this.waterUrl = url;
      this.waterStop?.abort();
      const stop = (this.waterStop = new AbortController());
      this._useWater(null);
      if (!url) return;
      const water = await readObservedWater(url, stop.signal).catch(() => null);
      if (stop.signal.aborted) return;
      if (water) this._useWater(water);
      else this.waterUrl = null; // it may be asked for again
    }

    _useWater(water: ObservedWater | null) {
      this.observed = water;
      this.waterCount = (this.waterCount || 0) + 1;
      this._sayStatus?.(false);
      this._planSoon();
      this._touch();
    }

    // ------------------------------------------------------------ drawing

    _view(): View {
      const [lat, lng] = this.center;
      const old = this.viewNow;
      if (old && old.lat === lat && old.lng === lng && old.view.zoom === this.zoom && old.view.width === this.width && old.view.height === this.height) return old.view;
      const view = viewOf(lat, lng, this.zoom, this.width, this.height);
      this.viewNow = { lat, lng, view };
      return view;
    }

    /** 'picture': tiles below show the ground. 'drawn': we draw it ourselves. */
    _groundKind(): 'picture' | 'chart' | 'drawn' {
      return 'drawn';
    }

    render() {
      if (!this.ctx || !this.sized || this.gone) return;
      const view: View = this._view();
      const { ctx, dpr } = this;
      const ground = this.groundCanvas.getContext('2d')!;
      if (this._groundKind() !== 'picture' || this.groundUsed) {
        ground.setTransform(dpr, 0, 0, dpr, 0, 0);
        ground.clearRect(0, 0, this.width, this.height);
        this.groundUsed = this._drawGround(ground, view);
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._drawMarks(ctx, view);
      this._drawRegions(ctx, view);
      if (this.shown.aoi && this.area && view.zoom >= 8.5) drawArea(ctx, this.area, view);
      if (!this._isInteracting && (this.layoutDirty || this.layoutFor !== this.viewNow)) this._layout(view);
      if (this.pointed && this.pointed !== this.pickedThing) drawThing(ctx, this.pointed, view, dpr);
      if (this.pickedThing) drawPicked(ctx, this.pickedThing, view, dpr);
      drawNames(ctx, this.names, view, dpr);
      drawFlags(ctx, this.flags, view, this.pointed?.key || null);
      if (this.shown['field-reports']) {
        for (const { report, x, y } of this.reports as ReportSign[]) {
          const bright = this.pointedReport === report.id || this.picked?.key === `field-reports:${report.id}`;
          drawReport(ctx, x * view.k + view.tx, y * view.k + view.ty, report.status === 'field_verified', bright);
        }
      }
      drawPlaces(ctx, this.placed, view, this.hoveredPilotId);
      this.drawnTold = this.drawn ? drawDrawn(ctx, this.drawn, view) : [];
      this._updateScaleBar();
      this._placeSigns(view);
      this.flow.follow();
    }

    /** Everything that lies on the ground is drawn once, a little wider than the screen, and moved with the map. */
    _drawMarks(ctx: CanvasRenderingContext2D, view: View) {
      const marks = this.marks;
      let fits = Boolean(marks) && !this.marksDirty && marks.dpr === this.dpr;
      if (fits) {
        const scale = view.k / marks.view.k;
        const left = ((0 - marks.view.tx) / marks.view.k) * view.k + view.tx;
        const top = ((0 - marks.view.ty) / marks.view.k) * view.k + view.ty;
        const covers = left <= 0 && top <= 0 && left + marks.view.width * scale >= view.width && top + marks.view.height * scale >= view.height;
        fits = this._isInteracting ? covers || scale < 0.99 : covers && Math.abs(scale - 1) < 1e-6;
      }
      if (!fits) this._buildMarks(view);
      const { canvas, view: from } = this.marks;
      const scale = view.k / from.k;
      ctx.drawImage(canvas, (-from.tx / from.k) * view.k + view.tx, (-from.ty / from.k) * view.k + view.ty, from.width * scale, from.height * scale);
    }

    _buildMarks(view: View) {
      const { dpr } = this;
      const width = Math.round(view.width * WIDER);
      const height = Math.round(view.height * WIDER);
      const marks = (this.marks ??= { canvas: document.createElement('canvas') });
      const { canvas } = marks;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const wide = viewOf(this.center[0], this.center[1], this.zoom, width, height);
      const sheets = [...this.sheets.values()].filter((s: Sheet) => this.shown[s.layer] && s.layer !== 'osm-waterways').sort((a: Sheet, b: Sheet) => a.z - b.z);
      let waterDrawn = false;
      for (const sheet of sheets) {
        if (sheet.z > 35 && !waterDrawn) {
          this._drawWaterways(ctx, wide);
          waterDrawn = true;
        }
        drawSheet(ctx, sheet, wide, dpr);
      }
      if (!waterDrawn) this._drawWaterways(ctx, wide);
      marks.view = wide;
      marks.dpr = dpr;
      this.marksDirty = false;
    }

    /** Which names and labels fit; places first, then the largest changes, then waters and towns. */
    _layout(view: View) {
      const { offsetLeft: left, offsetTop: top, offsetWidth: wide, offsetHeight: high } = this.hudEl;
      const taken: Taken = [[left, top, left + wide, top + high]];
      this.placed = this.shown.places ? placeLabelsOf(this.places, view, this.openId, this.module, taken) : [];
      this.flags = this.shown['water-loss'] && view.zoom >= 10.5 ? flagsOf(this.tops || [], view, taken) : [];
      const lines: NamedLine[] = [];
      if (view.zoom >= WATERWAYS_FROM && this.shown['osm-waterways']) {
        for (const way of this.waterways as Waterway[]) {
          const name = this.language === 'bn' ? way.properties.bn || way.properties.n : way.properties.n || way.properties.bn;
          if (!name || !meets(way.shape.box, view.box)) continue;
          if (way.kind !== 'river' && view.zoom < 12) continue;
          lines.push({ name, points: way.shape.parts[0], broad: way.kind === 'river' && way.kilometres > 90, rank: way.kilometres + (way.kind === 'river' ? 50 : 0) });
        }
      }
      this.names = placeNames({
        view,
        places: this.townNames || [],
        bigNames: this.basemap?.labels || [],
        lines,
        textOf: (item) => (item.kind === 'river' || item.kind === 'sea' ? this._labelText(item) : this.language === 'bn' ? item.name_bn || item.name_en : item.name_en || item.name_bn),
        tier: (kind) => this._placeTierVisible(kind),
        taken,
        bottom: Math.min(this._free().bottom, view.height - 48),
        // a town that gave the place its name is not said twice
        said: this.placed.filter((p: PlacedSign) => p.label).map((p: PlacedSign) => [p.name, p.x * view.k + view.tx, p.y * view.k + view.ty]),
      });
      this.layoutDirty = false;
      this.layoutFor = this.viewNow;
    }

    /** The ring around what is picked, and the cross for the keyboard: elements of their own, so the map can rest. */
    _placeSigns(view: View) {
      const pick: MapPick | null = this.picked;
      this.ringEl.hidden = !pick;
      if (pick) {
        const small = this.pickedThing && this.pickedThing.size * view.k < 60 && this.pickedThing.shape.kind === 'area';
        const x = (small ? this.pickedThing.spot[0] : flatX(pick.at[0])) * view.k + view.tx;
        const y = (small ? this.pickedThing.spot[1] : flatY(pick.at[1])) * view.k + view.ty;
        this.ringEl.style.transform = `translate(${x}px, ${y}px)`;
      }
      const free = this._free();
      this.crossEl.style.transform = `translate(${Math.round(free.x)}px, ${Math.round(free.y)}px)`;
    }

    _updateScaleBar() {
      super._updateScaleBar();
      const [lat, lng] = this.pointerAt || this.center;
      this.coordsEl.textContent = String(localise(`${Number(lat).toFixed(4)}° N, ${Number(lng).toFixed(4)}° E`));
    }
  }
  return DrawnMap as unknown as MapClass;
}
