import { localise, say } from '../../../i18n/localise.ts';
import { cardFor, hoverText } from '../featureCards.ts';
import { markOf } from '../layerCatalog.ts';
import type { MapPick } from '../mapTypes';
import { distanceTo, isInside, latOf, lngOf, type View } from './geo.ts';
import type { MapClass } from './mapCamera.ts';
import { WATER_SEEN_FROM, type Waterway } from './mapRivers.ts';
import { thingAt, type Sheet, type Thing } from './sheets.ts';
import { flagAt, placeAt, reportAt, type PlaceSign, type ReportSign } from './signs.ts';

const TAP_REACH = 14;
const POINTER_REACH = 7;

/** What lies under the pointer, and what a press on it does. */
export function withPointing(Base: MapClass): MapClass {
  class PointingMap extends Base {
    _waterwayAt(px: number, py: number, reach: number): Thing | null {
      if (this.zoom < WATER_SEEN_FROM || !this.shown['osm-waterways']) return null;
      const close = this._hasDetail(this._view());
      const view: View = this._view();
      const x = (px - view.tx) / view.k;
      const y = (py - view.ty) / view.k;
      const near = reach / view.k;
      let found: Waterway | null = null;
      let least = near;
      for (const way of (close ? this.waterways : this._countryRivers(0)) as Waterway[]) {
        const [w, n, e, s] = way.shape.box;
        if (x < w - near || x > e + near || y < n - near || y > s + near) continue;
        const away = distanceTo(way.shape, x, y);
        if (away < least) [least, found] = [away, way];
      }
      if (!found) found = ((close ? this.pools : this._countryPools()) as Waterway[]).find(({ shape: { box }, shape }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && isInside(shape, x, y)) || null;
      if (!found) return null;
      const { shape, properties: p, kind } = found;
      const [w, n, e, s] = shape.box;
      return {
        key: `waterway:${Math.round(w * 50)}:${Math.round(n * 50)}:${p.n || kind}`,
        layer: 'osm-waterways',
        index: -1,
        // the same words as the backend's richer list of the open place uses
        properties: { waterway: kind, name_en: p.n, name: p.bn || p.n, length_km: p.l || undefined, area_km2: p.a || undefined },
        shape,
        mark: shape.kind === 'area' ? { ...markOf('osm-waterways'), mark: 'outline' } : markOf('osm-waterways'),
        size: Math.max(e - w, s - n),
        spot: [x, y],
      };
    }

    _thingAt(px: number, py: number, reach: number): Thing | null {
      const flag = flagAt(this.flags, this._view(), px, py);
      if (flag) return flag;
      const pressable = [...this.sheets.values()].filter((s: Sheet) => this.shown[s.layer]);
      const mapped = this.sheets.get('osm-waterways');
      const thing = thingAt(pressable.filter((s: Sheet) => s !== mapped), this._view(), px, py, reach);
      // the borders cover everything: a river inside them is the better answer
      if (thing && thing.layer !== 'admin-boundaries' && thing.layer !== 'osm-wetlands') return thing;
      const way = (mapped && this.shown['osm-waterways'] && thingAt([mapped], this._view(), px, py, reach)) || this._waterwayAt(px, py, reach);
      if (way && !(thing && way.shape.kind === 'area')) return way;
      return thing;
    }

    _context(thing: Thing) {
      const p = thing.properties;
      let nameBn: string | null = null;
      if (thing.layer === 'admin-boundaries' && p.shapeName) {
        let least = 0.4;
        const [lng, lat] = [lngOf(thing.spot[0]), latOf(thing.spot[1])];
        for (const label of this.placeLabels || []) {
          if (label.name_en !== p.shapeName || !label.name_bn) continue;
          const away = Math.hypot(label.lon - lng, label.lat - lat);
          if (away < least) [least, nameBn] = [away, label.name_bn];
        }
      }
      return { module: this.module, check: this.check, index: thing.index, collection: this.sheets.get(thing.layer)?.collection, nameBn, simple: this.simple };
    }

    _handleHover(px: number, py: number, lng: number, lat: number) {
      const view: View = this._view();
      this.pointerAt = [lat, lng];
      let text = '';
      let place: PlaceSign | null = null;
      let report: ReportSign | null = null;
      let thing: Thing | null = null;
      let region = -1;
      const told = this.drawnTold.find((t: { x: number; y: number }) => Math.hypot(t.x - px, t.y - py) < 13);
      const drawing = this.drawn && this.drawn.drawMode !== 'none';
      if (told) text = told.text;
      else if (!drawing) {
        place = placeAt(this.placed, view, px, py);
        if (!place && this.shown['field-reports']) report = reportAt(this.reports, view, px, py);
        if (place) text = place.region.id === this.openId && this.zoom > 10 ? place.name : `${place.name} · ${say('press to open', 'খুলতে চাপুন')}`;
        else if (report) text = hoverText('field-reports', report.report);
        else {
          thing = this._thingAt(px, py, POINTER_REACH);
          if (thing) text = hoverText(thing.index < 0 ? 'waterway' : thing.layer, thing.properties, this._context(thing));
          else {
            region = this.basemap && this.zoom < 11.5 ? this._regionAt(lng, lat) : -1;
            const name = this._upazilaName(region);
            if (name) text = say(`${name} upazila`, `${name} উপজেলা`);
          }
        }
      }
      const changed = this.pointed?.key !== thing?.key || this.hoveredPilotId !== (place?.region.id ?? null) || this.pointedReport !== (report?.report.id ?? null) || this.hoveredRegionIndex !== region;
      this.pointed = thing;
      this.hoveredPilotId = place?.region.id ?? null;
      this.pointedReport = report?.report.id ?? null;
      this.hoveredRegionIndex = region;
      this.canvas.style.cursor = drawing ? 'crosshair' : place || report || thing ? 'pointer' : '';
      this._showTooltip(px, py, text);
      if (changed) this.scheduleRender();
      else this._updateScaleBar();
    }

    /** The classic test needs its own ground; ours works on every ground. */
    _regionAt(lng: number, lat: number): number {
      const kept = this.options.showBasemap;
      this.options.showBasemap = true;
      const index = this._hitTestBasemapRegion(lng, lat);
      this.options.showBasemap = kept;
      return index;
    }

    _pointerGone() {
      this.pointed = null;
      this.pointerAt = null;
      this.hoveredPilotId = null;
      this.pointedReport = null;
      this.hoveredRegionIndex = -1;
      this.tooltipEl.hidden = true;
      this.scheduleRender();
    }

    _handleClick(px: number, py: number, event?: any) {
      const [lng, lat] = this.pixelToLngLat(px, py);
      if (this.drawn && this.drawn.drawMode !== 'none') {
        this.calls.onPress([Number(lng.toFixed(7)), Number(lat.toFixed(7))]);
        return;
      }
      this.tooltipEl.hidden = true;
      if (this.goal?.picked) this.goal = { ...this.goal, picked: false }; // now something else may be picked
      const view: View = this._view();
      const place = placeAt(this.placed, view, px, py);
      if (place && !(place.region.id === this.openId && this.zoom > 10)) {
        this.calls.onPlace(place.region);
        return;
      }
      if (place) {
        const card = cardFor('places', place.region);
        if (card) this.calls.onPick({ key: `places:${place.region.id}`, layer: 'places', at: [place.region.center[1], place.region.center[0]], card });
        return;
      }
      const report = this.shown['field-reports'] ? reportAt(this.reports, view, px, py) : null;
      if (report) {
        const card = cardFor('field-reports', report.report);
        if (card) this.calls.onPick({ key: `field-reports:${report.report.id}`, layer: 'field-reports', at: [lngOf(report.x), latOf(report.y)], card });
        return;
      }
      const finger = event?.pointerType === 'touch' || event?.pointerType === 'pen' || window.matchMedia('(pointer: coarse)').matches;
      const thing = this._thingAt(px, py, finger ? TAP_REACH : POINTER_REACH);
      const way = thing && thing.index < 0;
      const card = thing ? cardFor(way ? 'waterway' : thing.layer, thing.properties, this._context(thing)) : null;
      if (!thing || !card) {
        this.calls.onPick(null);
        return;
      }
      if (way) {
        const { length_km: length, area_km2: area } = thing.properties;
        if (length) card.facts.push([say('Length on the map', 'মানচিত্রে দৈর্ঘ্য'), say(`${Number(length).toFixed(1)} km`, String(localise(`${Number(length).toFixed(1)} km`)))]);
        else if (area) card.facts.push([say('Size on the map', 'মানচিত্রে আয়তন'), say(`${Number(area).toFixed(2)} km²`, `${localise(Number(area).toFixed(2))} বর্গকিলোমিটার`)]);
      }
      this.pressedWay = thing.layer === 'osm-waterways' ? thing : null;
      const small = thing.shape.kind === 'area' && thing.size * view.k < 60;
      this.calls.onPick({ key: thing.key, layer: way ? 'waterway' : thing.layer, at: small ? [lngOf(thing.spot[0]), latOf(thing.spot[1])] : [lng, lat], card });
    }

    /** The marked spot with this number in the check's list, as if it had been pressed. */
    pickOf(index: number): MapPick | null {
      for (const layer of ['water-loss', 'new-water'] as const) {
        const thing: Thing | undefined = this.sheets.get(layer)?.things.find((t: Thing) => t.index === index);
        const card = thing && cardFor(layer, thing.properties, this._context(thing));
        if (card) return { key: thing.key, layer, at: [lngOf(thing.spot[0]), latOf(thing.spot[1])], card };
      }
      return null;
    }

    /** Like a press in the middle of the free part of the map, where the cross is. */
    pickCentre() {
      const free = this._free();
      this._handleClick(free.x, free.y);
    }
  }
  return PointingMap as unknown as MapClass;
}
