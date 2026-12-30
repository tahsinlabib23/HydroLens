import type { MapInsets } from '../mapTypes';
import { flatX, flatY, latOf, lngOf, pixelsPerUnit, type View } from './geo.ts';

/** The engine's classes are built on /bangladesh-map.js, which has no types. */
export type MapClass = new (...args: any[]) => any;

/** Where the map should look: a spot, or a box that has to fit in. */
type Goal =
  | { lat: number; lng: number; zoom: number; /** chosen from a list: it is also what is picked */ picked?: boolean }
  | { south: number; west: number; north: number; east: number; margin: number; closest: number };

const COUNTRY: Goal = { south: 20.55, west: 88.0, north: 26.66, east: 92.72, margin: 18, closest: 7.75 };

/** Where the map looks, always in the part that no panel covers, and the keyboard. */
export function withCamera(Base: MapClass): MapClass {
  class CameraMap extends Base {
    /** The part of the map that no panel covers. `least`: a lower strip than this share of the height counts as nothing. */
    _free(least = 0.22) {
      const { width, height } = this;
      let { top, right, bottom, left } = this.insets as MapInsets;
      // a panel over the whole map leaves nothing to centre in: use the map itself
      if (width - left - right < width * 0.3) left = right = 0;
      if (height - top - bottom < height * least) top = bottom = 0;
      return { left, top, right: width - right, bottom: height - bottom, x: (left + width - right) / 2, y: (top + height - bottom) / 2 };
    }

    /** The middle of the map that puts a spot into the middle of the free part. */
    _middleFor(x: number, y: number, zoom: number): [lat: number, lng: number] {
      const free = this._free();
      const k = pixelsPerUnit(zoom);
      return [latOf(y - (free.y - this.height / 2) / k), lngOf(x - (free.x - this.width / 2) / k)];
    }

    /** Looks at something and remembers it, so that a turned phone or a new panel does not lose it. */
    go(goal: Goal, smooth = true) {
      this.goal = goal;
      this.moved = false;
      if (!this.sized) return; // hidden: done when the map is shown (resize)
      const [centre, zoom] = this._cameraFor(goal);
      const k = pixelsPerUnit(zoom);
      const off = Math.hypot(flatX(centre[1]) - flatX(this.center[1]), flatY(centre[0]) - flatY(this.center[0])) * k;
      if (off < 1 && Math.abs(zoom - this.zoom) < 0.01) return;
      this._look(centre, zoom, smooth && !this.still && this.active);
    }

    _cameraFor(goal: Goal): [[number, number], number] {
      if ('lat' in goal) return [this._middleFor(flatX(goal.lng), flatY(goal.lat), goal.zoom), goal.zoom];
      const free = this._free();
      const [w, n, e, s] = [flatX(goal.west), flatY(goal.north), flatX(goal.east), flatY(goal.south)];
      const fits = Math.min((free.right - free.left - goal.margin * 2) / (e - w), (free.bottom - free.top - goal.margin * 2) / (s - n));
      const zoom = Math.max(this.options.minZoom, Math.min(goal.closest, Math.floor((10 + Math.log2(Math.max(fits, 0.001))) * 4) / 4));
      return [this._middleFor((w + e) / 2, (n + s) / 2, zoom), zoom];
    }

    _look(centre: [number, number], zoom: number, smooth: boolean) {
      super.setView(centre, zoom, { animate: smooth });
    }

    showCountry(smooth = true) {
      this.highlightedRegionIndex = -1;
      this.go(COUNTRY, smooth);
    }

    /** The "0" key of the classic engine. */
    fitBangladesh() {
      this.showCountry();
      return this;
    }

    /** A place found by the search. */
    showFound(item: any) {
      this.highlightedRegionIndex = -1;
      if (item.kind === 'adm3' && Number.isInteger(item.index)) {
        this.highlightedRegionIndex = item.index;
        const [west, south, east, north] = item.bbox || [];
        if ([west, south, east, north].every(Number.isFinite)) this.go({ west, south, east, north, margin: 42, closest: 11.25 });
        else if (Array.isArray(item.center)) this.go({ lat: item.center[1], lng: item.center[0], zoom: 10.5 });
      } else if (Array.isArray(item.center)) {
        const zoom = ({ river: 9.25, division: 8.5, district: 9.5, city: 11.5, upazila: 11, town: 12.5, union: 12.5 } as Record<string, number>)[item.kind] || 11;
        this.go({ lat: item.center[1], lng: item.center[0], zoom });
      }
      this.scheduleRender();
    }

    setInsets(insets: MapInsets) {
      const old: MapInsets = this.insets;
      if (old.top === insets.top && old.right === insets.right && old.bottom === insets.bottom && old.left === insets.left) return;
      this.insets = insets;
      this.container.style.setProperty('--inset-bottom', `${insets.bottom}px`);
      this.container.style.setProperty('--inset-left', `${insets.left}px`);
      this.scheduleRender();
      if (this._spotInHand()) this._keepPickedClear();
      else if (this.goal && !this.moved && this.sized) {
        // a panel opened: move only when what is shown would no longer be near the middle of what is left
        const free = this._free();
        const view: View = this._view();
        const goal: Goal = this.goal;
        const x = ('lat' in goal ? flatX(goal.lng) : (flatX(goal.west) + flatX(goal.east)) / 2) * view.k + view.tx;
        const y = ('lat' in goal ? flatY(goal.lat) : (flatY(goal.north) + flatY(goal.south)) / 2) * view.k + view.ty;
        const far = Math.abs(x - free.x) > (free.right - free.left) * 0.14 || Math.abs(y - free.y) > (free.bottom - free.top) * 0.14;
        if (far) this.go(goal);
      }
    }

    /** What the open card is about: the picked thing, or the spot that is being checked. */
    _spotInHand(): [lng: number, lat: number] | null {
      const scan = this.drawn?.scan;
      return this.picked?.at ?? (scan ? [scan.lon, scan.lat] : null);
    }

    _keepPickedClear() {
      const spot = this._spotInHand();
      if (!spot || !this.sized) return;
      // still on the way to it: go on, to the middle of what is free now
      if (!this.moved && this.goal?.picked) return this.go(this.goal);
      const free = this._free(0.06); // above a long card a low strip is enough to show one spot
      const view: View = this._view();
      const x = flatX(spot[0]) * view.k + view.tx;
      const y = flatY(spot[1]) * view.k + view.ty;
      const edge = Math.min(56, (free.right - free.left) / 4, (free.bottom - free.top) / 4);
      const dx = x < free.left + edge ? x - free.left - edge : x > free.right - edge ? x - free.right + edge : 0;
      const dy = y < free.top + edge ? y - free.top - edge : y > free.bottom - edge ? y - free.bottom + edge : 0;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      this._look([latOf((view.height / 2 + dy - view.ty) / view.k), lngOf((view.width / 2 + dx - view.tx) / view.k)], this.zoom, !this.still);
    }

    /** From now on the person decides where the map looks. */
    _taken() {
      this.moved = true;
    }

    zoomBy(steps: 1 | -1) {
      this._taken();
      if (steps > 0) this.zoomIn();
      else this.zoomOut();
    }

    _onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.pickCentre();
        return;
      }
      if (event.key === 'Escape') {
        if (this.picked) this.calls.onPick(null);
        return;
      }
      if (/^(Arrow|[+=\-_]$)/.test(event.key)) this._taken();
      super._onKeyDown(event);
    }
  }
  return CameraMap as unknown as MapClass;
}
