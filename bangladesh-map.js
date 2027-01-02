/* CanalWatchAI self-rendered Bangladesh interactive vector map (zero Leaflet dependency). */
(() => {
  // OSM names are contributor-edited: escape them before they go into popup HTML (popups use innerHTML)
  function escapeMapHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const TILE_SIZE = 256;
  const MIN_ZOOM = 6.2;
  const MAX_ZOOM = 18;
  const BANGLADESH_BOUNDS = [[20.55, 88.0], [26.66, 92.72]];
  // Shifted Web Mercator origin at Bangladesh centroid so Path2D coordinates stay in Skia's float32 sweet spot at zoom 6..18
  const PATH_SCALE = 1024;
  const BD_ORIGIN_WORLD = (() => {
    const sinLat = Math.sin((23.75 * Math.PI) / 180);
    return [
      ((90.35 + 180) / 360) * TILE_SIZE,
      (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * TILE_SIZE
    ];
  })();

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lngLatToWorld(lng, lat) {
    const clampedLat = clamp(lat, -85.05112878, 85.05112878);
    const sinLat = Math.sin((clampedLat * Math.PI) / 180);
    const x = ((lng + 180) / 360) * TILE_SIZE;
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * TILE_SIZE;
    return [x, y];
  }

  function lngLatToLocalPathX(lng) {
    return (((lng + 180) / 360) * TILE_SIZE - BD_ORIGIN_WORLD[0]) * PATH_SCALE;
  }

  function lngLatToLocalPathY(lat) {
    const clampedLat = clamp(lat, -85.05112878, 85.05112878);
    const sinLat = Math.sin((clampedLat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * TILE_SIZE;
    return (y - BD_ORIGIN_WORLD[1]) * PATH_SCALE;
  }

  function addRingToPath2D(path, ring, desiredSign) {
    if (!ring || ring.length < 3) return;
    const n = ring.length;
    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      xs[i] = lngLatToLocalPathX(ring[i][0]);
      ys[i] = lngLatToLocalPathY(ring[i][1]);
    }
    let reverse = false;
    if (desiredSign !== 0) {
      let area2 = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        area2 += xs[j] * ys[i] - xs[i] * ys[j];
      }
      if ((desiredSign > 0 && area2 < 0) || (desiredSign < 0 && area2 > 0)) {
        reverse = true;
      }
    }
    if (!reverse) {
      path.moveTo(xs[0], ys[0]);
      for (let i = 1; i < n; i += 1) path.lineTo(xs[i], ys[i]);
    } else {
      path.moveTo(xs[n - 1], ys[n - 1]);
      for (let i = n - 2; i >= 0; i -= 1) path.lineTo(xs[i], ys[i]);
    }
    path.closePath();
  }

  function addGeometryToPath2D(path, geometry, orientPolygons = false) {
    if (!geometry || !geometry.coordinates) return;
    const type = geometry.type;
    const coords = geometry.coordinates;
    if (type === 'Polygon') {
      for (let r = 0; r < coords.length; r += 1) {
        addRingToPath2D(path, coords[r], orientPolygons ? (r === 0 ? 1 : -1) : 0);
      }
    } else if (type === 'MultiPolygon') {
      for (let p = 0; p < coords.length; p += 1) {
        const poly = coords[p];
        for (let r = 0; r < poly.length; r += 1) {
          addRingToPath2D(path, poly[r], orientPolygons ? (r === 0 ? 1 : -1) : 0);
        }
      }
    } else if (type === 'LineString') {
      if (coords.length < 2) return;
      path.moveTo(lngLatToLocalPathX(coords[0][0]), lngLatToLocalPathY(coords[0][1]));
      for (let i = 1; i < coords.length; i += 1) {
        path.lineTo(lngLatToLocalPathX(coords[i][0]), lngLatToLocalPathY(coords[i][1]));
      }
    } else if (type === 'MultiLineString') {
      for (let l = 0; l < coords.length; l += 1) {
        const line = coords[l];
        if (!line || line.length < 2) continue;
        path.moveTo(lngLatToLocalPathX(line[0][0]), lngLatToLocalPathY(line[0][1]));
        for (let i = 1; i < line.length; i += 1) {
          path.lineTo(lngLatToLocalPathX(line[i][0]), lngLatToLocalPathY(line[i][1]));
        }
      }
    }
  }

  function worldToLngLat(x, y) {
    const lng = (x / TILE_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * y) / TILE_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return [lng, lat];
  }

  function pointInRing(px, py, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0];
      const yi = ring[i][1];
      const xj = ring[j][0];
      const yj = ring[j][1];
      const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInPolygonCoords(px, py, rings) {
    if (!rings || !rings.length || !pointInRing(px, py, rings[0])) return false;
    for (let i = 1; i < rings.length; i += 1) {
      if (pointInRing(px, py, rings[i])) return false;
    }
    return true;
  }

  function distToSegmentSq(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
    const projX = x1 + t * dx;
    const projY = y1 + t * dy;
    return (px - projX) * (px - projX) + (py - projY) * (py - projY);
  }

  function computeFeatureBbox(geometry) {
    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    const visit = coords => {
      if (!Array.isArray(coords) || !coords.length) return;
      if (typeof coords[0] === 'number') {
        const lng = coords[0];
        const lat = coords[1];
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        return;
      }
      for (let i = 0; i < coords.length; i += 1) visit(coords[i]);
    };
    if (geometry && geometry.coordinates) visit(geometry.coordinates);
    if (!Number.isFinite(minLng)) return null;
    return [minLng, minLat, maxLng, maxLat];
  }

  function parseDash(dashArray) {
    if (!dashArray) return [];
    if (Array.isArray(dashArray)) return dashArray.map(Number).filter(Number.isFinite);
    return String(dashArray).split(/[\s,]+/).map(Number).filter(Number.isFinite);
  }

  function niceScaleLength(meters) {
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000];
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      if (meters >= steps[i]) return steps[i];
    }
    return steps[0];
  }

  class CanalWatchMap {
    constructor(containerOrId, options = {}) {
      this.container = typeof containerOrId === 'string'
        ? document.getElementById(containerOrId)
        : containerOrId;
      if (!this.container) throw new Error('Map container element was not found.');

      this.options = {
        center: options.center || [23.85, 90.35],
        zoom: options.zoom || 7.1,
        minZoom: options.minZoom || MIN_ZOOM,
        maxZoom: options.maxZoom || MAX_ZOOM,
        showBasemap: options.showBasemap !== false,
        showNationalRivers: options.showNationalRivers !== false,
        showNationalCanals: options.showNationalCanals !== false,
        onPilotSelect: options.onPilotSelect || null
      };

      this.center = [...this.options.center]; // [lat, lng]
      this.zoom = this.options.zoom;
      this.doubleClickZoomEnabled = true;
      this.layers = new Map();
      this.drawGroups = new Map();
      this.basemap = null;
      this.language = 'en';
      this.placeLabels = [];
      this.pilots = [];
      this.activePilotId = null;
      this.hoveredRegionIndex = -1;
      this.highlightedRegionIndex = -1;
      this.hoveredPilotId = null;
      this.hoveredHit = null;
      this.popupState = null;
      this.clickListeners = new Set();
      this.animFrame = null;
      this.needsRender = true;
      this.isDragging = false;
      this.dragMoved = false;
      this.dragStart = null;
      this.touchState = null;
      this.showNationalRivers = this.options.showNationalRivers;
      this.showNationalCanals = this.options.showNationalCanals;
      this.viewportWaterways = { polys: [], lines: [], paths: null, bbox: null, zoom: 0, seq: 0 };
      this._viewportFetchTimer = null;
      this._viewportFetchSeq = 0;
      this._viewportFetchController = null;
      this._baseCanvas = document.createElement('canvas');
      this._baseCtx = this._baseCanvas.getContext('2d');
      this._baseCache = null;
      this._baseCacheDirty = true;
      this._isInteracting = false;
      this._settleTimer = null;
      this._projLat = NaN;
      this._projLng = NaN;
      this._projZoom = NaN;
      this._frameScale = 1;
      this._frameCenterWorld = [0, 0];

      this._setupDOM();
      this._bindEvents();
      this.resize();
      this.render();
    }

    _setupDOM() {
      this.container.classList.add('cw-map-root');
      this.container.innerHTML = '';

      this.canvas = document.createElement('canvas');
      this.canvas.className = 'cw-map-canvas';
      // Keyboard use: Tab to the map, arrows move it, + / - zoom, 0 shows all of Bangladesh
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('role', 'application');
      this.canvas.setAttribute('aria-roledescription', 'map');
      this.canvas.setAttribute('aria-label', 'Map. Use arrow keys to move, plus and minus to zoom, 0 to show all of Bangladesh.');
      this.canvas.addEventListener('keydown', event => this._onKeyDown(event));
      this.container.appendChild(this.canvas);
      this.ctx = this.canvas.getContext('2d');

      this.tooltipEl = document.createElement('div');
      this.tooltipEl.className = 'cw-map-tooltip';
      this.tooltipEl.hidden = true;
      this.container.appendChild(this.tooltipEl);

      this.popupEl = document.createElement('div');
      this.popupEl.className = 'cw-map-popup';
      this.popupEl.hidden = true;
      this.popupEl.innerHTML = '<button type="button" class="cw-map-popup-close" aria-label="Close popup">×</button><div class="cw-map-popup-body"></div>';
      this.popupBodyEl = this.popupEl.querySelector('.cw-map-popup-body');
      this.popupEl.querySelector('.cw-map-popup-close').addEventListener('click', event => {
        event.stopPropagation();
        this.closePopup();
      });
      this.popupEl.addEventListener('pointerdown', event => event.stopPropagation());
      this.popupEl.addEventListener('wheel', event => event.stopPropagation());
      this.container.appendChild(this.popupEl);

      this.hudEl = document.createElement('div');
      this.hudEl.className = 'cw-map-hud';
      this.hudEl.innerHTML = `
        <div class="cw-map-scale">
          <span class="cw-map-scale-bar"></span>
          <span class="cw-map-scale-text"></span>
        </div>
        <div class="cw-map-coords"></div>
      `;
      this.scaleBarEl = this.hudEl.querySelector('.cw-map-scale-bar');
      this.scaleTextEl = this.hudEl.querySelector('.cw-map-scale-text');
      this.coordsEl = this.hudEl.querySelector('.cw-map-coords');
      this.container.appendChild(this.hudEl);

      this.northEl = document.createElement('div');
      this.northEl.className = 'cw-map-north';
      this.northEl.setAttribute('aria-hidden', 'true');
      this.northEl.innerHTML = '<span>N</span><svg viewBox="0 0 16 18"><path d="M8 1 3 15l5-3 5 3z"/></svg>';
      this.container.appendChild(this.northEl);

      this.attrEl = document.createElement('div');
      this.attrEl.className = 'cw-map-attribution';
      this.attrEl.textContent = 'Self-rendered Bangladesh vector map · geoBoundaries · © OpenStreetMap contributors';
      this.container.appendChild(this.attrEl);
    }

    _bindEvents() {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.container);

      this.canvas.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        this._stopAnimation();  // the user's own move wins over a running animation
        this.isDragging = true;
        this.dragMoved = false;
        this.dragStart = {
          x: event.clientX,
          y: event.clientY,
          centerWorld: lngLatToWorld(this.center[1], this.center[0])
        };
        this.canvas.setPointerCapture(event.pointerId);
        this.container.classList.add('cw-map-dragging');
      });

      this.canvas.addEventListener('pointermove', event => {
        const rect = this.canvas.getBoundingClientRect();
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;

        if (this.isDragging && this.dragStart) {
          const dx = event.clientX - this.dragStart.x;
          const dy = event.clientY - this.dragStart.y;
          if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
          this._isInteracting = true;
          const scale = Math.pow(2, this.zoom);
          const nextWorldX = this.dragStart.centerWorld[0] - dx / scale;
          const nextWorldY = this.dragStart.centerWorld[1] - dy / scale;
          const [lng, lat] = worldToLngLat(nextWorldX, nextWorldY);
          this.center = [clamp(lat, 18.5, 28.5), clamp(lng, 86.0, 94.5)];
          this.scheduleRender();
          return;
        }

        const [lng, lat] = this.pixelToLngLat(px, py);
        this.coordsEl.textContent = `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;
        this._handleHover(px, py, lng, lat);
      });

      const endDrag = event => {
        if (!this.isDragging) return;
        const wasMoved = this.dragMoved;
        this.isDragging = false;
        this._isInteracting = false;
        this.dragStart = null;
        this.container.classList.remove('cw-map-dragging');
        if (this.canvas.hasPointerCapture(event.pointerId)) {
          this.canvas.releasePointerCapture(event.pointerId);
        }
        if (wasMoved) {
          this._scheduleViewportWaterwaysFetch();
          this._scheduleCrispRedraw(0);
        } else {
          const rect = this.canvas.getBoundingClientRect();
          const px = event.clientX - rect.left;
          const py = event.clientY - rect.top;
          this._handleClick(px, py, event);
        }
      };

      this.canvas.addEventListener('pointerup', endDrag);
      this.canvas.addEventListener('pointercancel', endDrag);
      this.canvas.addEventListener('pointerleave', () => {
        this.tooltipEl.hidden = true;
        if (this.hoveredRegionIndex !== -1 || this.hoveredPilotId !== null) {
          this.hoveredRegionIndex = -1;
          this.hoveredPilotId = null;
          this.scheduleRender();
        }
      });

      this.canvas.addEventListener('wheel', event => {
        event.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        const delta = event.deltaY < 0 ? 0.45 : -0.45;
        this._stopAnimation();
        this._isInteracting = true;
        this.zoomAt(px, py, this.zoom + delta);
        this._scheduleCrispRedraw(95);
      }, { passive: false });

      this.canvas.addEventListener('dblclick', event => {
        if (!this.doubleClickZoomEnabled) return;
        const rect = this.canvas.getBoundingClientRect();
        this.zoomAt(event.clientX - rect.left, event.clientY - rect.top, this.zoom + 1);
      });
    }

    getContainer() {
      return this.container;
    }

    resize() {
      const rect = this.container.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this._baseCacheDirty = true;
      this.scheduleRender();
    }

    _scheduleCrispRedraw(delayMs = 90) {
      if (this._settleTimer) clearTimeout(this._settleTimer);
      if (delayMs <= 0) {
        this._settleTimer = null;
        this._isInteracting = false;
        this.scheduleRender();
        return;
      }
      this._settleTimer = setTimeout(() => {
        this._settleTimer = null;
        this._isInteracting = false;
        this._scheduleViewportWaterwaysFetch();
        this.scheduleRender();
      }, delayMs);
    }

    _syncProjection() {
      if (
        this._projLat !== this.center[0] ||
        this._projLng !== this.center[1] ||
        this._projZoom !== this.zoom
      ) {
        this._projLat = this.center[0];
        this._projLng = this.center[1];
        this._projZoom = this.zoom;
        this._frameScale = Math.pow(2, this.zoom);
        this._frameCenterWorld = lngLatToWorld(this.center[1], this.center[0]);
      }
    }

    invalidateSize() {
      this.resize();
    }

    setDoubleClickZoom(enabled) {
      this.doubleClickZoomEnabled = Boolean(enabled);
    }

    /** Keyboard alternative to clicking: send a map click at the centre of the view (the crosshair). */
    pickCenter() {
      const payload = { latlng: { lat: this.center[0], lng: this.center[1] }, keyboard: true };
      this.clickListeners.forEach(handler => handler(payload));
      return payload.latlng;
    }

    on(eventName, handler) {
      if (eventName === 'click' && typeof handler === 'function') {
        this.clickListeners.add(handler);
      }
      return this;
    }

    off(eventName, handler) {
      if (eventName === 'click' && typeof handler === 'function') {
        this.clickListeners.delete(handler);
      }
      return this;
    }

    lngLatToPixel(lng, lat) {
      this._syncProjection();
      const clampedLat = clamp(lat, -85.05112878, 85.05112878);
      const sinLat = Math.sin((clampedLat * Math.PI) / 180);
      const wx = ((lng + 180) / 360) * TILE_SIZE;
      const wy = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * TILE_SIZE;
      return [
        (wx - this._frameCenterWorld[0]) * this._frameScale + this.width * 0.5,
        (wy - this._frameCenterWorld[1]) * this._frameScale + this.height * 0.5
      ];
    }

    pixelToLngLat(px, py) {
      this._syncProjection();
      const worldX = this._frameCenterWorld[0] + (px - this.width * 0.5) / this._frameScale;
      const worldY = this._frameCenterWorld[1] + (py - this.height * 0.5) / this._frameScale;
      return worldToLngLat(worldX, worldY);
    }

    setView(center, zoom, options = {}) {
      const targetCenter = [Number(center[0]), Number(center[1])];
      const targetZoom = clamp(Number(zoom), this.options.minZoom, this.options.maxZoom);
      if (options.animate) {
        this._animateTo(targetCenter, targetZoom, 320);
      } else {
        this._stopAnimation();
        this.center = targetCenter;
        this.zoom = targetZoom;
        this.scheduleRender();
      }
      return this;
    }

    fitBounds(bounds, options = {}) {
      if (!Array.isArray(bounds) || bounds.length !== 2) return this;
      const [[south, west], [north, east]] = bounds;
      const padding = options.padding ?? 28;
      const maxZoom = options.maxZoom ?? this.options.maxZoom;
      const sw = lngLatToWorld(west, south);
      const ne = lngLatToWorld(east, north);
      const dx = Math.max(1e-6, Math.abs(ne[0] - sw[0]));
      const dy = Math.max(1e-6, Math.abs(sw[1] - ne[1]));
      const availW = Math.max(40, this.width - padding * 2);
      const availH = Math.max(40, this.height - padding * 2);
      const scale = Math.min(availW / dx, availH / dy);
      const zoom = clamp(Math.log2(scale), this.options.minZoom, maxZoom);
      const centerWorldX = (sw[0] + ne[0]) / 2;
      const centerWorldY = (sw[1] + ne[1]) / 2;
      const [lng, lat] = worldToLngLat(centerWorldX, centerWorldY);
      return this.setView([lat, lng], zoom, { animate: Boolean(options.animate) });
    }

    fitBangladesh(animate = true) {
      this.closePopup();
      this.highlightedRegionIndex = -1;
      return this.fitBounds(BANGLADESH_BOUNDS, { padding: 20, maxZoom: 7.5, animate });
    }

    _waterText(p, size) {
      // name, other name, kind and size of a mapped river, canal or water body, in the page language
      const bn = this.language === 'bn';
      const kinds = { river: 'নদী', canal: 'খাল', stream: 'ছড়া', drain: 'নালা', ditch: 'নালা', water: 'জলাশয়', waterbody: 'জলাশয়', wetland: 'জলাভূমি',
        pond: 'পুকুর', lake: 'হ্রদ', oxbow: 'বাঁওড়', reservoir: 'জলাধার', riverbank: 'নদী', tidal_channel: 'জোয়ার-ভাটার খাল', dock: 'ডক', basin: 'জলাধার' };
      const raw = String(p.w || 'waterway');
      const kind = bn ? (kinds[raw] || 'জলপথ') : raw.replaceAll('_', ' ');
      const title = (bn ? (p.bn || p.n) : (p.n || p.bn)) || kind;
      const sub = !bn && p.bn && p.n && p.bn !== p.n ? ` (${p.bn})` : '';
      let length = size ? ` · ${Number(size[0]).toFixed(2)} ${size[1]}` : '';
      if (bn) length = length.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]).replace('km²', 'বর্গকিমি').replace('km', 'কিমি');
      return {
        tooltip: `${title}${sub} · ${kind}`,
        popup: `<strong>${escapeMapHTML(title)}${escapeMapHTML(sub)}</strong><br>OSM ${escapeMapHTML(kind)}${length}<br><small>© OpenStreetMap contributors (ODbL)</small>`,
      };
    }

    _upazilaName(index) {
      // boundaries carry English names only: use the Bangla label of the same name nearest to the boundary's centre
      const { n, c } = this.basemap?.regions?.[index]?.properties || {};
      if (!n || this.language !== 'bn' || !Array.isArray(c)) return n || '';
      let best = null; let least = 0.3;
      for (const p of this.placeLabels || []) {
        if (p.kind !== 'upazila' || p.name_en !== n || !p.name_bn) continue;
        const d = Math.hypot(p.lon - c[0], p.lat - c[1]);
        if (d < least) { least = d; best = p.name_bn; }
      }
      return best || n;
    }

    searchRegions(query, limit = 8) {
      // English and Bangla search over checked places, rivers, place labels and upazila boundaries.
      const norm = (v) => String(v || '').normalize('NFC').toLowerCase().replace(/[\u200c\u200d]/g, '').replace(/\s+/g, ' ').trim();
      const q = norm(query);
      if (!q) return [];
      const bn = this.language === 'bn';
      const kindName = {
        pilot: bn ? 'সংরক্ষিত পর্যবেক্ষণ আছে' : 'Has saved satellite checks',
        river: bn ? 'নদী' : 'River', division: bn ? 'বিভাগ' : 'Division', district: bn ? 'জেলা' : 'District',
        upazila: bn ? 'উপজেলা' : 'Upazila', city: bn ? 'শহর' : 'City', town: bn ? 'শহর' : 'Town',
        union: bn ? 'ইউনিয়ন' : 'Union', adm3: bn ? 'উপজেলা / থানা' : 'Upazila / Thana',
      };
      const rank = { pilot: 0, river: 1, division: 2, district: 3, city: 4, upazila: 5, adm3: 6, town: 7, union: 8 };
      const score = (names) => {
        let best = 9;
        for (const n of names) {
          const t = norm(n);
          if (!t) continue;
          if (t === q) best = Math.min(best, 0);
          else if (t.startsWith(q)) best = Math.min(best, 1);
          else if (t.includes(q)) best = Math.min(best, 2);
        }
        return best;
      };
      const results = [];
      const seen = new Set();
      const add = (item, s) => {
        const key = `${item.kind}|${norm(item.name)}|${Math.round((item.center?.[0] || 0) * 50)}|${Math.round((item.center?.[1] || 0) * 50)}`;
        if (seen.has(key)) return;
        seen.add(key);
        results.push({ ...item, _s: s });
      };
      // Bangla query -> English names of matching places, so Bangla also finds checked places
      const enAlias = new Set();
      for (const p of this.placeLabels || []) {
        if (p.name_bn && norm(p.name_bn).includes(q) && p.name_en) enAlias.add(norm(p.name_en));
      }
      for (const pilot of this.pilots) {
        const label = String(pilot.label || pilot.id);
        const names = [label, pilot.district, pilot.upazila, pilot.label_bn, pilot.label_en];
        let s = score(names);
        if (s > 2) for (const a of enAlias) if (norm(pilot.label_en || label).includes(a) || norm(pilot.district).includes(a)) { s = 2; break; }
        if (s <= 2) {
          add({ kind: 'pilot', id: pilot.id, name: label, subtitle: `${pilot.district || ''} · ${kindName.pilot}`, center: Array.isArray(pilot.center) ? [pilot.center[1], pilot.center[0]] : undefined, pilot }, s);
        }
      }
      for (const l of this.basemap?.labels || []) {
        if (l.kind !== 'river') continue;
        const s = score([l.name, l.name_bn]);
        if (s <= 2) add({ kind: 'river', name: bn ? (l.name_bn || l.name) : l.name, subtitle: kindName.river, center: [l.lon, l.lat] }, s);
      }
      for (const p of this.placeLabels || []) {
        if (!(p.kind in rank) || p.kind === 'pilot') continue;
        const s = score([p.name_en, p.name_bn]);
        if (s > 2) continue;
        add({ kind: p.kind, name: bn ? (p.name_bn || p.name_en) : (p.name_en || p.name_bn), subtitle: kindName[p.kind] || p.kind, center: [p.lon, p.lat] }, s);
      }
      const regions = this.basemap?.regions || [];
      for (let i = 0; i < regions.length; i += 1) {
        const name = String(regions[i].properties?.n || '');
        const s = score([name]);
        if (s > 2) continue;
        add({ kind: 'adm3', index: i, name: this._upazilaName(i), subtitle: kindName.adm3, bbox: regions[i]._bbox, center: regions[i].properties?.c }, s);
      }
      results.sort((a, b) => ((a.kind === 'pilot' ? 0 : 1) - (b.kind === 'pilot' ? 0 : 1)) || (a._s - b._s) || ((rank[a.kind] ?? 9) - (rank[b.kind] ?? 9)) || String(a.name).localeCompare(String(b.name)));
      // nearest place with saved checks, so the page can offer it for a place without one
      const out = results.slice(0, limit).map((r) => {
        const item = { ...r };
        delete item._s;
        if (item.kind !== 'pilot' && Array.isArray(item.center)) {
          let best = null;
          for (const pilot of this.pilots) {
            if (!Array.isArray(pilot.center)) continue;
            const [plat, plon] = pilot.center; // pilots store [lat, lon]
            const dx = (plon - item.center[0]) * 111.32 * Math.cos((item.center[1] * Math.PI) / 180);
            const dy = (plat - item.center[1]) * 110.57;
            const km = Math.hypot(dx, dy);
            if (!best || km < best.km) best = { id: pilot.id, label: pilot.label || pilot.id, km: Math.round(km) };
          }
          item.nearestPilot = best;
        }
        return item;
      });
      return out;
    }

    focusRegionResult(item) {
      if (!item) return;
      this.closePopup();
      if (item.kind === 'pilot' && item.pilot) {
        this.highlightedRegionIndex = -1;
        if (typeof this.options.onPilotSelect === 'function') {
          this.options.onPilotSelect(item.pilot);
        } else if (Array.isArray(item.center)) {
          this.setView(item.pilot.center, Number(item.pilot.map_zoom) || 12, { animate: true });
        }
        return;
      }
      if (item.kind !== 'pilot' && item.kind !== 'adm3' && Array.isArray(item.center)) {
        const z = { river: 9.2, division: 8.4, district: 9.6, city: 11.6, upazila: 11, town: 12.4, union: 12.6 }[item.kind] || 11;
        this.highlightedRegionIndex = -1;
        this.setView([item.center[1], item.center[0]], z, { animate: true });
        this.scheduleRender();
        return;
      }
      if (item.kind === 'adm3' && Number.isInteger(item.index)) {
        this.highlightedRegionIndex = item.index;
        if (Array.isArray(item.bbox) && item.bbox.length === 4) {
          this.fitBounds([[item.bbox[1], item.bbox[0]], [item.bbox[3], item.bbox[2]]], { padding: 42, maxZoom: 11.2, animate: true });
        } else if (Array.isArray(item.center)) {
          this.setView([item.center[1], item.center[0]], 10.5, { animate: true });
        }
        this.scheduleRender();
      }
    }

    exportPNG(filename = 'canalwatchai-bangladesh-map.png', titleText = 'CanalWatchAI · Bangladesh Map') {
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = this.canvas.width;
      exportCanvas.height = this.canvas.height;
      const ctx = exportCanvas.getContext('2d');
      ctx.drawImage(this.canvas, 0, 0);

      const dpr = this.dpr || 1;
      ctx.save();
      ctx.scale(dpr, dpr);

      // Header badge
      ctx.fillStyle = 'rgba(255, 253, 247, 0.94)';
      ctx.strokeStyle = '#c5d1c3';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(12, 12, Math.min(this.width - 24, 420), 44, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#24392f';
      ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(titleText, 22, 30);
      ctx.fillStyle = '#627469';
      ctx.font = '500 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${this.center[0].toFixed(4)}°N, ${this.center[1].toFixed(4)}°E · Self-rendered vector map`, 22, 47);

      // Legend & attribution footer bar
      const footerH = 26;
      ctx.fillStyle = 'rgba(255, 253, 247, 0.9)';
      ctx.fillRect(0, this.height - footerH, this.width, footerH);
      ctx.strokeStyle = '#d3ddd1';
      ctx.beginPath();
      ctx.moveTo(0, this.height - footerH);
      ctx.lineTo(this.width, this.height - footerH);
      ctx.stroke();
      ctx.fillStyle = '#475b50';
      ctx.font = '500 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${this.scaleTextEl.textContent || ''}  |  ${this.attrEl.textContent || ''}`, 12, this.height - 9);
      ctx.restore();

      const link = document.createElement('a');
      link.download = filename;
      link.href = exportCanvas.toDataURL('image/png');
      link.click();
    }

    zoomAt(px, py, targetZoom) {
      const nextZoom = clamp(targetZoom, this.options.minZoom, this.options.maxZoom);
      if (Math.abs(nextZoom - this.zoom) < 0.001) return;
      const [lngBefore, latBefore] = this.pixelToLngLat(px, py);
      this.zoom = nextZoom;
      const [pxAfter, pyAfter] = this.lngLatToPixel(lngBefore, latBefore);
      const scale = Math.pow(2, this.zoom);
      const centerWorld = lngLatToWorld(this.center[1], this.center[0]);
      const [nextLng, nextLat] = worldToLngLat(
        centerWorld[0] + (pxAfter - px) / scale,
        centerWorld[1] + (pyAfter - py) / scale
      );
      this.center = [clamp(nextLat, 18.5, 28.5), clamp(nextLng, 86.0, 94.5)];
      this.scheduleRender();
    }

    panBy(dx, dy) {
      this._stopAnimation();
      const scale = Math.pow(2, this.zoom);
      const centerWorld = lngLatToWorld(this.center[1], this.center[0]);
      const [lng, lat] = worldToLngLat(centerWorld[0] + dx / scale, centerWorld[1] + dy / scale);
      this.center = [clamp(lat, 18.5, 28.5), clamp(lng, 86.0, 94.5)];
      this._isInteracting = true;
      this.scheduleRender();
      this._scheduleCrispRedraw(120);
    }

    _onKeyDown(event) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const step = event.shiftKey ? 240 : 90;
      const k = event.key;
      if (k === 'ArrowLeft') this.panBy(-step, 0);
      else if (k === 'ArrowRight') this.panBy(step, 0);
      else if (k === 'ArrowUp') this.panBy(0, -step);
      else if (k === 'ArrowDown') this.panBy(0, step);
      else if (k === '+' || k === '=') this.zoomIn();
      else if (k === '-' || k === '_') this.zoomOut();
      else if (k === '0' || k === 'Home') this.fitBangladesh(true);
      else if (k === 'Escape') this.closePopup();
      else if ((k === 'Enter' || k === ' ') && this.getContainer().classList.contains('cw-drawing-mode')) this.pickCenter();
      else return;
      event.preventDefault();
    }

    zoomIn() {
      this._animateTo(this.center, clamp(this.zoom + 1, this.options.minZoom, this.options.maxZoom), 180);
    }

    zoomOut() {
      this._animateTo(this.center, clamp(this.zoom - 1, this.options.minZoom, this.options.maxZoom), 180);
    }

    _stopAnimation() {
      if (this._viewAnim) {
        cancelAnimationFrame(this._viewAnim);
        this._viewAnim = null;
        // The cancelled animation can no longer end the "moving" state itself. Left on, the background is never
        // redrawn and place names stay hidden.
        this._isInteracting = false;
        this.scheduleRender();
      }
    }

    _animateTo(targetCenter, targetZoom, durationMs) {
      this._stopAnimation();
      const startCenter = [...this.center];
      const startZoom = this.zoom;
      const startTime = performance.now();
      this._isInteracting = true;
      const tick = now => {
        const t = clamp((now - startTime) / durationMs, 0, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        this.center = [
          startCenter[0] + (targetCenter[0] - startCenter[0]) * ease,
          startCenter[1] + (targetCenter[1] - startCenter[1]) * ease
        ];
        this.zoom = startZoom + (targetZoom - startZoom) * ease;
        if (t >= 1) {
          this._viewAnim = null;
          this._isInteracting = false;
          this._scheduleViewportWaterwaysFetch();
        }
        this.render();
        if (t < 1) {
          this._viewAnim = requestAnimationFrame(tick);
        }
      };
      this._viewAnim = requestAnimationFrame(tick);
    }

    setLanguage(lang) {
      this.popupEl?.querySelector('.cw-map-popup-close')?.setAttribute('aria-label', lang === 'bn' ? 'বন্ধ করুন' : 'Close popup');
      this.canvas?.setAttribute('aria-label', (lang === 'bn')
        ? 'মানচিত্র। সরাতে তীর চিহ্নের বোতাম, বড়-ছোট করতে প্লাস ও মাইনাস, পুরো বাংলাদেশ দেখতে ০ চাপুন।'
        : 'Map. Use arrow keys to move, plus and minus to zoom, 0 to show all of Bangladesh.');
      const next = lang === 'bn' ? 'bn' : 'en';
      if (this.language === next) return;
      this.language = next;
      if (this.popupState) this.closePopup(); // its text is in the old language
      if (this.width) this._updateScaleBar();
      this.scheduleRender();
    }

    setPlaceLabels(data) {
      const raw = Array.isArray(data) ? data : (data?.labels || []);
      this.placeLabels = raw
        .filter(item => item && Number.isFinite(item.lon) && Number.isFinite(item.lat) && (item.name_en || item.name_bn))
        .slice()
        .sort((a, b) => Number(b.rank || 0) - Number(a.rank || 0));
      this.scheduleRender();
    }

    setBasemap(data) {
      if (!data) return;
      const prepareList = features => (features || []).map(feature => ({
        ...feature,
        _bbox: computeFeatureBbox(feature.geometry)
      })).filter(f => f._bbox !== null);

      const regions = prepareList(data.regions?.features);
      const waterPolygons = prepareList(data.water_polygons?.features);
      const rivers = prepareList(data.rivers?.features);
      const osmRivers = prepareList(data.osm_rivers?.features);
      const canals = prepareList(data.canals?.features);

      // Compile GPU-ready Path2D batches ONCE in shifted Bangladesh Mercator space
      const regionsEvenPath = new Path2D();
      const regionsOddPath = new Path2D();
      for (let i = 0; i < regions.length; i += 1) {
        const single = new Path2D();
        addGeometryToPath2D(single, regions[i].geometry, false);
        regions[i]._path2d = single;
        addGeometryToPath2D(i % 2 === 0 ? regionsEvenPath : regionsOddPath, regions[i].geometry, false);
      }

      const waterWetlandPath = new Path2D();
      const waterCanalPath = new Path2D();
      const waterOpenPath = new Path2D();
      for (let i = 0; i < waterPolygons.length; i += 1) {
        const f = waterPolygons[i];
        const wt = f.properties?.w || 'riverbank';
        if (wt === 'wetland') addGeometryToPath2D(waterWetlandPath, f.geometry, true);
        else if (wt === 'canal_area') addGeometryToPath2D(waterCanalPath, f.geometry, true);
        else addGeometryToPath2D(waterOpenPath, f.geometry, true);
      }

      // Optional river buckets grouped by Strahler order (empty when OSM-only basemap is served)
      const riverBuckets = [
        { order: 3, width: 0.55, color: '#8ac3d2', path: new Path2D(), count: 0 },
        { order: 4, width: 0.85, color: '#69b0c3', path: new Path2D(), count: 0 },
        { order: 5, width: 1.15, color: '#489bb2', path: new Path2D(), count: 0 },
        { order: 6, width: 1.60, color: '#2d86a0', path: new Path2D(), count: 0 },
        { order: 7, width: 2.30, color: '#1d728d', path: new Path2D(), count: 0 },
        { order: 8, width: 3.20, color: '#1d728d', path: new Path2D(), count: 0 }
      ];
      for (let i = 0; i < rivers.length; i += 1) {
        const f = rivers[i];
        const o = Number(f.properties?.o || 3);
        const idx = o >= 8 ? 5 : o === 7 ? 4 : o === 6 ? 3 : o === 5 ? 2 : o === 4 ? 1 : 0;
        addGeometryToPath2D(riverBuckets[idx].path, f.geometry, false);
        riverBuckets[idx].count += 1;
      }

      const osmRiversPath = new Path2D();
      for (let i = 0; i < osmRivers.length; i += 1) {
        addGeometryToPath2D(osmRiversPath, osmRivers[i].geometry, false);
      }

      const canalsPath = new Path2D();
      for (let i = 0; i < canals.length; i += 1) {
        addGeometryToPath2D(canalsPath, canals[i].geometry, false);
      }

      this.basemap = {
        bounds: data.bounds || [88.0, 20.55, 92.72, 26.66],
        labels: data.labels || [],
        regions,
        waterPolygons,
        rivers,
        osmRivers,
        canals,
        paths: {
          regionsEvenPath,
          regionsOddPath,
          waterWetlandPath,
          waterCanalPath,
          waterOpenPath,
          riverBuckets: riverBuckets.filter(b => b.count > 0),
          osmRiversPath,
          canalsPath
        },
        viewportWaterwaysAvailable: Boolean(data.viewport_waterways_available),
        attribution: data.attribution || ''
      };
      this._baseCacheDirty = true;
      if (this.basemap.attribution) {
        this.attrEl.textContent = this.basemap.attribution;
      }
      this.scheduleRender();
      this._scheduleViewportWaterwaysFetch();
    }

    _scheduleViewportWaterwaysFetch() {
      if (!this.basemap?.viewportWaterwaysAvailable) return;
      if (this.zoom < 9.2 || this.isDragging) return;
      const vb = this._viewBbox();
      const cached = this.viewportWaterways;
      if (
        cached.bbox &&
        Math.abs(this.zoom - cached.zoom) < 0.85 &&
        vb[0] >= cached.bbox[0] &&
        vb[1] >= cached.bbox[1] &&
        vb[2] <= cached.bbox[2] &&
        vb[3] <= cached.bbox[3]
      ) {
        return;
      }
      if (this._viewportFetchTimer) clearTimeout(this._viewportFetchTimer);
      this._viewportFetchTimer = setTimeout(() => {
        this._viewportFetchTimer = null;
        this._fetchViewportWaterways();
      }, 140);
    }

    async _fetchViewportWaterways() {
      if (!this.basemap?.viewportWaterwaysAvailable || this.zoom < 9.2) return;
      const [w, s, e, n] = this._viewBbox();
      const padX = (e - w) * 0.45;
      const padY = (n - s) * 0.45;
      const qW = clamp(w - padX, 87.8, 93.0);
      const qS = clamp(s - padY, 20.3, 26.8);
      const qE = clamp(e + padX, 87.8, 93.0);
      const qN = clamp(n + padY, 20.3, 26.8);
      if (qE <= qW || qN <= qS) return;

      const seq = ++this._viewportFetchSeq;
      if (this._viewportFetchController) {
        try { this._viewportFetchController.abort(); } catch { }
      }
      this._viewportFetchController = new AbortController();
      const reqZoom = Number(this.zoom.toFixed(2));
      const url = `/api/v1/reference/bangladesh-waterways/bbox?west=${qW.toFixed(5)}&south=${qS.toFixed(5)}&east=${qE.toFixed(5)}&north=${qN.toFixed(5)}&zoom=${reqZoom}`;
      try {
        const res = await fetch(url, { signal: this._viewportFetchController.signal });
        if (!res.ok || seq !== this._viewportFetchSeq) return;
        const data = await res.json();
        if (seq !== this._viewportFetchSeq) return;
        const polys = [];
        const lines = [];
        const wetlandPath = new Path2D();
        const canalAreaPath = new Path2D();
        const openWaterPath = new Path2D();
        const riverPath = new Path2D();
        const canalPath = new Path2D();
        const streamPath = new Path2D();
        const drainPath = new Path2D();
        let hasWetland = false;
        let hasCanalArea = false;
        let hasOpenWater = false;
        let hasRiver = false;
        let hasCanal = false;
        let hasStream = false;
        let hasDrain = false;

        for (const f of (data.features || [])) {
          const bbox = computeFeatureBbox(f.geometry);
          if (!bbox) continue;
          const entry = { ...f, _bbox: bbox };
          const wt = f.properties?.w || 'canal';
          if (f.properties?.k === 'poly') {
            polys.push(entry);
            if (wt === 'wetland') { addGeometryToPath2D(wetlandPath, f.geometry, true); hasWetland = true; }
            else if (wt === 'canal_area') { addGeometryToPath2D(canalAreaPath, f.geometry, true); hasCanalArea = true; }
            else { addGeometryToPath2D(openWaterPath, f.geometry, true); hasOpenWater = true; }
          } else {
            lines.push(entry);
            if (wt === 'river') { addGeometryToPath2D(riverPath, f.geometry, false); hasRiver = true; }
            else if (wt === 'canal' || wt === 'tidal_channel' || wt === 'fairway') { addGeometryToPath2D(canalPath, f.geometry, false); hasCanal = true; }
            else if (wt === 'stream') { addGeometryToPath2D(streamPath, f.geometry, false); hasStream = true; }
            else { addGeometryToPath2D(drainPath, f.geometry, false); hasDrain = true; }
          }
        }
        this.viewportWaterways = {
          polys,
          lines,
          paths: {
            wetlandPath: hasWetland ? wetlandPath : null,
            canalAreaPath: hasCanalArea ? canalAreaPath : null,
            openWaterPath: hasOpenWater ? openWaterPath : null,
            riverPath: hasRiver ? riverPath : null,
            canalPath: hasCanal ? canalPath : null,
            streamPath: hasStream ? streamPath : null,
            drainPath: hasDrain ? drainPath : null
          },
          bbox: [qW, qS, qE, qN],
          zoom: reqZoom,
          seq
        };
        this._baseCacheDirty = true;
        this.scheduleRender();
      } catch {
        // Ignore aborted or transient viewport requests
      }
    }

    setPilots(pilots, activePilotId = null) {
      this.pilots = Array.isArray(pilots) ? pilots : [];
      this.activePilotId = activePilotId;
      this.scheduleRender();
    }

    setLayer(name, geojson, options = {}) {
      const rawFeatures = geojson?.type === 'FeatureCollection'
        ? (geojson.features || [])
        : geojson?.type === 'Feature'
          ? [geojson]
          : geojson?.coordinates
            ? [{ type: 'Feature', properties: {}, geometry: geojson }]
            : [];
      const filtered = options.filter ? rawFeatures.filter(options.filter) : rawFeatures;
      const prepared = filtered.map(feature => ({
        feature,
        bbox: computeFeatureBbox(feature.geometry)
      })).filter(item => item.bbox !== null);

      const existing = this.layers.get(name);
      this.layers.set(name, {
        name,
        items: prepared,
        style: options.style || {},
        popup: options.popup || null,
        tooltip: options.tooltip || null,
        zIndex: options.zIndex ?? 10,
        clickOrder: options.clickOrder ?? options.zIndex ?? 10, // highest answers first where layers overlap
        interactive: options.interactive !== false,
        visible: options.visible !== undefined ? Boolean(options.visible) : (existing ? existing.visible : true)
      });
      this.scheduleRender();
      return this.layers.get(name);
    }

    removeLayer(name) {
      if (this.layers.delete(name)) {
        this.scheduleRender();
      }
    }

    setLayerVisible(name, visible) {
      const layer = this.layers.get(name);
      if (!layer) return;
      if (layer.visible !== Boolean(visible)) {
        layer.visible = Boolean(visible);
        this.scheduleRender();
      }
    }

    hasLayer(name) {
      const layer = this.layers.get(name);
      return Boolean(layer && layer.visible);
    }

    getLayerBounds(name) {
      const layer = this.layers.get(name);
      if (!layer || !layer.items.length) return null;
      let minLng = Infinity;
      let minLat = Infinity;
      let maxLng = -Infinity;
      let maxLat = -Infinity;
      for (const item of layer.items) {
        const [w, s, e, n] = item.bbox;
        if (w < minLng) minLng = w;
        if (s < minLat) minLat = s;
        if (e > maxLng) maxLng = e;
        if (n > maxLat) maxLat = n;
      }
      return Number.isFinite(minLng) ? [[minLat, minLng], [maxLat, maxLng]] : null;
    }

    createDrawGroup(name, zIndex = 90) {
      const group = {
        name,
        zIndex,
        visible: true,
        items: []
      };
      this.drawGroups.set(name, group);
      const map = this;
      return {
        clearLayers() {
          group.items = [];
          map.scheduleRender();
        },
        addMarker(lat, lng, style = {}, tooltip = '', popup = '') {
          group.items.push({ kind: 'marker', lat, lng, style, tooltip, popup });
          map.scheduleRender();
        },
        addPolyline(latLngs, style = {}, tooltip = '', popup = '') {
          group.items.push({ kind: 'polyline', latLngs, style, tooltip, popup });
          map.scheduleRender();
        },
        addPolygon(latLngs, style = {}, tooltip = '', popup = '') {
          group.items.push({ kind: 'polygon', latLngs, style, tooltip, popup });
          map.scheduleRender();
        },
        addRectangle(bounds, style = {}, tooltip = '', popup = '') {
          group.items.push({ kind: 'rectangle', bounds, style, tooltip, popup });
          map.scheduleRender();
        },
        addBadge(lat, lng, text, style = {}, tooltip = '', popup = '') {
          group.items.push({ kind: 'badge', lat, lng, text, style, tooltip, popup });
          map.scheduleRender();
        }
      };
    }

    openPopup(lat, lng, html) {
      this.popupState = { lat, lng, html };
      this.popupBodyEl.innerHTML = html;
      this.popupEl.hidden = false;
      this._positionPopup();
    }

    closePopup() {
      this.popupState = null;
      this.popupEl.hidden = true;
    }

    _positionPopup() {
      if (!this.popupState || this.popupEl.hidden) return;
      const [px, py] = this.lngLatToPixel(this.popupState.lng, this.popupState.lat);
      // Keep the whole box inside the part of the map that is on screen (the page may be scrolled); a taller box scrolls.
      const edge = 8;
      const rect = this.container?.getBoundingClientRect?.();
      let seenTop = rect ? Math.max(0, -rect.top) : 0;
      let seenBottom = rect ? Math.min(this.height, window.innerHeight - rect.top) : this.height;
      if (seenBottom - seenTop < 160) [seenTop, seenBottom] = [0, this.height]; // almost nothing visible: use the whole map
      this.popupBodyEl.style.maxHeight = `${Math.max(80, seenBottom - seenTop - 2 * edge - 26)}px`;
      const half = this.popupEl.offsetWidth / 2;
      const boxHeight = this.popupEl.offsetHeight;
      const left = 2 * (half + edge) > this.width ? this.width / 2 : clamp(px, half + edge, this.width - half - edge);
      const top = Math.max(seenTop + boxHeight + edge, Math.min(py - 12, seenBottom - edge));
      this.popupEl.style.left = `${left}px`;
      this.popupEl.style.top = `${top}px`;
      // the little arrow would point at the wrong place once the box has moved
      this.popupEl.classList.toggle('is-shifted', Math.abs(left - px) > 1 || Math.abs(top - (py - 12)) > 1);
    }

    _viewBbox() {
      const [west, north] = this.pixelToLngLat(0, 0);
      const [east, south] = this.pixelToLngLat(this.width, this.height);
      return [west, south, east, north];
    }

    _bboxIntersects(a, b) {
      return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
    }

    scheduleRender() {
      this._scheduleViewportWaterwaysFetch();
      if (this.animFrame) return;
      this.animFrame = requestAnimationFrame(() => {
        this.animFrame = null;
        this.render();
      });
    }

    _drawGeometryPath(ctx, geometry) {
      const type = geometry.type;
      const coords = geometry.coordinates;
      if (type === 'Polygon') {
        for (let r = 0; r < coords.length; r += 1) {
          const ring = coords[r];
          for (let i = 0; i < ring.length; i += 1) {
            const [px, py] = this.lngLatToPixel(ring[i][0], ring[i][1]);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
      } else if (type === 'MultiPolygon') {
        for (let p = 0; p < coords.length; p += 1) {
          const poly = coords[p];
          for (let r = 0; r < poly.length; r += 1) {
            const ring = poly[r];
            for (let i = 0; i < ring.length; i += 1) {
              const [px, py] = this.lngLatToPixel(ring[i][0], ring[i][1]);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          }
        }
      } else if (type === 'LineString') {
        for (let i = 0; i < coords.length; i += 1) {
          const [px, py] = this.lngLatToPixel(coords[i][0], coords[i][1]);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      } else if (type === 'MultiLineString') {
        for (let l = 0; l < coords.length; l += 1) {
          const line = coords[l];
          for (let i = 0; i < line.length; i += 1) {
            const [px, py] = this.lngLatToPixel(line[i][0], line[i][1]);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        }
      }
    }

    _renderGraticule(ctx, viewBox) {
      const step = this.zoom < 7.8 ? 1 : this.zoom < 10 ? 0.5 : this.zoom < 12.5 ? 0.1 : 0.02;
      ctx.save();
      ctx.strokeStyle = 'rgba(118, 144, 148, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      const startLng = Math.floor(viewBox[0] / step) * step;
      const startLat = Math.floor(viewBox[1] / step) * step;
      ctx.beginPath();
      for (let lng = startLng; lng <= viewBox[2] + step; lng += step) {
        const [px] = this.lngLatToPixel(lng, this.center[0]);
        ctx.moveTo(px, 0);
        ctx.lineTo(px, this.height);
      }
      for (let lat = startLat; lat <= viewBox[3] + step; lat += step) {
        const [, py] = this.lngLatToPixel(this.center[1], lat);
        ctx.moveTo(0, py);
        ctx.lineTo(this.width, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    _renderBasemapToCache(useViewportDetail) {
      const overscan = 1.5;
      const cw = Math.max(1, Math.round(this.width * overscan));
      const ch = Math.max(1, Math.round(this.height * overscan));
      const dpr = this.dpr || 1;
      const pxW = Math.round(cw * dpr);
      const pxH = Math.round(ch * dpr);
      if (this._baseCanvas.width !== pxW || this._baseCanvas.height !== pxH) {
        this._baseCanvas.width = pxW;
        this._baseCanvas.height = pxH;
      }

      const bctx = this._baseCtx;
      this._syncProjection();
      const centerWorld = [this._frameCenterWorld[0], this._frameCenterWorld[1]];
      const zoom = this.zoom;
      const worldScale = this._frameScale;
      const pathScale = worldScale / PATH_SCALE;
      const tx = cw * 0.5 - (centerWorld[0] - BD_ORIGIN_WORLD[0]) * worldScale;
      const ty = ch * 0.5 - (centerWorld[1] - BD_ORIGIN_WORLD[1]) * worldScale;

      bctx.save();
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.clearRect(0, 0, cw, ch);

      // Single affine GPU transform into shifted Bangladesh Path2D space
      bctx.setTransform(dpr * pathScale, 0, 0, dpr * pathScale, dpr * tx, dpr * ty);
      bctx.lineJoin = 'round';
      bctx.lineCap = 'round';

      const paths = this.basemap.paths;
      const invS = 1 / pathScale;

      // 1. All 544 Bangladesh ADM3 upazilas in 2 GPU draw calls
      // Borders are simplified by up to a few hundred metres. Close in, that shows as sea-coloured gaps and wrong
      // straight lines, so close the gaps with land colour and leave the borders out.
      const closeIn = zoom >= 11.5;
      const metresPerPx = 156543.034 * Math.cos((this.center[0] * Math.PI) / 180) / worldScale;
      const regionStrokeW = (closeIn ? 400 / metresPerPx : zoom < 8 ? 0.65 : 0.9) * invS;
      bctx.lineWidth = regionStrokeW;
      bctx.fillStyle = '#eef0e1';
      bctx.strokeStyle = closeIn ? '#eef0e1' : '#c0cbb8';
      bctx.fill(paths.regionsEvenPath, 'evenodd');
      bctx.stroke(paths.regionsEvenPath);
      if (!closeIn) bctx.fillStyle = '#e8ecdb';
      bctx.fill(paths.regionsOddPath, 'evenodd');
      bctx.stroke(paths.regionsOddPath);

      // 2. True 1:1 Bangladesh OSM Waterbody & Riverbank Polygons (Pass 2a wetlands -> Pass 2b open water)
      if (this.showNationalRivers) {
        const vp = useViewportDetail ? this.viewportWaterways.paths : null;
        const wetlandPath = vp ? vp.wetlandPath : paths.waterWetlandPath;
        const canalAreaPath = vp ? vp.canalAreaPath : paths.waterCanalPath;
        const openWaterPath = vp ? vp.openWaterPath : paths.waterOpenPath;

        if (wetlandPath) {
          bctx.fillStyle = 'rgba(164, 201, 174, 0.36)';
          bctx.strokeStyle = 'rgba(110, 152, 122, 0.42)';
          bctx.lineWidth = (zoom >= 11 ? 0.7 : 0.4) * invS;
          bctx.fill(wetlandPath, 'nonzero');
          bctx.stroke(wetlandPath);
        }
        if (openWaterPath) {
          bctx.fillStyle = '#74c1d4';
          bctx.strokeStyle = '#227c97';
          bctx.lineWidth = (zoom >= 11 ? 0.9 : 0.45) * invS;
          bctx.fill(openWaterPath, 'nonzero');
          bctx.stroke(openWaterPath);
        }
        if (canalAreaPath) {
          bctx.fillStyle = '#6ec2d2';
          bctx.strokeStyle = '#1b7f96';
          bctx.lineWidth = (zoom >= 11 ? 0.9 : 0.45) * invS;
          bctx.fill(canalAreaPath, 'nonzero');
          bctx.stroke(canalAreaPath);
        }

        // 3. 1:1 Bangladesh River & Canal Linear Network (batched Path2D GPU strokes)
        const zoomFactor = clamp((zoom - 5.5) / 5.0, 0.48, 2.3);
        if (vp && (vp.riverPath || vp.canalPath || vp.streamPath || vp.drainPath)) {
          // Casing for major rivers & canals
          if (vp.riverPath) {
            bctx.strokeStyle = 'rgba(182, 224, 232, 0.72)';
            bctx.lineWidth = (2.6 * zoomFactor + 2.2) * invS;
            bctx.stroke(vp.riverPath);
          }
          if (this.showNationalCanals && vp.canalPath) {
            bctx.strokeStyle = 'rgba(205, 236, 241, 0.65)';
            bctx.lineWidth = (1.7 * zoomFactor + 2.2) * invS;
            bctx.stroke(vp.canalPath);
          }
          // Core strokes (drains -> streams -> canals -> rivers)
          if (this.showNationalCanals && vp.drainPath) {
            bctx.strokeStyle = '#62b3c4';
            bctx.lineWidth = Math.max(0.6, 0.8 * zoomFactor) * invS;
            bctx.stroke(vp.drainPath);
          }
          if (this.showNationalCanals && vp.streamPath) {
            bctx.strokeStyle = '#3b9eb5';
            bctx.lineWidth = Math.max(0.75, 1.05 * zoomFactor) * invS;
            bctx.stroke(vp.streamPath);
          }
          if (this.showNationalCanals && vp.canalPath) {
            bctx.strokeStyle = '#148da6';
            bctx.lineWidth = Math.max(1.0, 1.55 * zoomFactor) * invS;
            bctx.stroke(vp.canalPath);
          }
          if (vp.riverPath) {
            bctx.strokeStyle = '#187290';
            bctx.lineWidth = Math.max(1.4, 2.3 * zoomFactor) * invS;
            bctx.stroke(vp.riverPath);
          }
        } else {
          // Tier-1 National overview: optional river buckets + 1 OSM rivers Path2D + 1 OSM canals Path2D
          for (let i = 0; i < paths.riverBuckets.length; i += 1) {
            const bucket = paths.riverBuckets[i];
            bctx.strokeStyle = bucket.color;
            bctx.lineWidth = Math.max(0.45, bucket.width * zoomFactor) * invS;
            bctx.stroke(bucket.path);
          }
          if (this.basemap.osmRivers.length) {
            bctx.strokeStyle = '#1b7a96';
            bctx.lineWidth = Math.max(0.85, 1.25 * zoomFactor) * invS;
            bctx.stroke(paths.osmRiversPath);
          }
          if (this.showNationalCanals && this.basemap.canals.length) {
            bctx.strokeStyle = zoom >= 8.2 ? 'rgba(20, 141, 166, 0.72)' : 'rgba(28, 146, 170, 0.45)';
            bctx.lineWidth = Math.max(0.55, 0.85 * zoomFactor) * invS;
            bctx.stroke(paths.canalsPath);
          }
        }
      }
      bctx.restore();

      this._baseCache = {
        centerWorld,
        zoom,
        worldScale,
        cw,
        ch,
        dpr,
        useViewportDetail,
        viewportSeq: this.viewportWaterways.seq,
        showRivers: this.showNationalRivers,
        showCanals: this.showNationalCanals
      };
      this._baseCacheDirty = false;
    }

    _renderBasemap(ctx, viewBox) {
      if (!this.options.showBasemap || !this.basemap) return;

      const vb = this.viewportWaterways.bbox;
      const viewportCoversCenter = Boolean(
        vb && this.center[1] >= vb[0] && this.center[1] <= vb[2] && this.center[0] >= vb[1] && this.center[0] <= vb[3]
      );
      const useViewportDetail = this.zoom >= 9.2 && viewportCoversCenter && Boolean(this.viewportWaterways.paths);

      this._syncProjection();
      const cache = this._baseCache;
      let needsRebuild = this._baseCacheDirty || !cache
        || cache.showRivers !== this.showNationalRivers
        || cache.showCanals !== this.showNationalCanals
        || cache.dpr !== (this.dpr || 1);

      if (!needsRebuild && !this._isInteracting) {
        // When settled, ensure cache matches exact zoom, viewport detail level, and stays centered
        const panDx = Math.abs((this._frameCenterWorld[0] - cache.centerWorld[0]) * this._frameScale);
        const panDy = Math.abs((this._frameCenterWorld[1] - cache.centerWorld[1]) * this._frameScale);
        const marginX = (cache.cw - this.width) * 0.5;
        const marginY = (cache.ch - this.height) * 0.5;
        if (
          Math.abs(cache.zoom - this.zoom) > 0.002 ||
          cache.useViewportDetail !== useViewportDetail ||
          (useViewportDetail && cache.viewportSeq !== this.viewportWaterways.seq) ||
          panDx > marginX * 0.85 ||
          panDy > marginY * 0.85
        ) {
          needsRebuild = true;
        }
      } else if (!needsRebuild && this.isDragging) {
        // Even mid-drag, if user drags far outside the 1.5x overscan buffer, refresh fast (<8ms) so edges never go blank!
        const scaleRatio = this._frameScale / cache.worldScale;
        const panDx = Math.abs((this._frameCenterWorld[0] - cache.centerWorld[0]) * this._frameScale);
        const panDy = Math.abs((this._frameCenterWorld[1] - cache.centerWorld[1]) * this._frameScale);
        const marginX = (cache.cw * scaleRatio - this.width) * 0.5;
        const marginY = (cache.ch * scaleRatio - this.height) * 0.5;
        if (panDx > Math.max(0, marginX) + 12 || panDy > Math.max(0, marginY) + 12) {
          needsRebuild = true;
        }
      }

      if (needsRebuild) {
        this._renderBasemapToCache(useViewportDetail);
      }

      // Instant GPU texture blit (< 0.3 ms!) with exact pan/zoom transform
      const c = this._baseCache;
      if (c) {
        const scaleRatio = this._frameScale / c.worldScale;
        const drawW = c.cw * scaleRatio;
        const drawH = c.ch * scaleRatio;
        const offsetX = (c.centerWorld[0] - this._frameCenterWorld[0]) * this._frameScale;
        const offsetY = (c.centerWorld[1] - this._frameCenterWorld[1]) * this._frameScale;
        const destX = this.width * 0.5 + offsetX - drawW * 0.5;
        const destY = this.height * 0.5 + offsetY - drawH * 0.5;
        ctx.drawImage(this._baseCanvas, 0, 0, this._baseCanvas.width, this._baseCanvas.height, destX, destY, drawW, drawH);
      }

      // Draw ONLY the single hovered or highlighted ADM3 upazila on top (0.1 ms instead of redrawing 28,000 features!)
      const hoverIdx = (this.zoom < 11.5 && this.hoveredRegionIndex >= 0) ? this.hoveredRegionIndex : -1;
      const hlIdx = this.highlightedRegionIndex >= 0 ? this.highlightedRegionIndex : -1;
      if (hoverIdx >= 0 || hlIdx >= 0) {
        const regions = this.basemap.regions || [];
        const pathScale = this._frameScale / PATH_SCALE;
        const tx = this.width * 0.5 - (this._frameCenterWorld[0] - BD_ORIGIN_WORLD[0]) * this._frameScale;
        const ty = this.height * 0.5 - (this._frameCenterWorld[1] - BD_ORIGIN_WORLD[1]) * this._frameScale;
        const dpr = this.dpr || 1;
        ctx.save();
        ctx.setTransform(dpr * pathScale, 0, 0, dpr * pathScale, dpr * tx, dpr * ty);
        if (hoverIdx >= 0 && hoverIdx !== hlIdx && regions[hoverIdx]?._path2d) {
          ctx.fillStyle = 'rgba(170, 208, 158, 0.32)';
          ctx.strokeStyle = '#4c7559';
          ctx.lineWidth = 1.5 / pathScale;
          ctx.fill(regions[hoverIdx]._path2d, 'evenodd');
          ctx.stroke(regions[hoverIdx]._path2d);
        }
        if (hlIdx >= 0 && regions[hlIdx]?._path2d) {
          ctx.fillStyle = 'rgba(148, 198, 134, 0.38)';
          ctx.strokeStyle = '#2d6349';
          ctx.lineWidth = 2.0 / pathScale;
          ctx.fill(regions[hlIdx]._path2d, 'evenodd');
          ctx.stroke(regions[hlIdx]._path2d);
        }
        ctx.restore();
      }

      // Region highlight overlays stay inside _renderBasemap; labels are drawn in _renderPlaceLabels()
    }

    _labelText(item) {
      if (!item) return '';
      const rawEn = String(item.name_en || item.name || '').trim();
      const bnMap = {
        'jamuna': 'যমুনা',
        'brahmaputra': 'ব্রহ্মপুত্র',
        'padma': 'পদ্মা',
        'padma (ganges)': 'পদ্মা',
        'meghna': 'মেঘনা',
        'upper meghna': 'উচ্চ মেঘনা',
        'surma': 'সুরমা',
        'kushiyara': 'কুশিয়ারা',
        'teesta': 'তিস্তা',
        'karnaphuli': 'কর্ণফুলী',
        'kaptai lake': 'কাপ্তাই হ্রদ',
        'buriganga / turag': 'বুড়িগঙ্গা / তুরাগ',
        'shitalakshya': 'শীতলক্ষ্যা',
        'gorai / madhumati': 'গড়াই / মধুমতি',
        'arial khan': 'আড়িয়াল খাঁ',
        'pashur / rupsha': 'পশুর / রূপসা',
        'atrai': 'আত্রাই',
        'sangu': 'সাঙ্গু',
        'sundarbans': 'সুন্দরবন',
        'bay of bengal': 'বঙ্গোপসাগর'
      };
      if (this.language === 'bn') {
        return item.name_bn || bnMap[rawEn.toLowerCase()] || rawEn;
      }
      if (rawEn.toLowerCase() === 'padma') return 'Padma (Ganges)';
      return rawEn || String(item.name_bn || '');
    }

    _placeTierVisible(kind) {
      const z = this.zoom;
      if (kind === 'division') return z < 8.4;
      if (kind === 'district') return z >= 6.5 && z < 11.5;
      if (kind === 'city') return z >= 6.8 && z < 13.5;
      if (kind === 'upazila') return z >= 8.8 && z < 13.5;
      if (kind === 'town') return z >= 10.8;
      if (kind === 'union' || kind === 'suburb') return z >= 11.2;
      if (kind === 'village') return z >= 13.0;
      return false;
    }

    _renderPlaceLabels(ctx, viewBox) {
      if (this._isInteracting) return;
      const fontStack = "'Inter Variable', 'Noto Sans Bengali', system-ui, sans-serif";
      const placedBoxes = [];
      // the same name is drawn once per area (an upazila, its town and its union often share a name)
      const placedNames = [];
      const SAME_NAME_PX = 280;
      const padLng = (viewBox[2] - viewBox[0]) * 0.08;
      const padLat = (viewBox[3] - viewBox[1]) * 0.08;
      const minLng = viewBox[0] - padLng;
      const minLat = viewBox[1] - padLat;
      const maxLng = viewBox[2] + padLng;
      const maxLat = viewBox[3] + padLat;

      // Names follow the reader's text size (the A+ button changes the page's base size)
      const textScale = 1.2 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
      const tryPlace = (text, px, py, baseFont, fillStyle, haloStyle, baseLineH, padX = 6, dotColor = null) => {
        if (!text) return false;
        const font = baseFont.replace(/([\d.]+)px/, (_, n) => `${(n * textScale).toFixed(1)}px`);
        const lineH = baseLineH * textScale;
        for (let i = 0; i < placedNames.length; i += 1) {
          const n = placedNames[i];
          if (n[0] === text && Math.abs(n[1] - px) < SAME_NAME_PX && Math.abs(n[2] - py) < SAME_NAME_PX) return false;
        }
        ctx.font = font;
        const tw = ctx.measureText(text).width;
        const halfW = tw * 0.5 + padX;
        const cy = dotColor ? py - 9 * textScale : py;
        const box = [px - halfW, cy - lineH * 0.5 - 2, px + halfW, cy + lineH * 0.5 + 2];
        for (let i = 0; i < placedBoxes.length; i += 1) {
          const b = placedBoxes[i];
          if (!(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3])) {
            return false;
          }
        }
        placedBoxes.push(box);
        placedNames.push([text, px, py]);
        if (dotColor) {
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = dotColor;
          ctx.fill();
        }
        if (haloStyle) {
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = haloStyle;
          ctx.strokeText(text, px, cy);
        }
        ctx.fillStyle = fillStyle;
        ctx.fillText(text, px, cy);
        return true;
      };

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';

      // Reserve pilot pin boxes so place names never collide with interactive pilot chips
      if (this.pilots.length && this.zoom <= 10.6) {
        for (let i = 0; i < this.pilots.length; i += 1) {
          const pilot = this.pilots[i];
          if (!Array.isArray(pilot.center)) continue;
          const [px, py] = this.lngLatToPixel(pilot.center[1], pilot.center[0]);
          if (px < -40 || px > this.width + 40 || py < -40 || py > this.height + 40) continue;
          placedBoxes.push([px - 10, py - 12, px + 95, py + 12]);
        }
      }

      // 1. Seas (regional overview) and major rivers (at ALL zoom levels)
      const majorLabels = this.basemap?.labels || [];
      for (let i = 0; i < majorLabels.length; i += 1) {
        const label = majorLabels[i];
        if (label.kind !== 'sea' && label.kind !== 'river') continue;
        if (label.kind === 'sea' && this.zoom >= 10.5) continue;
        if (label.lon < minLng || label.lon > maxLng || label.lat < minLat || label.lat > maxLat) continue;
        const [px, py] = this.lngLatToPixel(label.lon, label.lat);
        if (px < -60 || px > this.width + 60 || py < -30 || py > this.height + 30) continue;
        const text = this._labelText(label);
        if (label.kind === 'sea') {
          const seaText = this.language === 'en' ? text.toUpperCase() : text;
          tryPlace(seaText, px, py, `italic 600 12px ${fontStack}`, 'rgba(35, 82, 96, 0.72)', 'rgba(244, 247, 244, 0.8)', 14);
        } else {
          tryPlace(text, px, py, `italic 600 11px ${fontStack}`, '#135e73', 'rgba(244, 247, 240, 0.92)', 13);
        }
      }

      // 2. Multi-zoom place hierarchy (pre-sorted by rank descending)
      // Close in, an upazila's name belongs at its town or union, not at the upazila's centre (often in a river):
      // draw towns/unions first so the same-name check drops the upazila duplicate.
      const placeList = this.zoom >= 11.2
        ? this.placeLabels.filter(p => p.kind !== 'upazila').concat(this.placeLabels.filter(p => p.kind === 'upazila'))
        : this.placeLabels;
      let drawnPlaces = 0;
      const maxPlaces = 85;
      for (let i = 0; i < placeList.length && drawnPlaces < maxPlaces; i += 1) {
        const item = placeList[i];
        if (!this._placeTierVisible(item.kind)) continue;
        if (item.lon < minLng || item.lon > maxLng || item.lat < minLat || item.lat > maxLat) continue;
        const [px, py] = this.lngLatToPixel(item.lon, item.lat);
        if (px < 24 || px > this.width - 24 || py < 18 || py > this.height - 24) continue;
        let text = this.language === 'bn' ? (item.name_bn || item.name_en) : (item.name_en || item.name_bn);
        if (!text) continue;

        let ok = false;
        if (item.kind === 'division') {
          if (this.language === 'en') text = text.toUpperCase();
          ok = tryPlace(text, px, py, `700 13px ${fontStack}`, '#1e352b', 'rgba(248, 250, 245, 0.95)', 16);
        } else if (item.kind === 'city') {
          ok = tryPlace(text, px, py, `700 12px ${fontStack}`, '#1d3228', 'rgba(248, 250, 245, 0.94)', 14, 7, '#2d5342');
        } else if (item.kind === 'district') {
          ok = tryPlace(text, px, py, `700 12px ${fontStack}`, '#294035', 'rgba(248, 250, 245, 0.92)', 14, 6);
        } else if (item.kind === 'upazila') {
          ok = tryPlace(text, px, py, `600 11.5px ${fontStack}`, '#374d42', 'rgba(248, 250, 245, 0.92)', 14, 6);
        } else if (item.kind === 'town') {
          ok = tryPlace(text, px, py, `600 11.5px ${fontStack}`, '#25392f', 'rgba(248, 250, 245, 0.92)', 13, 6, '#526b5e');
        } else if (item.kind === 'union' || item.kind === 'suburb') {
          ok = tryPlace(text, px, py, `600 11px ${fontStack}`, '#43584d', 'rgba(248, 250, 245, 0.90)', 13, 5);
        } else {
          ok = tryPlace(text, px, py, `500 11px ${fontStack}`, '#4a5f54', 'rgba(248, 250, 245, 0.90)', 13, 5, '#6d8277');
        }
        if (ok) drawnPlaces += 1;
      }

      ctx.restore();
    }

    _renderGeoLayers(ctx, viewBox) {
      const sorted = [...this.layers.values()]
        .filter(layer => layer.visible && layer.items.length)
        .sort((a, b) => a.zIndex - b.zIndex);

      for (const layer of sorted) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 0; i < layer.items.length; i += 1) {
          const item = layer.items[i];
          if (!this._bboxIntersects(item.bbox, viewBox)) continue;
          const feature = item.feature;
          const geom = feature.geometry;
          const style = typeof layer.style === 'function' ? (layer.style(feature) || {}) : layer.style;
          const strokeColor = style.color || '#2c4136';
          const weight = style.weight ?? 1.5;
          const opacity = style.opacity ?? 1;
          const fillColor = style.fillColor || strokeColor;
          const fillOpacity = style.fillOpacity ?? 0.2;
          const dash = parseDash(style.dashArray);

          if (geom.type === 'Point' || geom.type === 'MultiPoint') {
            const pts = geom.type === 'Point' ? [geom.coordinates] : geom.coordinates;
            const radius = style.radius ?? 5;
            for (const pt of pts) {
              const [px, py] = this.lngLatToPixel(pt[0], pt[1]);
              ctx.beginPath();
              ctx.arc(px, py, radius, 0, Math.PI * 2);
              if (fillOpacity > 0) {
                ctx.globalAlpha = fillOpacity;
                ctx.fillStyle = fillColor;
                ctx.fill();
              }
              if (weight > 0 && opacity > 0) {
                ctx.globalAlpha = opacity;
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = weight;
                ctx.stroke();
              }
            }
            continue;
          }

          const isLine = geom.type === 'LineString' || geom.type === 'MultiLineString';

          if (isLine && style.casingColor) {
            ctx.beginPath();
            this._drawGeometryPath(ctx, geom);
            ctx.setLineDash([]);
            ctx.globalAlpha = style.casingOpacity ?? opacity;
            ctx.strokeStyle = style.casingColor;
            ctx.lineWidth = weight + (style.casingWeight ?? 2.4);
            ctx.stroke();
          }

          ctx.beginPath();
          this._drawGeometryPath(ctx, geom);

          if (!isLine && fillOpacity > 0) {
            ctx.globalAlpha = fillOpacity;
            ctx.fillStyle = fillColor;
            ctx.fill('evenodd');
          }
          if (weight > 0 && opacity > 0) {
            ctx.setLineDash(dash);
            ctx.globalAlpha = opacity;
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = weight;
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    _renderDrawGroups(ctx) {
      const sorted = [...this.drawGroups.values()]
        .filter(group => group.visible && group.items.length)
        .sort((a, b) => a.zIndex - b.zIndex);

      for (const group of sorted) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const item of group.items) {
          const s = item.style || {};
          if (item.kind === 'rectangle') {
            const [[south, west], [north, east]] = item.bounds;
            const [x1, y1] = this.lngLatToPixel(west, north);
            const [x2, y2] = this.lngLatToPixel(east, south);
            ctx.beginPath();
            ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
            if ((s.fillOpacity ?? 0.1) > 0) {
              ctx.globalAlpha = s.fillOpacity ?? 0.1;
              ctx.fillStyle = s.fillColor || s.color || '#b43a30';
              ctx.fill();
            }
            ctx.setLineDash(parseDash(s.dashArray));
            ctx.globalAlpha = s.opacity ?? 1;
            ctx.strokeStyle = s.color || '#b43a30';
            ctx.lineWidth = s.weight ?? 2;
            ctx.stroke();
          } else if (item.kind === 'polygon' && item.latLngs.length >= 3) {
            ctx.beginPath();
            item.latLngs.forEach(([lat, lng], idx) => {
              const [px, py] = this.lngLatToPixel(lng, lat);
              if (idx === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.closePath();
            if ((s.fillOpacity ?? 0.2) > 0) {
              ctx.globalAlpha = s.fillOpacity ?? 0.2;
              ctx.fillStyle = s.fillColor || s.color || '#657e56';
              ctx.fill();
            }
            ctx.setLineDash(parseDash(s.dashArray));
            ctx.globalAlpha = s.opacity ?? 1;
            ctx.strokeStyle = s.color || '#4a6b43';
            ctx.lineWidth = s.weight ?? 2;
            ctx.stroke();
          } else if (item.kind === 'polyline') {
            ctx.beginPath();
            item.latLngs.forEach(([lat, lng], idx) => {
              const [px, py] = this.lngLatToPixel(lng, lat);
              if (idx === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.setLineDash(parseDash(s.dashArray));
            ctx.globalAlpha = s.opacity ?? 1;
            ctx.strokeStyle = s.color || '#d36a4e';
            ctx.lineWidth = s.weight ?? 3;
            ctx.stroke();
          } else if (item.kind === 'marker') {
            const [px, py] = this.lngLatToPixel(item.lng, item.lat);
            ctx.beginPath();
            ctx.arc(px, py, s.radius ?? 5.5, 0, Math.PI * 2);
            ctx.globalAlpha = s.fillOpacity ?? 1;
            ctx.fillStyle = s.fillColor || '#d36a4e';
            ctx.fill();
            ctx.setLineDash([]);
            ctx.globalAlpha = s.opacity ?? 1;
            ctx.strokeStyle = s.color || '#ffffff';
            ctx.lineWidth = s.weight ?? 2;
            ctx.stroke();
          } else if (item.kind === 'badge' && this.zoom >= 10.2) {
            const [px, py] = this.lngLatToPixel(item.lng, item.lat);
            ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
            const label = String(item.text || '');
            const tw = ctx.measureText(label).width;
            const bw = tw + 16;
            const bh = 21;
            const bx = px - bw / 2;
            const by = py - bh - 6;
            ctx.globalAlpha = 1;
            ctx.fillStyle = s.fillColor || '#c93e2e';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, 10);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, px, by + bh / 2 + 0.5);
          }
        }
        ctx.restore();
      }
    }

    _renderChannelLabels(ctx, viewBox) {
      if (this.zoom < 10.6 || this._isInteracting) return;
      const osmLayer = this.layers.get('osm-waterways');
      const sourceItems = [];
      if (osmLayer && osmLayer.visible && osmLayer.items.length) {
        for (const item of osmLayer.items) sourceItems.push({ bbox: item.bbox, feature: item.feature });
      }
      if (this.viewportWaterways.lines.length) {
        for (const f of this.viewportWaterways.lines) sourceItems.push({ bbox: f._bbox, feature: f });
      }
      if (this.viewportWaterways.polys.length) {
        for (const f of this.viewportWaterways.polys) sourceItems.push({ bbox: f._bbox, feature: f });
      }
      if (!sourceItems.length) return;
      const seenNames = new Set();
      const placedBoxes = [];
      ctx.save();
      ctx.font = "italic 600 14px 'Inter Variable', 'Noto Sans Bengali', system-ui, sans-serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const item of sourceItems) {
        if (!item.bbox || !this._bboxIntersects(item.bbox, viewBox)) continue;
        const props = item.feature.properties || {};
        const enName = (props.name_en || props.name || props.n || '').trim();
        const bnName = (props.bn || props.name_bn || '').trim();
        const rawName = this.language === 'bn' ? (bnName || enName) : (enName || bnName);
        if (!rawName || seenNames.has(rawName)) continue;
        const geom = item.feature.geometry;
        let mid = null;
        if (geom.type === 'LineString' && geom.coordinates.length >= 2) {
          mid = geom.coordinates[Math.floor(geom.coordinates.length / 2)];
        } else if (geom.type === 'MultiLineString' && geom.coordinates.length && geom.coordinates[0].length >= 2) {
          const line = geom.coordinates[0];
          mid = line[Math.floor(line.length / 2)];
        } else if ((geom.type === 'Polygon' || geom.type === 'MultiPolygon') && item.bbox) {
          mid = [(item.bbox[0] + item.bbox[2]) / 2, (item.bbox[1] + item.bbox[3]) / 2];
        }
        if (!mid) continue;
        const [px, py] = this.lngLatToPixel(mid[0], mid[1]);
        if (px < 40 || px > this.width - 40 || py < 30 || py > this.height - 40) continue;
        const w = ctx.measureText(rawName).width + 12;
        const box = [px - w / 2, py - 9, px + w / 2, py + 9];
        const overlaps = placedBoxes.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]));
        if (overlaps) continue;
        seenNames.add(rawName);
        placedBoxes.push(box);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(244, 247, 240, 0.92)';
        ctx.strokeText(rawName, px, py);
        ctx.fillStyle = '#125c70';
        ctx.fillText(rawName, px, py);
        if (seenNames.size >= 18) break;
      }
      ctx.restore();
    }

    _renderPilotPins(ctx) {
      if (!this.pilots.length || this.zoom > 10.6) return;
      ctx.save();
      ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      for (const pilot of this.pilots) {
        if (!Array.isArray(pilot.center)) continue;
        const [lat, lng] = pilot.center;
        const [px, py] = this.lngLatToPixel(lng, lat);
        if (px < -40 || px > this.width + 40 || py < -40 || py > this.height + 40) continue;
        const isActive = pilot.id === this.activePilotId;
        const isHovered = pilot.id === this.hoveredPilotId;
        const fill = pilot.module === 'canalwatch' ? '#247f8d' : '#c85a3f';

        // Halo ring
        ctx.beginPath();
        ctx.arc(px, py, isActive || isHovered ? 13 : 9, 0, Math.PI * 2);
        ctx.fillStyle = pilot.module === 'canalwatch' ? 'rgba(36, 127, 141, 0.22)' : 'rgba(200, 90, 63, 0.22)';
        ctx.fill();

        // Pin circle
        ctx.beginPath();
        ctx.arc(px, py, isActive || isHovered ? 6.5 : 5.2, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fffdf7';
        ctx.stroke();

        // Label badge
        const shortLabel = (pilot.label || pilot.id).split('·')[0].trim();
        const textW = ctx.measureText(shortLabel).width;
        const bx = px + 10;
        const by = py - 9;
        ctx.fillStyle = isActive ? '#243a31' : 'rgba(255, 253, 247, 0.94)';
        ctx.strokeStyle = isActive ? '#243a31' : '#ccd5c7';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, textW + 12, 18, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isActive ? '#ffffff' : '#263a31';
        ctx.textAlign = 'left';
        ctx.fillText(shortLabel, bx + 6, by + 9.5);
      }
      ctx.restore();
    }

    _updateScaleBar() {
      const metersPerPx = (156543.03392 * Math.cos((this.center[0] * Math.PI) / 180)) / Math.pow(2, this.zoom);
      const targetMeters = metersPerPx * 92;
      const niceMeters = niceScaleLength(targetMeters);
      const barPx = clamp(Math.round(niceMeters / metersPerPx), 28, 125);
      this.scaleBarEl.style.width = `${barPx}px`;
      const far = niceMeters >= 1000;
      const length = String(far ? niceMeters / 1000 : niceMeters);
      this.scaleTextEl.textContent = this.language === 'bn'
        ? `${length.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])} ${far ? 'কিমি' : 'মি'}`
        : `${length} ${far ? 'km' : 'm'}`;
    }

    render() {
      if (!this.ctx || !this.width || !this.height) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // Background (Bay of Bengal / delta paper)
      ctx.fillStyle = '#cfe1e4';
      ctx.fillRect(0, 0, this.width, this.height);

      const viewBox = this._viewBbox();
      this._renderGraticule(ctx, viewBox);
      this._renderBasemap(ctx, viewBox);
      this._renderGeoLayers(ctx, viewBox);
      this._renderPlaceLabels(ctx, viewBox);
      this._renderChannelLabels(ctx, viewBox);
      this._renderDrawGroups(ctx);
      this._renderPilotPins(ctx);

      ctx.restore();
      this._updateScaleBar();
      this._positionPopup();
    }

    _hitTestPilot(px, py) {
      if (!this.pilots.length || this.zoom > 10.6) return null;
      for (const pilot of this.pilots) {
        if (!Array.isArray(pilot.center)) continue;
        const [mx, my] = this.lngLatToPixel(pilot.center[1], pilot.center[0]);
        if (Math.hypot(px - mx, py - my) <= 14) return pilot;
      }
      return null;
    }

    _hitTestDrawGroups(px, py) {
      const sorted = [...this.drawGroups.values()]
        .filter(group => group.visible && group.items.length)
        .sort((a, b) => b.zIndex - a.zIndex);
      for (const group of sorted) {
        for (let i = group.items.length - 1; i >= 0; i -= 1) {
          const item = group.items[i];
          if (item.kind === 'marker') {
            const [mx, my] = this.lngLatToPixel(item.lng, item.lat);
            if (Math.hypot(px - mx, py - my) <= Math.max(8, (item.style?.radius || 6) + 3)) {
              return { tooltip: item.tooltip, popup: item.popup, lat: item.lat, lng: item.lng };
            }
          } else if (item.kind === 'badge' && this.zoom >= 10.2) {
            const [mx, my] = this.lngLatToPixel(item.lng, item.lat);
            if (Math.abs(px - mx) <= 46 && py >= my - 30 && py <= my + 6) {
              return { tooltip: item.tooltip, popup: item.popup, lat: item.lat, lng: item.lng };
            }
          } else if (item.kind === 'polyline' && item.latLngs.length >= 2) {
            for (let k = 0; k < item.latLngs.length - 1; k += 1) {
              const [x1, y1] = this.lngLatToPixel(item.latLngs[k][1], item.latLngs[k][0]);
              const [x2, y2] = this.lngLatToPixel(item.latLngs[k + 1][1], item.latLngs[k + 1][0]);
              if (distToSegmentSq(px, py, x1, y1, x2, y2) <= 49) {
                const [lng, lat] = this.pixelToLngLat(px, py);
                return { tooltip: item.tooltip, popup: item.popup, lat, lng };
              }
            }
          } else if (item.kind === 'rectangle') {
            const [[south, west], [north, east]] = item.bounds;
            const [lng, lat] = this.pixelToLngLat(px, py);
            if (lng >= west && lng <= east && lat >= south && lat <= north) {
              return { tooltip: item.tooltip, popup: item.popup, lat, lng };
            }
          }
        }
      }
      return null;
    }

    _hitTestGeoLayers(px, py, lng, lat) {
      const sorted = [...this.layers.values()]
        .filter(layer => layer.visible && layer.interactive && layer.items.length && (layer.popup || layer.tooltip))
        .sort((a, b) => b.clickOrder - a.clickOrder);

      for (const layer of sorted) {
        for (let i = layer.items.length - 1; i >= 0; i -= 1) {
          const item = layer.items[i];
          const [w, s, e, n] = item.bbox;
          const pad = 0.002;
          if (lng < w - pad || lng > e + pad || lat < s - pad || lat > n + pad) continue;
          const geom = item.feature.geometry;
          let matched = false;
          if (geom.type === 'Polygon') {
            matched = pointInPolygonCoords(lng, lat, geom.coordinates);
          } else if (geom.type === 'MultiPolygon') {
            matched = geom.coordinates.some(poly => pointInPolygonCoords(lng, lat, poly));
          } else if (geom.type === 'LineString') {
            const coords = geom.coordinates;
            for (let k = 0; k < coords.length - 1; k += 1) {
              const [x1, y1] = this.lngLatToPixel(coords[k][0], coords[k][1]);
              const [x2, y2] = this.lngLatToPixel(coords[k + 1][0], coords[k + 1][1]);
              if (distToSegmentSq(px, py, x1, y1, x2, y2) <= 42) { matched = true; break; }
            }
          } else if (geom.type === 'MultiLineString') {
            outer: for (const line of geom.coordinates) {
              for (let k = 0; k < line.length - 1; k += 1) {
                const [x1, y1] = this.lngLatToPixel(line[k][0], line[k][1]);
                const [x2, y2] = this.lngLatToPixel(line[k + 1][0], line[k + 1][1]);
                if (distToSegmentSq(px, py, x1, y1, x2, y2) <= 42) { matched = true; break outer; }
              }
            }
          } else if (geom.type === 'Point') {
            const [mx, my] = this.lngLatToPixel(geom.coordinates[0], geom.coordinates[1]);
            matched = Math.hypot(px - mx, py - my) <= 10;
          }
          if (matched) {
            return {
              layer,
              feature: item.feature,
              tooltip: layer.tooltip ? layer.tooltip(item.feature) : '',
              popup: layer.popup ? layer.popup(item.feature) : '',
              lat,
              lng
            };
          }
        }
      }
      return null;
    }

    _hitTestBasemapRegion(lng, lat) {
      if (!this.options.showBasemap || !this.basemap || this.zoom >= 11.5) return -1;
      const regions = this.basemap.regions || [];
      for (let i = 0; i < regions.length; i += 1) {
        const feature = regions[i];
        const bbox = feature._bbox;
        if (!bbox || lng < bbox[0] || lng > bbox[2] || lat < bbox[1] || lat > bbox[3]) continue;
        const geom = feature.geometry;
        if (geom.type === 'Polygon' && pointInPolygonCoords(lng, lat, geom.coordinates)) return i;
        if (geom.type === 'MultiPolygon' && geom.coordinates.some(poly => pointInPolygonCoords(lng, lat, poly))) return i;
      }
      return -1;
    }

    _showTooltip(px, py, text) {
      if (!text) {
        this.tooltipEl.hidden = true;
        return;
      }
      this.tooltipEl.textContent = text;
      this.tooltipEl.hidden = false;
      this.tooltipEl.style.left = `${clamp(px + 12, 8, Math.max(8, this.width - 210))}px`;
      this.tooltipEl.style.top = `${clamp(py - 28, 8, Math.max(8, this.height - 32))}px`;
    }

    _hitTestViewportWaterways(px, py, lng, lat) {
      if (this.zoom < 9.2) return null;
      const pad = 0.002;
      for (const f of this.viewportWaterways.lines) {
        const b = f._bbox;
        if (!b || lng < b[0] - pad || lng > b[2] + pad || lat < b[1] - pad || lat > b[3] + pad) continue;
        const coords = f.geometry?.coordinates;
        if (f.geometry?.type === 'LineString' && coords) {
          for (let k = 0; k < coords.length - 1; k += 1) {
            const [x1, y1] = this.lngLatToPixel(coords[k][0], coords[k][1]);
            const [x2, y2] = this.lngLatToPixel(coords[k + 1][0], coords[k + 1][1]);
            if (distToSegmentSq(px, py, x1, y1, x2, y2) <= 36) {
              const p = f.properties || {};
              return {
                ...this._waterText(p, p.l && [p.l, 'km']),
                lat,
                lng
              };
            }
          }
        }
      }
      for (const f of this.viewportWaterways.polys) {
        const b = f._bbox;
        if (!b || lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3]) continue;
        const g = f.geometry;
        const hit = g?.type === 'Polygon'
          ? pointInPolygonCoords(lng, lat, g.coordinates)
          : g?.type === 'MultiPolygon' && g.coordinates.some(poly => pointInPolygonCoords(lng, lat, poly));
        if (hit) {
          const p = f.properties || {};
          return {
            ...this._waterText({ ...p, w: p.w || 'water' }, p.a && [p.a, 'km²']),
            lat,
            lng
          };
        }
      }
      return null;
    }

    _handleHover(px, py, lng, lat) {
      const pilot = this._hitTestPilot(px, py);
      const nextPilotId = pilot ? pilot.id : null;
      if (nextPilotId !== this.hoveredPilotId) {
        this.hoveredPilotId = nextPilotId;
        this.scheduleRender();
      }
      if (pilot) {
        this.canvas.style.cursor = 'pointer';
        this._showTooltip(px, py, `${pilot.label} · ${this.language === 'bn' ? 'খুলতে ক্লিক করুন' : 'click to open'}`);
        return;
      }

      const drawHit = this._hitTestDrawGroups(px, py);
      if (drawHit && drawHit.tooltip) {
        this.canvas.style.cursor = 'pointer';
        this._showTooltip(px, py, drawHit.tooltip);
        return;
      }

      const geoHit = this._hitTestGeoLayers(px, py, lng, lat);
      if (geoHit) {
        this.canvas.style.cursor = geoHit.popup ? 'pointer' : '';
        if (geoHit.tooltip) {
          this._showTooltip(px, py, geoHit.tooltip);
          return;
        }
      } else {
        const vwHit = this._hitTestViewportWaterways(px, py, lng, lat);
        if (vwHit) {
          this.canvas.style.cursor = 'pointer';
          this._showTooltip(px, py, vwHit.tooltip);
          return;
        }
        this.canvas.style.cursor = '';
      }

      const regionIdx = this._hitTestBasemapRegion(lng, lat);
      if (regionIdx !== this.hoveredRegionIndex) {
        this.hoveredRegionIndex = regionIdx;
        this.scheduleRender();
      }
      if (regionIdx >= 0) {
        const name = this._upazilaName(regionIdx);
        if (name) {
          this._showTooltip(px, py, `${name} · ${this.language === 'bn' ? 'বাংলাদেশ' : 'Bangladesh'}`);
          return;
        }
      }
      this.tooltipEl.hidden = true;
    }

    _handleClick(px, py, originalEvent) {
      const [lng, lat] = this.pixelToLngLat(px, py);
      // Only intercept clicks exclusively for drawing listeners when drawing mode is active
      if (this.clickListeners.size > 0 && !this.doubleClickZoomEnabled) {
        const eventPayload = { latlng: { lat, lng }, originalEvent };
        this.clickListeners.forEach(handler => handler(eventPayload));
        return;
      }

      const pilot = this._hitTestPilot(px, py);
      if (pilot) {
        this.closePopup();
        if (typeof this.options.onPilotSelect === 'function') {
          this.options.onPilotSelect(pilot);
        } else {
          this.setView(pilot.center, Number(pilot.map_zoom) || 12, { animate: true });
        }
        return;
      }

      const drawHit = this._hitTestDrawGroups(px, py);
      if (drawHit && drawHit.popup) {
        this.openPopup(drawHit.lat, drawHit.lng, drawHit.popup);
        return;
      }

      const geoHit = this._hitTestGeoLayers(px, py, lng, lat);
      if (geoHit && geoHit.popup) {
        this.openPopup(geoHit.lat, geoHit.lng, geoHit.popup);
        return;
      }

      const vwHit = this._hitTestViewportWaterways(px, py, lng, lat);
      if (vwHit && vwHit.popup) {
        this.openPopup(vwHit.lat, vwHit.lng, vwHit.popup);
        return;
      }

      this.closePopup();
    }
  }

  window.CanalWatchMap = CanalWatchMap;
})();
