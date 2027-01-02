import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { FeatureCollection } from 'geojson';
import { SatelliteLayer } from '../map/engine/satelliteLayer.ts';
import type { Thing } from '../map/engine/sheets.ts';
import { ChangeLayer } from './ChangeLayer';
import type { Bounds } from './projection.ts';
import type { Pair, PlacedPicture } from './rasterPictures';
import './compare.css';

const BANGLADESH = L.latLngBounds([19.8, 87.2], [27.4, 93.6]);
/** Closer than this the 10 m dots of the satellite are larger than a fingertip. */
const CLOSEST = 17.5;
/** Metres per dot of the pictures made from the check's own raster. */
const SHARP_DOT = 10;

export interface PictureMapEvents {
  onPick: (thing: Thing | null, at: [lng: number, lat: number]) => void;
  /** the pointer is over a change */
  onUnder: (thing: Thing | null, x: number, y: number) => void;
}
/** Pixels of the window under panels; `sides` is the left and the right one together. */
export interface Covered {
  above: number;
  below: number;
  sides: number;
}
type SideName = 'before' | 'after';

/** The zoom at which one dot of a picture is about three screen pixels wide. Closer there is only blur. */
const zoomFor = (metresPerDot: number) => 17.1 - Math.log2(metresPerDot / 3);

const boxOf = ([west, south, east, north]: Bounds) => L.latLngBounds([south, west], [north, east]);

/** One map with two panes: each shows one date and is cut off at the divider, so both always show the same ground. */
export class PictureMap {
  private readonly map: L.Map;
  private readonly marks: ChangeLayer;
  private readonly layers: Record<SideName, L.Layer[]> = { before: [], after: [] };
  private readonly events: PictureMapEvents;
  private share = 50;
  private still = false;
  private again: (() => void) | null = null;
  /** under way to a view that was asked for here, not by a gesture */
  private moving = false;
  private readonly listening = new AbortController();

  constructor(box: HTMLElement, middle: [lat: number, lng: number], label: string, events: PictureMapEvents) {
    this.events = events;
    this.map = L.map(box, {
      center: middle,
      zoom: 13,
      zoomSnap: 0.25,
      zoomDelta: 0.75,
      wheelPxPerZoomLevel: 110,
      minZoom: 7.5,
      maxZoom: CLOSEST,
      maxBounds: BANGLADESH,
      maxBoundsViscosity: 0.8,
      zoomControl: false,
      attributionControl: false,
      bounceAtZoomLimits: false,
    });
    box.setAttribute('role', 'application');
    box.setAttribute('aria-label', label);
    const pane = (name: string, z: number) => {
      this.map.createPane(name).style.zIndex = String(z);
      return this.map.getPane(name)!;
    };
    pane('ground', 200);
    pane('before', 310);
    pane('after', 300);
    pane('changes', 420).style.pointerEvents = 'none';
    new SatelliteLayer({ pane: 'ground' }).addTo(this.map);
    this.marks = new ChangeLayer('changes').addTo(this.map);
    this.map.on('move zoom viewreset resize', () => this.clip());
    this.map.on('click', (e) => {
      const thing = this.marks.at(e.containerPoint, 'pointerType' in e.originalEvent && (e.originalEvent as PointerEvent).pointerType === 'touch');
      this.events.onPick(thing, thing ? ChangeLayer.spotOf(thing) : [e.latlng.lng, e.latlng.lat]);
    });
    this.map.on('mousemove', (e) => {
      const thing = this.marks.at(e.containerPoint, false);
      this.marks.setUnder(thing);
      box.style.cursor = thing ? 'pointer' : '';
      this.events.onUnder(thing, e.containerPoint.x, e.containerPoint.y);
    });
    // any move that did not come from here was made by the person, by whatever gesture or key
    this.map.on('movestart zoomstart', () => {
      if (!this.moving) this.again = null;
    });
    this.map.on('dragstart boxzoomstart', () => (this.again = null));
    box.addEventListener('wheel', () => (this.again = null), { passive: true, signal: this.listening.signal });
    this.map.on('mouseout movestart', () => {
      this.marks.setUnder(null);
      this.events.onUnder(null, 0, 0);
    });
    this.clip();
  }

  setStill(still: boolean) {
    this.still = still;
  }

  /** Beside a comparison the ground is dimmed: known country, but clearly not part of what was compared. */
  setBare(bare: boolean) {
    this.map.getPane('ground')!.style.filter = bare ? 'brightness(0.55) saturate(0.85)' : 'brightness(0.42) saturate(0.7)';
  }

  /** Where a longitude stands in the window, 0 to 100. */
  shareOf(lng: number): number {
    const middle = this.map.getCenter();
    return (this.map.latLngToContainerPoint([middle.lat, lng]).x / this.map.getSize().x) * 100;
  }

