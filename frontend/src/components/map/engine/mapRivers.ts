import type { MapClass } from './mapCamera.ts';
import { guideLine, waterCells } from './flowPlan.ts';
import { ASKED, holds, latOf, lngOf, meets, shapeOf, type AskedView, type Box, type Shape, type View } from './geo.ts';
import type { Streams } from './streams.ts';

const FLOW_CELL = 3; // pixels
export const WATERWAYS_FROM = 10.8; // from this zoom the server gives the rivers and canals of the part in view; farther out the answer would be 20 MB
export const WATER_SEEN_FROM = 8.4; // farther out even the big rivers are only a few pixels wide

export interface Waterway {
  shape: Shape;
  kind: string;
  name: string;
  kilometres: number;
  properties: any;
}

/** The rivers and canals in view, and which way they run. */
export function withRivers(Base: MapClass): MapClass {
  class RiverMap extends Base {
    async _fetchViewportWaterways() {
      const before = this.viewportWaterways.seq;
      // the part /bangladesh-map.js asks for: the view and 45 % more on each side
      const [w, s, e, n] = this._viewBbox();
      const [padX, padY] = [(e - w) * 0.45, (n - s) * 0.45];
      const asking: AskedView = { bbox: [w - padX, s - padY, e + padX, n + padY], zoom: this.zoom };
      this.asking = asking;
      await super._fetchViewportWaterways();
      if (this.asking === asking) this.asking = null;
      const { seq, lines, polys } = this.viewportWaterways;
      if (this.gone || seq === before) return;
      this.waterways = this._waterwaysOf(lines);
      this.pools = this._waterwaysOf(polys);
      this._planSoon();
      this._touch();
    }

    _waterwaysOf(features: any[]): Waterway[] {
      return features.flatMap((f: any) => {
        const shape = shapeOf(f.geometry);
        const p = f.properties || {};
        return shape ? [{ shape, kind: String(p.w || ''), name: '', kilometres: Number(p.l) || 0, properties: p }] : [];
      });
    }

    _runFlow() {
      this.flow.run(Boolean(this.active && this.shown.flow), Boolean(this.still));
    }

    _planSoon() {
      window.clearTimeout(this.planTimer);
      if (this.gone) return;
      this.planTimer = window.setTimeout(() => void this._plan(), 160);
    }

    async _plan() {
      try {
        await this._findStreams();
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) throw error; // the map moved on: the next plan is on its way
      }
    }

    /** Finds out where the strokes glide and which mapped lines are worth drawing in this view. */
    async _findStreams() {
      if (!this.active || !this.sized || this._isInteracting || !(this.shown.flow || this.shown['osm-waterways'])) return;
      const view: View = this._view();
      const near = this._hasDetail(view);
      const seen = view.zoom >= WATER_SEEN_FROM;
      if (near ? !this.waterways.length : !this.basemap) return;
      const key = `${Math.round(view.zoom * 1.5)}|${near ? this.viewportWaterways.seq : 'country'}|${this.waterCount}`;
      const [w, n, e, s] = view.box;
      const inside = this.planned && w >= this.planned.box[0] && n >= this.planned.box[1] && e <= this.planned.box[2] && s <= this.planned.box[3];
      if (inside && this.planned.key === key) return;
      this.planStop?.abort();
      const stop = (this.planStop = new AbortController());
      const box: Box = [w - (e - w) * 0.28, n - (s - n) * 0.28, e + (e - w) * 0.28, s + (s - n) * 0.28];
      const cell = FLOW_CELL / view.k;
      const cols = Math.ceil((box[2] - box[0]) / cell);
      const rows = Math.ceil((box[3] - box[1]) / cell);

      let ways: Waterway[] = this.waterways;
      if (!near) ways = view.zoom >= WATERWAYS_FROM ? [...this._countryRivers(0), ...this._countryCanals()] : this._countryRivers(seen ? 0 : 45);
      const least = 2 / view.k;
      const lat = latOf((n + s) / 2);
      const used = ways.filter((way) => meets(way.shape.box, box));
      const lines = used.map((way) => {
        const long = view.zoom >= 11.6 ? 0 : view.zoom >= 11 ? 6 : view.zoom >= 9.6 ? 18 : 40; // farther out only on the longer rivers
        const strokes = way.kind === 'river' ? way.kilometres > long : view.zoom >= (/canal|tidal/.test(way.kind) ? 12.5 : 15);
        return guideLine(way.shape.parts[0], way.kind, way.kilometres, lat, least, strokes);
      });
      const pools: Waterway[] = near ? this.pools : this._countryPools();
      const banks = pools.filter((p) => p.kind === 'riverbank').map((p) => ({ shape: p.shape, squareKm: Number(p.properties.a) || 0 }));
      const whole: Box = [box[0], box[1], box[0] + cols * cell, box[1] + rows * cell];
      // a piece of the satellite picture that cannot be read leaves the water unknown; the rivers are drawn all the same
      const unknown = (error: unknown) => {
        if (stop.signal.aborted) throw error;
        return null;
      };
      const water = seen ? await waterCells(whole, cols, rows, banks, this.observed, stop.signal).catch(unknown) : null;
      if (stop.signal.aborted || this.gone) return;
      const streams: Streams | null = await this.finder.find({ west: box[0], north: box[1], cols, rows, cell, water, lines, apart: 6 / FLOW_CELL, seed: 7 });
      if (!streams || stop.signal.aborted || this.gone) return;
      this.planned = { key, box };
      this.flow.show(streams);
      const paths: Record<string, Path2D> = {};
      const { points, starts, of } = streams.lines;
      of.forEach((line, i) => {
        const { kind } = used[line];
        const path = (paths[kind] ??= new Path2D());
        path.moveTo(points[starts[i] * 2], points[starts[i] * 2 + 1]);
        for (let p = starts[i] + 1; p < starts[i + 1]; p++) path.lineTo(points[p * 2], points[p * 2 + 1]);
      });
      this.narrow = seen ? paths : null;
      this._touch();
    }

    /** Has the server's list for the part in view arrived? Until then the rivers and canals of the country's list are shown. */
    _hasDetail(view: View): boolean {
      const box = this.viewportWaterways.bbox;
      if (view.zoom < WATERWAYS_FROM || !box || !this.waterways.length) return false;
      const [w, n, e, s] = view.box;
      const [west, south, east, north] = ASKED; // it is never asked about more than the country
      return box[0] <= Math.max(west, lngOf(w)) && box[3] >= Math.min(north, latOf(n)) && box[2] >= Math.min(east, lngOf(e)) && box[1] <= Math.max(south, latOf(s));
    }

    /** The rivers of the whole country that are at least so many kilometres long. */
    _countryRivers(least: number): Waterway[] {
      this.basemapRivers ??= this._waterwaysOf((this.basemap?.osmRivers || []).map((f: any) => ({ geometry: f.geometry, properties: { ...f.properties, w: 'river' } })));
      return this.basemapRivers.filter((r: Waterway) => r.kilometres >= least);
    }

    /** The search of the map knows places and rivers; the canals the map has by name come from here. */
    searchRegions(query: string, limit = 8): any[] {
      const found: any[] = super.searchRegions(query, limit);
      const plain = (text: unknown) => String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
      const wanted = plain(query);
      if (wanted.length < 2 || found.length >= limit) return found;
      const seen = new Set(found.map((item) => plain(item.name)));
      for (const feature of this.basemap?.canals || []) {
        const p = feature.properties || {};
        const names = [p.name, p.name_en, p.name_bn, p.n].filter((name) => typeof name === 'string' && name.trim());
        if (!names.some((name) => plain(name).includes(wanted))) continue;
        const name = (this.language === 'bn' && p.name_bn) || names[0];
        if (seen.has(plain(name)) || !feature._bbox) continue;
        seen.add(plain(name));
        const [west, south, east, north] = Array.isArray(feature._bbox) ? feature._bbox : [feature._bbox.minLng, feature._bbox.minLat, feature._bbox.maxLng, feature._bbox.maxLat];
        found.push({ kind: 'canal', name, subtitle: '', center: [(west + east) / 2, (south + north) / 2] });
        if (found.length >= limit) break;
      }
      return found;
    }

    _countryCanals(): Waterway[] {
      return (this.basemapCanals ??= this._waterwaysOf(this.basemap?.canals || []));
    }

    _countryPools(): Waterway[] {
      return (this.basemapPools ??= this._waterwaysOf((this.basemap?.waterPolygons || []).filter((f: any) => f.properties?.w === 'riverbank')));
    }

    /** Asks for the rivers and canals in view, unless they are here or already on their way (an answer is up to 2 MB). */
    _scheduleViewportWaterwaysFetch() {
      if (this.zoom < WATERWAYS_FROM) return;
      const view = this._viewBbox();
      const here = holds(this.viewportWaterways, view, this.zoom);
      if (!here && !holds(this.asking, view, this.zoom)) return super._scheduleViewportWaterwaysFetch();
      window.clearTimeout(this._viewportFetchTimer);
      this._viewportFetchTimer = null;
      if (here && this.asking && !holds(this.asking, view, this.zoom)) {
        // back where the map was: the answer for the other part must not replace what is shown
        this._viewportFetchSeq += 1;
        this._viewportFetchController?.abort();
        this.asking = null;
      }
    }
  }
  return RiverMap as unknown as MapClass;
}
