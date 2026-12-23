import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { namedFlavor } from '@protomaps/basemaps';
import { PMTiles } from 'pmtiles';
import { labelRules, leafletLayer, paintRules } from 'protomaps-leaflet';
import type { CanalWatchMapInstance } from '../../types/canalwatch';

export const STREET_MAP_URL = '/api/v1/reference/basemap/bangladesh.pmtiles';
export const RIVERS_URL = '/api/v1/reference/basemap/rivers.pmtiles';
const RIVERS_ZOOMS = [9, 13]; // farther out the street map's own rivers read better; closer in, the finest tiles are enlarged
const STREET_CREDIT = '© OpenStreetMap contributors (ODbL) · Protomaps';
const RIVERS_CREDIT = ' · Rivers: modified Copernicus Sentinel data';
const LIMITS: [[number, number], [number, number]] = [[18.5, 86.0], [28.5, 94.5]];

// The stock water colour is a bright cyan that looks like our "new water" marking, so ours is a quiet blue-grey.
const COLOURS = { ...namedFlavor('light'), water: '#bdd7e0', background: '#bdd7e0', city_label: '#33443c', subplace_label: '#5f6f67' };

const OUTSIDE_COLOUR = '#f1f3f0';
const GAP_METRES = 400;
const SHAPE_ZOOM = 8;
const SHAPE_CORNER: [number, number] = [26.8, 85.8];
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
const BAY_FADE = [88.0, 89.0]; // the sea fades out to the west between these longitudes

type MapClass = new (container: string | HTMLElement, options?: Record<string, any>) => CanalWatchMapInstance;

/** True when the server has this map file and can serve parts of it. */
async function mapFileAvailable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-6' } });
    if (res.status !== 206) {
      await res.body?.cancel();
      return false;
    }
    return (await res.text()) === 'PMTiles';
  } catch {
    return false;
  }
}

/** Rivers as satellites saw them last dry season (scripts/build_river_map.py), over the street map's older rivers. */
class RiverLayer extends L.GridLayer {
  file = new PMTiles(RIVERS_URL);

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const img = document.createElement('img');
    img.alt = '';
    this.file.getZxy(coords.z, coords.x, coords.y).then(
      (tile) => {
        if (!tile) {
          done(undefined, img); // no river here
          return;
        }
        const url = URL.createObjectURL(new Blob([tile.data], { type: 'image/png' }));
        img.onload = img.onerror = () => {
          URL.revokeObjectURL(url);
          done(undefined, img);
        };
        img.src = url;
      },
      (err) => done(err, img),
    );
    return img;
  }
}

/**
 * The same map as /bangladesh-map.js to the rest of the app, but Leaflet does the moving, zooming, touch gestures and
 * street background. The classic engine still draws our data layers, pins and popups on a see-through canvas above it,
 * and its own background when the street map file is missing.
 */
