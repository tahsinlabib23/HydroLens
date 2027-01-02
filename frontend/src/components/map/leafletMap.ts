import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { say } from '../../i18n/localise.ts';
import { createDrawnMap } from './engine/drawnMap';
import { flatX, flatY, latOf, lngOf, type View } from './engine/geo.ts';
import { SatelliteLayer } from './engine/satelliteLayer';
import { CHART, RIVERS_URL, RiverLayer, STREET_MAP_URL, mapFileAvailable, roadsOverPicture, streetChart } from './engine/streets';
import type { MapGround } from './mapTypes';
import { SATELLITE_CREDIT, satelliteAvailable } from './satelliteFile';

const GAP_METRES = 400;
const SHAPE_ZOOM = 8;
const SHAPE_CORNER: [number, number] = [26.8, 85.8];
/** The middle of the map stays inside this box, so that nobody gets lost in the dark around the country. */
const MIDDLE = { south: 20.2, west: 87.6, north: 27, east: 93.2 };
const FAR_KM = 90; // between two places farther apart than this a flight would only show blur
// Rough areas [lng, lat] that are never covered; the upazila shapes leave out big rivers, the estuary and new chars.
const BAY_OF_BENGAL = [
  [89.05, 21.65], [88.8, 21.5], [87.9, 21.5], [87.9, 18.0],
  [93.2, 18.0], [92.9, 19.5], [92.7, 20.1], [92.4, 20.5], [92.34, 20.72], [92.1, 21.2], [91.9, 22.0], [91.7, 22.5],
  [91.4, 22.85], [90.7, 23.1], [90.2, 22.4], [89.4, 22.1],
];
const INLAND = [
  [89.1, 22.2], [89.1, 23.9], [88.8, 24.4], [89.2, 25.1], [89.7, 25.2], [90.2, 25.05], [91.0, 24.95], [91.0, 23.6], [91.1, 23.1],
  [91.4, 22.8], [91.0, 22.2],
];
const BAY_FADE = { lng: 90.9, lat: 21.9, reach: 2.5 }; // the sea fades out from here, in degrees

/**
 * The map of the app: Leaflet does the moving, zooming, touch and the background pictures; engine/drawnMap.ts draws our
 * data on see-through canvases above it, and the background too when this installation has no picture file.
 */
