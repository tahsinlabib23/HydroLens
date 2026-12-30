import { MAP_COLOURS } from '../layerCatalog.ts';
import type { MapClass } from './mapCamera.ts';
import { pixelsPerUnit, viewOf, type View } from './geo.ts';
import { WATERWAYS_FROM, WATER_SEEN_FROM } from './mapRivers.ts';
import { onScreen } from './sheets.ts';

const NIGHT = { ground: '#04100f', land: '#0b2023', landEdge: '#17393d', water: '#134b55', waterEdge: '#2b7a84', wetland: 'rgba(95, 201, 166, 0.14)' };

/** The ground where no picture shows it, the lines of rivers and canals, and the borders of an upazila. */
export function withGround(Base: MapClass): MapClass {
  class GroundMap extends Base {
    _drawGround(ctx: CanvasRenderingContext2D, view: View): boolean {
      ctx.fillStyle = NIGHT.ground;
      ctx.fillRect(0, 0, view.width, view.height);
      const lit = this.highlightedRegionIndex;
      this.highlightedRegionIndex = -1; // drawn in our colours by _drawRegions
      super._renderBasemap(ctx, this._viewBbox());
      this.highlightedRegionIndex = lit;
      if (this.observed) {
        const [w, n, e, s] = this.observed.box;
        ctx.imageSmoothingEnabled = view.zoom < 15;
        ctx.drawImage(this.observed.canvas, w * view.k + view.tx, n * view.k + view.ty, (e - w) * view.k, (s - n) * view.k);
      }
      return true;
    }

    /** Land, water and wetlands for the ground we draw ourselves, in the colours of the night. */
    _renderBasemapToCache(detail: boolean) {
      const cw = Math.max(1, Math.round(this.width * 1.5));
      const ch = Math.max(1, Math.round(this.height * 1.5));
      const dpr = this.dpr || 1;
      this._baseCanvas.width = Math.round(cw * dpr);
      this._baseCanvas.height = Math.round(ch * dpr);
      const ctx: CanvasRenderingContext2D = this._baseCtx;
      this._syncProjection();
      const view = viewOf(this.center[0], this.center[1], this.zoom, cw, ch);
      const { k } = view;
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * view.tx, dpr * view.ty);
      ctx.lineJoin = 'round';
      const paths = this.basemap.paths;
      const near = detail ? this.viewportWaterways.paths : null;
      const close = this.zoom >= 11.5; // the borders are simplified: close in, their gaps are closed with land colour
      const metre = pixelsPerUnit(this.zoom) * 0.0072;
      ctx.lineWidth = (close ? Math.max(3, 400 * metre) : 0.8) / k;
      ctx.fillStyle = NIGHT.land;
      ctx.strokeStyle = close ? NIGHT.land : NIGHT.landEdge;
      for (const path of [paths.regionsEvenPath, paths.regionsOddPath]) {
        ctx.fill(path, 'evenodd');
        ctx.stroke(path);
      }
      const area = (path: Path2D | null, fill: string, edge: string) => {
        if (!path) return;
        ctx.fillStyle = fill;
        ctx.strokeStyle = edge;
        ctx.lineWidth = 0.8 / k;
        ctx.fill(path, 'nonzero');
        ctx.stroke(path);
      };
      area(near ? near.wetlandPath : paths.waterWetlandPath, NIGHT.wetland, 'rgba(95, 201, 166, 0.3)');
      area(near ? near.openWaterPath : paths.waterOpenPath, NIGHT.water, NIGHT.waterEdge);
      area(near ? near.canalAreaPath : paths.waterCanalPath, NIGHT.water, NIGHT.waterEdge);
      this._baseCache = {
        centerWorld: [...this._frameCenterWorld], zoom: this.zoom, worldScale: this._frameScale, cw, ch, dpr, useViewportDetail: detail,
        viewportSeq: this.viewportWaterways.seq, showRivers: this.showNationalRivers, showCanals: this.showNationalCanals,
      };
      this._baseCacheDirty = false;
    }

    /** Rivers and canals that are too narrow to be seen in the picture: a pale line in a soft dark bed. */
    _drawWaterways(ctx: CanvasRenderingContext2D, view: View) {
      if (!this.shown['osm-waterways']) return;
      const { zoom } = view;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const draw = (path: Path2D | null | undefined, width: number, alpha: number, double = false) => {
        if (!path) return;
        const shown = onScreen(path, view);
        ctx.strokeStyle = 'rgb(3, 20, 23)';
        ctx.globalAlpha = 0.32;
        ctx.lineWidth = width + 2.6;
        ctx.stroke(shown);
        ctx.strokeStyle = MAP_COLOURS.water;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.stroke(shown);
        if (double) {
          ctx.strokeStyle = '#0c4a55';
          ctx.globalAlpha = 0.95;
          ctx.lineWidth = width - 2.2;
          ctx.stroke(shown);
        }
        ctx.globalAlpha = 1;
      };
      const grow = Math.max(0, zoom - 11);
      if (zoom < WATERWAYS_FROM) {
        if (!this.basemap) return;
        if (zoom >= 9.4) draw(this.basemap.paths.canalsPath, 0.6, 0.22);
        const rivers = (zoom >= WATER_SEEN_FROM && this.narrow?.river) || this.basemap.paths.osmRiversPath;
        draw(rivers, zoom < 7.6 ? 0.6 : 0.9, zoom < 7.6 ? 0.36 : 0.46);
        return;
      }
      if (!this.narrow) return;
      const { river, canal, tidal_channel: tidal, stream, drain, ditch } = this.narrow as Record<string, Path2D>;
      if (zoom >= 13) for (const path of [drain, ditch]) draw(path, 1 + grow * 0.15, 0.55);
      if (zoom >= 11) draw(stream, 0.8 + grow * 0.25, 0.45);
      const wide = zoom >= 13 ? Math.min(12, 3.8 * 1.24 ** (zoom - 13)) : 1 + grow * 0.6;
      for (const path of [canal, tidal]) if (zoom >= 10.2) draw(path, wide, zoom >= 13 ? 0.85 : 0.6, zoom >= 13);
      draw(river, zoom >= 13 ? Math.min(14, 4.6 * 1.28 ** (zoom - 13)) : 1 + grow * 0.6, zoom >= 13 ? 0.8 : 0.5, zoom >= 13);
    }

    /** The upazila under the pointer or found by the search. */
    _drawRegions(ctx: CanvasRenderingContext2D, view: View) {
      const regions = this.basemap?.regions || [];
      const found = regions[this.highlightedRegionIndex]?._path2d;
      const pointed = this.zoom < 11.5 && this.hoveredRegionIndex !== this.highlightedRegionIndex ? regions[this.hoveredRegionIndex]?._path2d : null;
      if (pointed) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
        ctx.lineWidth = 1;
        ctx.stroke(onScreen(pointed, view));
      }
      if (found) {
        const path = onScreen(found, view);
        ctx.fillStyle = 'rgba(245, 166, 35, 0.1)';
        ctx.fill(path, 'evenodd');
        ctx.strokeStyle = 'rgba(3, 14, 15, 0.7)';
        ctx.lineWidth = 4.4;
        ctx.stroke(path);
        ctx.strokeStyle = MAP_COLOURS.place;
        ctx.lineWidth = 1.8;
        ctx.stroke(path);
      }
    }
  }
  return GroundMap as unknown as MapClass;
}