export function createLeafletMap(Classic: MapClass): MapClass {
  const Base = Classic as unknown as new (...args: any[]) => any;

  // No field initialisers here: Base's constructor already calls the methods below, and an initialiser would run after
  // it and wipe what they set.
  class LeafletBangladeshMap extends Base {
    _setupDOM() {
      super._setupDOM();
      const host = document.createElement('div');
      host.className = 'cw-leaflet-host';
      this.container.insertBefore(host, this.canvas);
      this.container.classList.add('cw-map-leaflet');
      this.street = false;
      this.lmap = L.map(host, {
        center: this.center,
        zoom: this.zoom,
        minZoom: this.options.minZoom,
        maxZoom: this.options.maxZoom,
        maxBounds: LIMITS,
        maxBoundsViscosity: 0.8,
        zoomSnap: 0.25,
        zoomDelta: 1,
        wheelPxPerZoomLevel: 90,
        zoomControl: false,
        attributionControl: false,
        keyboard: false, // the canvas above handles keys, as before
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
      // street map, then rivers, then the river of the open check, then roads, so bridges stay on top
      [['rivers', '205'], ['observed', '210'], ['roads', '220']].forEach(([name, z]) => {
        const pane = lmap.createPane(name);
        pane.style.zIndex = z;
        pane.style.pointerEvents = 'none';
      });
      void Promise.all([STREET_MAP_URL, RIVERS_URL].map(mapFileAvailable)).then(([streets, rivers]) => {
        this.rivers = rivers;
        if (streets) this._showStreetMap();
      });
    }

    _syncCamera() {
      const c = this.lmap.getCenter();
      this.center = [c.lat, c.lng];
      this.zoom = this.lmap.getZoom();
    }

    _showStreetMap() {
      const onTop = (rule: { dataLayer: string }) => rule.dataLayer === 'roads' || rule.dataLayer === 'buildings';
      const paint = paintRules(COLOURS);
      // place names come from our own Bangladesh list, so none are cut off at the border
      const labels = labelRules(COLOURS, this.language).filter((rule) => rule.dataLayer !== 'places');
      const common = { url: STREET_MAP_URL, maxDataZoom: 14, noWrap: true };
      const next = [
        leafletLayer({
          ...common,
          paintRules: paint.filter((rule) => !onTop(rule)),
          labelRules: labels.filter((rule) => !onTop(rule)),
          backgroundColor: COLOURS.background,
        }),
        leafletLayer({ ...common, paintRules: paint.filter(onTop), labelRules: labels.filter(onTop), pane: 'roads' }),
      ] as unknown as L.Layer[];
      if (this.rivers && !this.riverLayer) {
        this.riverLayer = new RiverLayer({ pane: 'rivers', noWrap: true, minZoom: RIVERS_ZOOMS[0], maxNativeZoom: RIVERS_ZOOMS[1], maxZoom: this.options.maxZoom });
        this.riverLayer.addTo(this.lmap);
      }
      this.streetLayers?.forEach((layer: L.Layer) => layer.remove());
      this.streetLayers = next;
      next.forEach((layer) => layer.addTo(this.lmap));
      this.street = true;
      this._showCredit();
      this.scheduleRender();
    }

    _showCredit() {
      this.attrEl.textContent = STREET_CREDIT + (this.rivers ? RIVERS_CREDIT : '');
    }

    /** Show the river as the satellite saw it in a saved check, over the street map's river and under its roads. */
    async setObservedWater(url: string | null) {
      const request = (this.waterRequest = {});
      this.waterLayer?.remove();
      this.waterLayer = null;
      if (this.waterPicture) URL.revokeObjectURL(this.waterPicture);
      this.waterPicture = null;
      if (!url) return;
      const res = await fetch(url).catch(() => null);
      const box = res?.ok ? (res.headers.get('X-Bounds') || '').split(',').map(Number) : [];
      if (!res || box.length !== 4 || !box.every(Number.isFinite)) return;
      const blob = await res.blob();
      if (this.waterRequest !== request) return; // another check was opened meanwhile
      this.waterPicture = URL.createObjectURL(blob);
      this.waterLayer = L.imageOverlay(this.waterPicture, [[box[1], box[0]], [box[3], box[2]]], { pane: 'observed', interactive: false });
      this.waterLayer.addTo(this.lmap);
    }

    _bindEvents() {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.container);
      const m: L.Map = this.lmap;
      m.on('movestart zoomstart', () => {
        this._isInteracting = true;
        this.tooltipEl.hidden = true;
      });
      m.on('move zoom', () => {
        this._syncCamera();
        this.render(); // same frame as the background, so data and streets move together
      });
      m.on('zoomanim', (e: any) => this._followZoom(e.center, e.zoom));
      m.on('moveend zoomend', () => {
        this._stopFollowing();
        this._isInteracting = false;
        this._syncCamera();
        this.render();
        this._scheduleViewportWaterwaysFetch();
      });
      m.on('click', (e: L.LeafletMouseEvent) => {
        this._handleClick(e.containerPoint.x, e.containerPoint.y, e.originalEvent);
      });
      m.on('mousemove', (e: L.LeafletMouseEvent) => {
        if (this._isInteracting) return;
        const { lat, lng } = e.latlng;
        this.coordsEl.textContent = `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;
        this._handleHover(e.containerPoint.x, e.containerPoint.y, lng, lat);
        m.getContainer().style.cursor = this.canvas.style.cursor;
      });
      m.on('mouseout', () => {
        this.tooltipEl.hidden = true;
        this.hoveredRegionIndex = -1;
        this.hoveredPilotId = null;
        this.scheduleRender();
      });
    }

    /** Leaflet animates zoom with a CSS transform; give our canvas the same one until the zoom ends. */
    _followZoom(center: L.LatLng, zoom: number) {
      const m: L.Map = this.lmap;
      const scale = m.getZoomScale(zoom, this.zoom);
      const half = L.point(this.width / 2, this.height / 2);
      const shift = m.project(center, this.zoom).subtract(m.project(L.latLng(this.center), this.zoom));
      const t = half.subtract(half.add(shift).multiplyBy(scale));
      this.canvas.classList.add('cw-map-zooming');
      this.canvas.style.transform = `translate(${t.x}px, ${t.y}px) scale(${scale})`;
    }

    _stopFollowing() {
      this.canvas.classList.remove('cw-map-zooming');
      this.canvas.style.transform = '';
    }

    resize() {
      super.resize();
      this.lmap.invalidateSize({ animate: false, pan: false });
      this._syncCamera();
    }

    setView(center: [number, number], zoom: number, options: { animate?: boolean } = {}) {
      this._finishZoom();
      this.lmap.stop();
      this.lmap.setView([Number(center[0]), Number(center[1])], Number(zoom), { animate: options.animate ? undefined : false }); // undefined: animate when the target is near
      return this;
    }

    /** Leaflet ignores setView while a zoom is still animating, and starts that animation a frame late; settle both. */
    _finishZoom() {
      const m = this.lmap;
      if (this._zoomWaiting) this._zoomCancelled = true;
      this._zoomWaiting = false;
      if (m._animatingZoom) m._onZoomTransitionEnd();
    }

    _animateTo(center: [number, number], zoom: number) {
      this.setView(center, zoom, { animate: true });
    }

    zoomIn() {
      this.lmap.zoomIn(1);
    }

    zoomOut() {
      this.lmap.zoomOut(1);
    }

    panBy(dx: number, dy: number) {
      this.lmap.panBy([dx, dy]);
    }

    setDoubleClickZoom(enabled: boolean) {
      super.setDoubleClickZoom(enabled);
      if (enabled) this.lmap.doubleClickZoom.enable();
      else this.lmap.doubleClickZoom.disable();
    }

    setLanguage(lang: 'en' | 'bn') {
      const before = this.language;
      super.setLanguage(lang);
      if (this.street && this.language !== before) this._showStreetMap();
    }

    setPlaceLabels(data: any) {
      super.setPlaceLabels(data);
      // "Ward No-12 (Part)" and the like crowd the street map; they stay in this.placeLabels for search
      this.shownLabels = this.placeLabels.filter((p: any) => !/^ward\b/i.test(p.name_en || ''));
      this.scheduleRender();
    }

    setBasemap(data: any) {
      super.setBasemap(data);
      if (this.basemap) this._buildCountryShape();
      if (this.street) this._showCredit();
    }

    /** Plain cover over everything that is not Bangladesh or the Bay of Bengal. */
    _coverNeighbours(ctx: CanvasRenderingContext2D) {
      if (!this.countryShape) return;
      ctx.fillStyle = OUTSIDE_COLOUR;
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
      const [fadeFrom, fadeY] = toPixel(BAY_FADE[0], 21);
      const [fadeTo] = toPixel(BAY_FADE[1], 21);
      const fade = ctx.createLinearGradient(fadeFrom, fadeY, fadeTo, fadeY);
      fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
      fade.addColorStop(1, '#000');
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

    render() {
      if (!this.ctx || !this.width || !this.height) return;
      if (!this.street) {
        super.render();
        return;
      }
      const ctx: CanvasRenderingContext2D = this.ctx;
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      this._coverNeighbours(ctx);
      const picked = this.basemap?.regions?.[this.highlightedRegionIndex];
      if (picked) {
        ctx.beginPath();
        this._drawGeometryPath(ctx, picked.geometry);
        ctx.fillStyle = 'rgba(148, 198, 134, 0.25)';
        ctx.fill('evenodd');
        ctx.strokeStyle = '#2d6349';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const view = this._viewBbox();
      this._renderGeoLayers(ctx, view);
      const all = this.placeLabels;
      this.placeLabels = this.shownLabels || all;
      this._renderPlaceLabels(ctx, view);
      this.placeLabels = all;
      this._renderDrawGroups(ctx);
      this._renderPilotPins(ctx);
      ctx.restore();
      this._updateScaleBar();
      this._positionPopup();
    }

    exportPNG(filename?: string, title?: string) {
      const own: HTMLCanvasElement = this.canvas;
      if (!this.street) {
        super.exportPNG(filename, title);
        return;
      }
      const sheet = document.createElement('canvas');
      sheet.width = own.width;
      sheet.height = own.height;
      const ctx = sheet.getContext('2d')!;
      const box = this.container.getBoundingClientRect();
      ctx.fillStyle = '#e2dfda';
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      const parts = ['tilePane', 'rivers', 'observed', 'roads'].flatMap((name) => [...(this.lmap.getPane(name)?.querySelectorAll('canvas, img') || [])]);
      parts.forEach((tile: HTMLCanvasElement | HTMLImageElement) => {
        const r = tile.getBoundingClientRect();
        ctx.drawImage(tile, (r.left - box.left) * this.dpr, (r.top - box.top) * this.dpr, r.width * this.dpr, r.height * this.dpr);
      });
      ctx.drawImage(own, 0, 0);
      this.canvas = sheet;
      try {
        super.exportPNG(filename, title);
      } finally {
        this.canvas = own;
      }
    }
  }
  return LeafletBangladeshMap as unknown as MapClass;
}
