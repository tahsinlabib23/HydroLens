import L from 'leaflet';
import type { FeatureCollection } from 'geojson';
import { spotArea } from '../map/featureCards';
import { addToPath, flatX, flatY, latOf, lngOf, meets, viewOf, type View } from '../map/engine/geo.ts';
import { weave } from '../map/engine/patterns.ts';
import { drawThing, onScreen, sheetOf, thingAt, type Sheet, type Thing } from '../map/engine/sheets.ts';

const LAYER_OF = { possible_water_to_land_change: 'water-loss', possible_new_water_extent: 'new-water' } as const;
/** The largest changes get their size written next to them, where there is room. */
const NAMED = 6;
const NAME_FROM = 34;
/** Smaller than this on the screen a change is a dot. */
const DOT_BELOW = 6;
const CASING = 'rgba(3, 14, 15, 0.7)';
const REACH = { fine: 6, coarse: 18 };

const areaOf = (thing: Thing) => Number(thing.properties.area_hectares) || 0;

/** The marked changes on top of both pictures: one canvas that follows the map, drawn as on the map screen. */
export class ChangeLayer extends L.Layer {
  private canvas!: HTMLCanvasElement;
  private sheets!: Sheet[];
  private shown!: boolean;
  private picked!: string | null;
  private under!: Thing | null;
  /** the shapes that are large enough to be drawn, joined, for one step of the zoom */
  private joined!: { step: number; layers: Array<{ sheet: Sheet; path: Path2D; dots: Thing[] }> } | null;
  private clear!: { above: number; below: number; panels: number[][] };
  private sorted!: Thing[] | null;
  private corner!: { bounds: L.LatLngBounds; zoom: number };

  constructor(pane: string) {
    super();
    L.Util.setOptions(this, { pane });
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'leaflet-zoom-animated';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.sheets = [];
    this.shown = true;
    this.picked = null;
    this.under = null;
    this.joined = null;
    this.clear = { above: 0, below: 0, panels: [] };
    this.sorted = null;
  }

  onAdd() {
    this.getPane()!.appendChild(this.canvas);
    this.draw();
    return this;
  }

  onRemove() {
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 0;
    return this;
  }

  getEvents(): Record<string, L.LeafletEventHandlerFn> {
    return { move: () => this.draw(), zoom: () => this.draw(), viewreset: () => this.draw(), resize: () => this.draw(), zoomanim: (e) => this.follow(e as L.ZoomAnimEvent) };
  }

  setChanges(changes: FeatureCollection | null) {
    const of = (layer: 'water-loss' | 'new-water') =>
      sheetOf(layer, changes, (changes?.features ?? []).flatMap((feature: any, index) => (LAYER_OF[feature.properties?.class as keyof typeof LAYER_OF] === layer ? [{ feature, index }] : [])));
    this.sheets = [of('new-water'), of('water-loss')];
    this.joined = null;
    this.sorted = null;
    this.under = null;
    this.draw();
  }

  setShown(shown: boolean) {
    this.shown = shown;
    this.draw();
  }

  /** Pixels at the upper and lower edge, and panels (left, top, right, bottom), that cover the map: no names are written there. */
  setClear(above: number, below: number, panels: number[][]) {
    this.clear = { above, below, panels };
    this.draw();
  }

  setPicked(key: string | null) {
    this.picked = key;
    this.draw();
  }

  /** The change at a point of the map window. */
  at(point: L.Point, finger: boolean): Thing | null {
    return this.shown && this._map ? thingAt(this.sheets, this.view(), point.x, point.y, finger ? REACH.coarse : REACH.fine) : null;
  }

  setUnder(thing: Thing | null) {
    if (thing?.key === this.under?.key) return;
    this.under = thing;
    this.draw();
  }

  /** Changes from large to small, for stepping through them without a pointer. */
  list(): Thing[] {
    return (this.sorted ??= this.sheets.flatMap((s) => s.things).sort((a, b) => areaOf(b) - areaOf(a)));
  }

  static boundsOf(thing: Thing): L.LatLngBounds {
    const [west, north, east, south] = thing.shape.box;
    return L.latLngBounds([latOf(south), lngOf(west)], [latOf(north), lngOf(east)]);
  }

  static spotOf(thing: Thing): [lng: number, lat: number] {
    return [lngOf(thing.spot[0]), latOf(thing.spot[1])];
  }

  private view(): View {
    const { x: width, y: height } = this._map.getSize();
    const middle = this._map.getCenter();
    const view = viewOf(middle.lat, middle.lng, this._map.getZoom(), width, height);
    // the map keeps whole pixels: take its own word for where the middle is
    const seen = this._map.latLngToContainerPoint(middle);
    view.tx = seen.x - flatX(middle.lng) * view.k;
    view.ty = seen.y - flatY(middle.lat) * view.k;
    return view;
  }