  setShare(share: number) {
    this.share = share;
    this.clip();
  }

  /** The panes have no size of their own: the cut is given in their coordinates, which move with the map. */
  private clip() {
    const { x: width, y: height } = this.map.getSize();
    const from = this.map.containerPointToLayerPoint([0, 0]);
    const line = from.x + (width * this.share) / 100;
    const cut = (left: number, right: number) => `rect(${from.y}px, ${right}px, ${from.y + height}px, ${left}px)`;
    this.map.getPane('before')!.style.clip = cut(from.x, line);
    this.map.getPane('after')!.style.clip = cut(line, from.x + width);
  }

  setPictures(pair: Pair | null) {
    this.set('before', pair?.before ?? null);
    this.set('after', pair?.after ?? null);
  }

  private set(side: SideName, picture: PlacedPicture | null) {
    this.layers[side].forEach((layer) => layer.remove());
    this.layers[side] = [];
    if (!picture) return;
    const bounds = boxOf(picture.bounds);
    // stripes under the picture: they show where cloud hid the ground or the satellite has no picture
    const empty = document.createElement('div');
    empty.className = 'compare-empty';
    empty.style.clipPath = `polygon(${picture.outline.map(([x, y]) => `${(x * 100).toFixed(3)}% ${(y * 100).toFixed(3)}%`).join(',')})`;
    const place = (element: HTMLElement) => L.svgOverlay(element as unknown as SVGElement, bounds, { pane: side, interactive: false }).addTo(this.map);
    this.layers[side] = [place(empty), place(picture.canvas)];
  }

  setChanges(changes: FeatureCollection | null) {
    this.marks.setChanges(changes);
  }
  /** The marked changes, largest first. */
  changes(): Thing[] {
    return this.marks.list();
  }
  setChangesShown(shown: boolean) {
    this.marks.setShown(shown);
  }
  setClear(above: number, below: number, panels: number[][]) {
    this.marks.setClear(above, below, panels);
  }
  setPicked(key: string | null) {
    this.marks.setPicked(key);
  }

  /** Fills the window with the place that was compared, as large as the dots of the satellite allow. */
  showPlace(place: Bounds, glide: boolean) {
    this.again = () => this.showPlace(place, false);
    this.go(boxOf(place).getCenter(), Math.min(this.map.getBoundsZoom(boxOf(place), true), zoomFor(SHARP_DOT)), glide);
  }

  /** The small photos cover 110 km: the place stays in the middle, far enough out for them to be a picture. */
  showAround(place: Bounds, metresPerDot: number, glide: boolean) {
    this.again = () => this.showAround(place, metresPerDot, false);
    this.go(boxOf(place).getCenter(), zoomFor(metresPerDot), glide);
  }

  /** Brings a change to the middle, whole, but no closer than its dots can be told apart. The middle is that of the free part of the window. */
  zoomToChange(thing: Thing, covered: Covered) {
    this.again = null;
    const bounds = ChangeLayer.boundsOf(thing);
    const hidden = covered.above + covered.below;
    const zoom = Math.min(15.75, this.map.getBoundsZoom(bounds.pad(hidden ? 0.1 : 0.45), false, L.point(covered.sides, hidden)));
    const middle = this.map.project(bounds.getCenter(), zoom).add([0, (covered.below - covered.above) / 2]);
    this.go(this.map.unproject(middle, zoom), zoom, true);
  }

  private go(middle: L.LatLng, zoom: number, glide: boolean) {
    // Leaflet ignores a new view while it glides to another zoom: let it arrive first
    const map = this.map as any;
    if (map._animatingZoom) map._onZoomTransitionEnd();
    this.moving = true;
    this.map.once('moveend', () => (this.moving = false));
    if (glide && !this.still) this.map.flyTo(middle, zoom, { duration: 0.9 });
    else this.map.setView(middle, zoom, { animate: false });
  }

  /** Once the map stands still: before that a longitude has no lasting place in the window. */
  whenStill(then: () => void) {
    if (this.moving) this.map.once('moveend', then);
    else then();
  }

  zoomBy(steps: number) {
    this.again = null;
    this.map.zoomIn(steps, { animate: !this.still });
  }

  /** The window changed its size. A view that nobody has moved is fitted again, another one keeps its middle. */
  resize() {
    this.map.invalidateSize({ animate: false, pan: true });
    this.again?.();
    this.clip();
  }

  describe(label: string) {
    this.map.getContainer().setAttribute('aria-label', label);
  }

  remove() {
    this.listening.abort(); // the box belongs to the page and outlives this map
    this.map.remove();
  }
}