export function createLeafletMap(Classic: new (...args: any[]) => any): new (...args: any[]) => any {
  const Base = createDrawnMap(Classic);

  // No field initialisers here: Base's constructor already calls the methods below, and an initialiser would run after
  // it and wipe what they set.
  class LeafletBangladeshMap extends Base {
    _setupDOM() {
      super._setupDOM();
      const host = document.createElement('div');
      host.className = 'cw-leaflet-host';
      this.container.insertBefore(host, this.groundCanvas);
      this.container.classList.add('cw-map-leaflet');
      this.wanted = 'satellite' as MapGround;
      this.has = { satellite: false, streets: false, rivers: false };
      this.lmap = L.map(host, {
        center: this.center,
        zoom: this.zoom,
        minZoom: this.options.minZoom,
        maxZoom: this.options.maxZoom,
        maxBoundsViscosity: 0.85,
        zoomSnap: 0.25,
        zoomDelta: 1,
        wheelPxPerZoomLevel: 90,
        zoomControl: false,
        attributionControl: false,
        keyboard: false, // the canvas above handles keys
      });
      const lmap = this.lmap;
      const tryZoom = lmap._tryAnimatedZoom;
      const animateZoom = lmap._animateZoom;
      lmap._tryAnimatedZoom = (...args: any[]) => {
        const started = !lmap._animatingZoom && tryZoom.apply(lmap, args);
        if (started) this._zoomWaiting = true;
        return started || lmap._animatingZoom;
      };
      lmap._animateZoom = (center: any, zoom: number, startAnim: boolean, noUpdate?: boolean) => {
        // a jump happened between asking for this zoom and its first frame: the jump wins
        if (startAnim && this._zoomCancelled) {
          this._zoomCancelled = false;
          lmap._moveEnd(true);
          return;
        }
        if (startAnim) this._zoomWaiting = false;
        animateZoom.call(lmap, center, zoom, startAnim, noUpdate);
      };
      this._syncCamera();
      // picture or street chart, then rivers, then the river of the open check, then roads, so bridges stay on top
      [['rivers', '205'], ['observed', '210'], ['roads', '220']].forEach(([name, z]) => {
        const pane = lmap.createPane(name);
        pane.style.zIndex = z;
        pane.style.pointerEvents = 'none';
      });
      this.askForGround();
    }

    /** Looks for the files of the ground; again when the first time nothing came, as after a break in the connection. */
    askForGround() {
      if (this.askingGround || this.has?.satellite) return;
      this.askingGround = true;
      void Promise.all([satelliteAvailable(), mapFileAvailable(STREET_MAP_URL)]).then(([satellite, streets]) => {
        this.askingGround = false;
        if (this.gone || (this.has?.satellite === satellite && this.has?.streets === streets)) return;
        this.has = { satellite, streets, rivers: false };
        this._applyGround();
      });
    }

    destroy() {
      const { lmap } = this;
      this._finishZoom();
      super.destroy();
      lmap.stop();
      lmap.remove();
    }

    _syncCamera() {
      const c = this.lmap.getCenter();
      this.center = [c.lat, c.lng];
      this.zoom = this.lmap.getZoom();
    }

    // ------------------------------------------------------------ the ground

    setGround(ground: MapGround) {
      if (ground === this.wanted) return;
      this.wanted = ground;
      this._applyGround();
    }

    _groundKind() {
      return this.groundNow || 'drawn';
    }

    _applyGround() {
      const { has, wanted } = this;
      const next = has.streets && (wanted === 'chart' || !has.satellite) ? 'chart' : has.satellite ? 'picture' : 'drawn';
      const look = `${next}${next === 'chart' ? this.language : ''}`;
      if (look !== this.groundLook) {
        this.groundLook = look;
        this.groundNow = next;
        const old: L.Layer[] = this.groundLayers || [];
        const layers: L.Layer[] = [];
        if (next === 'picture') {
          layers.push(new SatelliteLayer());
          if (has.streets) layers.push(roadsOverPicture());
        } else if (next === 'chart') {
          layers.push(...streetChart(this.language));
          void this._addSeenRivers(layers);
        }
        this.groundLayers = layers;
        old.forEach((layer) => layer.remove());
        layers.forEach((layer) => layer.addTo(this.lmap));
        const shown = () => this._sayStatus(true);
        if (layers[0]) layers[0].once('load', shown);
        else shown();
        this.container.classList.toggle('is-picture', next === 'picture');
        this._showCredit();
        this._touch();
      }
      this._sayStatus(false);
    }

    /** Only the chart shows them, so the server is asked for them only then. `layers`: those of the chart as it is now. */
    async _addSeenRivers(layers: L.Layer[]) {
      this.askedRivers ??= mapFileAvailable(RIVERS_URL);
      const there = await this.askedRivers;
      if (!there || this.gone || this.groundLayers !== layers) return;
      this.has.rivers = true;
      layers.push(new RiverLayer().addTo(this.lmap));
      this._showCredit();
    }

    _sayStatus(ready: boolean) {
      this.ready = this.ready || ready;
      if (!this.gone) this.calls.onStatus({ engine: 'leaflet', hasSatellite: this.has.satellite, hasStreets: this.has.streets, ready: this.ready, riverSeen: Boolean(this.observed) });
    }

    _showCredit() {
      const kind = this._groundKind();
      // on a phone only who made it, so that it stays at two lines
      const drawn = (this.width < 560 ? '' : say('Rivers, canals, roads: ', 'নদী, খাল, রাস্তা: ')) + say('© OpenStreetMap contributors', '© OpenStreetMap-এর অবদানকারীরা');
      const parts = [kind === 'picture' && say(SATELLITE_CREDIT, 'ছবি: পরিমার্জিত Copernicus Sentinel তথ্য ২০২৬'), drawn, kind !== 'drawn' && this.has?.streets && 'Protomaps', 'geoBoundaries'];
      if (kind === 'chart' && this.has.rivers) parts.push(say('Rivers: modified Copernicus Sentinel data', 'নদী: পরিমার্জিত Copernicus Sentinel তথ্য'));
      this.attrEl.textContent = parts.filter(Boolean).join(' · ');
    }

    setLanguage(lang: 'en' | 'bn') {
      super.setLanguage(lang);
      if (this.groundNow === 'chart') this._applyGround();
    }

    _useWater(water: any) {
      super._useWater(water);
      this.waterLayer?.remove();
      this.waterLayer = null;
      if (!water) return;
      const { west, south, east, north } = water.bounds;
      water.canvas.classList.add('cw-map-water');
      // the overlay takes any element, although its name only speaks of SVG
      this.waterLayer = L.svgOverlay(water.canvas as unknown as SVGElement, [[south, west], [north, east]], { pane: 'observed', interactive: false });
      this.waterLayer.addTo(this.lmap);
    }

    _drawGround(ctx: CanvasRenderingContext2D, view: View): boolean {
      if (this.groundNow === 'picture') return false;
      if (this.groundNow === 'chart') {
        this._coverNeighbours(ctx);
        return true;
      }
      return super._drawGround(ctx, view);
    }

    // ------------------------------------------------------------ the pointer and the camera

    _bindEvents() {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.container);
      const m: L.Map = this.lmap;
      m.on('movestart zoomstart', () => {
        this._isInteracting = true;
        this.tooltipEl.hidden = true;
      });
      m.on('dragstart', () => this._taken());
      const host = m.getContainer();
      host.addEventListener('wheel', () => this._taken(), { passive: true });
      host.addEventListener('dblclick', () => this._taken());
      host.addEventListener('touchstart', (e) => e.touches.length > 1 && this._taken(), { passive: true });
      m.on('move zoom', () => {
        this._syncCamera();
        this.render(); // same frame as the background, so data and ground move together
      });
      m.on('zoomanim', (e: any) => this._followZoom(e.center, e.zoom));
      m.on('moveend zoomend', () => {
        this._stopFollowing();
        this._isInteracting = false;
        this._syncCamera();
        this.render();
        this._scheduleViewportWaterwaysFetch();
        this._planSoon();
        this._limitDragging();
      });
      m.on('click', (e: L.LeafletMouseEvent) => {
        this._handleClick(e.containerPoint.x, e.containerPoint.y, e.originalEvent);
      });
      m.on('mousemove', (e: L.LeafletMouseEvent) => {
        if (this._isInteracting) return;
        this._handleHover(e.containerPoint.x, e.containerPoint.y, e.latlng.lng, e.latlng.lat);
        host.style.cursor = this.canvas.style.cursor;
      });
      m.on('mouseout', () => this._pointerGone());
    }

    /** How far the map can be dragged: until its middle reaches the edge of the country, at any zoom. */
    _limitDragging() {
      const { k, width, height } = this._view();
      const [x, y] = [width / 2 / k, height / 2 / k];
      this.lmap.options.maxBounds = L.latLngBounds(
        [latOf(flatY(MIDDLE.south) + y), lngOf(flatX(MIDDLE.west) - x)],
        [latOf(flatY(MIDDLE.north) - y), lngOf(flatX(MIDDLE.east) + x)],
      );
    }

    /** Leaflet animates zoom with a CSS transform; give our canvases the same one until the zoom ends. */
    _followZoom(center: L.LatLng, zoom: number) {
      const m: L.Map = this.lmap;
      const scale = m.getZoomScale(zoom, this.zoom);
      const half = L.point(this.width / 2, this.height / 2);
      const shift = m.project(center, this.zoom).subtract(m.project(L.latLng(this.center), this.zoom));
      const t = half.subtract(half.add(shift).multiplyBy(scale));
      this.container.classList.add('cw-map-zooming');
      for (const canvas of [this.canvas, this.groundCanvas, this.flowCanvas]) canvas.style.transform = `translate(${t.x}px, ${t.y}px) scale(${scale})`;
      this.ringEl.hidden = true;
    }

    _stopFollowing() {
      this.container.classList.remove('cw-map-zooming');
      for (const canvas of [this.canvas, this.groundCanvas, this.flowCanvas]) canvas.style.transform = '';
    }

    resize() {
      this.lmap.invalidateSize({ animate: false, pan: true, debounceMoveend: false });
      this._syncCamera();
      super.resize();
      this._showCredit();
    }

    _look(centre: [number, number], zoom: number, smooth: boolean) {
      const m = this.lmap;
      this._finishZoom();
      m.stop();
      m.options.maxBounds = null; // set again when the map has come to rest
      const km = m.distance(m.getCenter(), centre) / 1000;
      const from = m.getZoom();
      const same = Math.abs(zoom - from) < 0.01;
      if (!smooth || (km > FAR_KM && from > 9.5 && zoom > 9.5)) m.setView(centre, zoom, { animate: false });
      else if (same && km * 1000 * (this._view().k * 0.0071) < Math.max(this.width, this.height)) m.panTo(centre, { animate: true, duration: 0.5, easeLinearity: 0.2 });
      else m.flyTo(centre, zoom, { duration: Math.min(1.5, 0.7 + Math.abs(zoom - from) * 0.14 + Math.min(0.4, km / 150)) });
    }

    setView(center: [number, number], zoom: number, options: { animate?: boolean } = {}) {
      this._look([Number(center[0]), Number(center[1])], Number(zoom), Boolean(options.animate));
      return this;
    }

    /** Leaflet ignores setView while a zoom is still animating, and starts that animation a frame late; settle both. */
    _finishZoom() {
      const m = this.lmap;
      if (this._zoomWaiting) this._zoomCancelled = true;
      this._zoomWaiting = false;
      if (m._animatingZoom) m._onZoomTransitionEnd();
    }

    zoomIn() {
      this._zoomAroundFree(1);
    }

    zoomOut() {
      this._zoomAroundFree(-1);
    }

    /** The buttons keep the middle of the free part in place, not the middle of the window behind the panels. */
    _zoomAroundFree(steps: number) {
      const free = this._free();
      const zoom = Math.max(this.options.minZoom, Math.min(this.options.maxZoom, Math.round((this.lmap.getZoom() + steps) * 4) / 4));
      this.lmap.setZoomAround(L.point(free.x, free.y), zoom, { animate: !this.still });
    }

    panBy(dx: number, dy: number) {
      this.lmap.panBy([dx, dy], { animate: !this.still });
    }

    setDoubleClickZoom(enabled: boolean) {
      super.setDoubleClickZoom(enabled);
      if (enabled) this.lmap.doubleClickZoom.enable();
      else this.lmap.doubleClickZoom.disable();
    }

    setBasemap(data: any) {
      super.setBasemap(data);
      if (this.basemap) this._buildCountryShape();
    }

    // ------------------------------------------------------------ the street chart ends at the border

    /** Plain cover over everything that is not Bangladesh or the Bay of Bengal. */
    _coverNeighbours(ctx: CanvasRenderingContext2D) {
      if (!this.countryShape) return;
      ctx.fillStyle = CHART.outside;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.globalCompositeOperation = 'destination-out';
      if (this.zoom <= SHAPE_ZOOM + 0.5) {
        const scale = 2 ** (this.zoom - SHAPE_ZOOM);
        const [x, y] = this.lngLatToPixel(SHAPE_CORNER[1], SHAPE_CORNER[0]);
        // only the part in view, clipped to the picture: scaling all of it is slow
        const left = Math.max(0, -x / scale);
        const top = Math.max(0, -y / scale);
        const wide = Math.min(this.countryShape.width, (this.width - x) / scale) - left;
        const high = Math.min(this.countryShape.height, (this.height - y) / scale) - top;
        if (wide > 0 && high > 0) {
          ctx.drawImage(this.countryShape, left, top, wide, high, x + left * scale, y + top * scale, wide * scale, high * scale);
        }
      } else {
        // closer in the picture would be blurry, and only a few upazilas are in view
        const metresPerPixel = (156543 * Math.cos((this.center[0] * Math.PI) / 180)) / 2 ** this.zoom;
        const [w, s, e, n] = this._viewBbox();
        const pad = 0.005;
        this._drawCountry(ctx, Math.max(3, GAP_METRES / metresPerPixel), (lng: number, lat: number) => this.lngLatToPixel(lng, lat),
          [w - pad, s - pad, e + pad, n + pad]);
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    /** Fill the upazila shapes and the bay; the thick line closes the gaps between the shapes. */
    _drawCountry(ctx: CanvasRenderingContext2D, lineWidth: number, toPixel: (lng: number, lat: number) => number[], view?: number[]) {
      const ring = (points: number[][]) => {
        ctx.beginPath();
        points.forEach(([lng, lat], i) => {
          const [x, y] = toPixel(lng, lat);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.closePath();
        ctx.fill();
      };
      ctx.save();
      ctx.fillStyle = ctx.strokeStyle = '#000';
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      const [seaX, seaY] = toPixel(BAY_FADE.lng, BAY_FADE.lat);
      const [, seaEnd] = toPixel(BAY_FADE.lng, BAY_FADE.lat - BAY_FADE.reach);
      const fade = ctx.createRadialGradient(seaX, seaY, (seaEnd - seaY) * 0.3, seaX, seaY, seaEnd - seaY);
      fade.addColorStop(0, '#000');
      fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = fade;
      ring(BAY_OF_BENGAL);
      ctx.fillStyle = '#000';
      ring(INLAND);
      for (const region of this.basemap?.regions || []) {
        if (view && !this._bboxIntersects(region._bbox, view)) continue;
        const g = region.geometry;
        for (const polygon of g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]) {
          ring(polygon[0]);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    /** The country as one solid picture for the zoomed-out view; drawing every shape each frame is too slow. */
    _buildCountryShape() {
      const m: L.Map = this.lmap;
      const corner = m.project(SHAPE_CORNER, SHAPE_ZOOM);
      const size = m.project([18, 94.6], SHAPE_ZOOM).subtract(corner);
      const shape = document.createElement('canvas');
      shape.width = Math.ceil(size.x);
      shape.height = Math.ceil(size.y);
      this._drawCountry(shape.getContext('2d')!, 3, (lng, lat) => {
        const q = m.project([lat, lng], SHAPE_ZOOM).subtract(corner);
        return [q.x, q.y];
      });
      this.countryShape = shape;
    }

    /** The background pictures as they lie on the screen now, for the saved picture. */
    groundPictures(): Array<HTMLCanvasElement | HTMLImageElement> {
      return ['tilePane', 'rivers', 'observed', 'roads'].flatMap((name) => [...(this.lmap.getPane(name)?.querySelectorAll('canvas, img') || [])] as HTMLCanvasElement[]);
    }
  }
  return LeafletBangladeshMap as unknown as new (...args: any[]) => any;
}