  private draw() {
    const map = this._map;
    if (!map) return;
    const size = map.getSize();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(size.x * dpr) || this.canvas.height !== Math.round(size.y * dpr)) {
      this.canvas.width = Math.round(size.x * dpr);
      this.canvas.height = Math.round(size.y * dpr);
      this.canvas.style.width = `${size.x}px`;
      this.canvas.style.height = `${size.y}px`;
    }
    L.DomUtil.setPosition(this.canvas, map.containerPointToLayerPoint([0, 0]));
    this.corner = { bounds: map.getBounds(), zoom: map.getZoom() };
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.shown || !size.x) return;
    ctx.scale(dpr, dpr);
    const view = this.view();
    this.marks(ctx, view, dpr);
    if (this.under && this.under.key !== this.picked) drawThing(ctx, this.under, view, dpr);
    const picked = this.picked && this.list().find((t) => t.key === this.picked);
    if (picked) this.ring(ctx, picked, view);
    this.names(ctx, view);
  }

  /** Lighter than on the map screen: here the picture under the mark is what people came to see. */
  private marks(ctx: CanvasRenderingContext2D, view: View, dpr: number) {
    const step = Math.round(view.zoom * 2) / 2;
    if (this.joined?.step !== step) {
      const least = DOT_BELOW / 2 ** (step - 10);
      const layers = this.sheets.map((sheet) => {
        const path = new Path2D();
        const dots = sheet.things.filter((thing) => thing.size < least);
        for (const thing of sheet.things) if (thing.size >= least) addToPath(path, thing.shape);
        return { sheet, path, dots };
      });
      this.joined = { step, layers };
    }
    ctx.lineJoin = 'round';
    for (const { sheet, path, dots } of this.joined.layers) {
      if (!sheet.things.length) continue;
      const { colour, mark } = sheet.things[0].mark;
      const shown = onScreen(path, view);
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = colour;
      ctx.fill(shown);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = weave(ctx, mark === 'waves' ? 'waves' : 'hatch', colour, dpr, view.tx, view.ty);
      ctx.fill(shown);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = CASING;
      ctx.lineWidth = 3;
      ctx.stroke(shown);
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.5;
      ctx.stroke(shown);
      const radius = view.zoom < 11.5 ? 1.5 : 2.3;
      for (const thing of dots) {
        if (!meets(thing.shape.box, view.box)) continue;
        ctx.beginPath();
        ctx.arc(thing.spot[0] * view.k + view.tx, thing.spot[1] * view.k + view.ty, radius, 0, Math.PI * 2);
        ctx.fillStyle = colour;
        ctx.lineWidth = 2;
        ctx.strokeStyle = CASING;
        ctx.stroke();
        ctx.fill();
      }
    }
  }

  /** A white line round the picked change; its inside stays clear, to compare the two pictures there. */
  private ring(ctx: CanvasRenderingContext2D, thing: Thing, view: View) {
    const path = new Path2D();
    if (thing.size * view.k < DOT_BELOW * 2) path.arc(thing.spot[0] * view.k + view.tx, thing.spot[1] * view.k + view.ty, 9, 0, Math.PI * 2);
    else {
      const shape = new Path2D();
      addToPath(shape, thing.shape);
      path.addPath(onScreen(shape, view));
    }
    for (const [colour, width] of [[CASING, 9], ['#f4f8f7', 6], [CASING, 3.4], [thing.mark.colour, 1.8]] as const) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
  }

  private names(ctx: CanvasRenderingContext2D, view: View) {
    ctx.font = `700 12.5px ${getComputedStyle(this._map.getContainer()).fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const taken: Array<[number, number, number, number]> = [];
    for (const thing of this.list().slice(0, NAMED)) {
      if (thing.size * view.k < NAME_FROM) continue;
      if (thing.key === this.picked) continue; // its card has the area, and the grip of the line lies on it
      const text = spotArea(thing.properties);
      const wide = ctx.measureText(text).width;
      const x = thing.spot[0] * view.k + view.tx - wide / 2;
      const y = thing.spot[1] * view.k + view.ty;
      if (y < this.clear.above + 14 || y > view.height - this.clear.below - 14) continue;
      const box: [number, number, number, number] = [x - 8, y - 12, x + wide + 8, y + 12];
      if (box[0] < 4 || box[2] > view.width - 4) continue; // half a number is worse than none
      if ([...taken, ...this.clear.panels].some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      ctx.fillStyle = 'rgba(6, 20, 23, 0.78)';
      ctx.beginPath();
      ctx.roundRect(box[0], box[1] + 1, wide + 16, 22, 11);
      ctx.fill();
      ctx.fillStyle = '#f4f8f7';
      ctx.fillText(text, x, y + 0.5);
    }
  }

  /** While Leaflet glides to a new zoom the canvas is stretched along; it is drawn anew when the glide has ended. */
  private follow(e: L.ZoomAnimEvent) {
    const map = this._map as any;
    const to = map._latLngBoundsToNewLayerBounds(this.corner.bounds, e.zoom, e.center).min;
    L.DomUtil.setTransform(this.canvas, to, map.getZoomScale(e.zoom, this.corner.zoom));
  }
}
