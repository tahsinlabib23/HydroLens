import type { View } from './view.ts';

/** How close and how far the camera can go, as a share of its resting distance. */
const ZOOM = { near: 0.55, far: 2.6 };
const REST_SECONDS = 4.5;
const DRIFT = { lon: 1.5, lat: 0.5, seconds: 46 };

interface Wishes {
  /** degrees of turning per pixel of dragging */
  scale: () => { perPixel: number; tilt: number };
  /** during a flight the globe cannot be turned */
  busy: () => boolean;
  changed: () => void;
  hover: (x: number | null, y: number | null) => void;
  press: (x: number, y: number, finger: boolean) => void;
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** Turning and zooming by hand: with run-out, with soft limits, and with a quiet way back after a pause. */
export class Handling {
  lon: number;
  lat: number;
  zoom: number;
  zoomTo: number;
  speed: [number, number];
  touched: number;
  held: boolean;
  drift: number;
  returning: boolean;
  /** how far the globe can be turned, in degrees: Bangladesh stays at the edge of the screen */
  limit: number;

  constructor() {
    this.lon = 0;
    this.lat = 0;
    this.zoom = 1;
    this.zoomTo = 1;
    this.speed = [0, 0];
    this.touched = -Infinity;
    this.held = false;
    this.drift = 0;
    this.returning = false;
    this.limit = 20;
  }

  /** Go back to Bangladesh now instead of after the pause. */
  turnBack() {
    this.returning = true;
    this.speed = [0, 0];
  }

  turn(lon: number, lat: number) {
    // the closer to the limit, the harder it turns
    const give = (at: number, step: number, limit: number) => (Math.sign(step) === Math.sign(at) ? step * (1 - (at / limit) ** 2) : step);
    const high = this.limit * 0.6;
    this.lon = clamp(this.lon + give(this.lon, lon, this.limit), -this.limit, this.limit);
    this.lat = clamp(this.lat + give(this.lat, lat, high), -high, high);
  }

  zoomBy(factor: number) {
    this.zoomTo = clamp(this.zoomTo * factor, ZOOM.near, ZOOM.far);
  }

  /** The resting view with everything the visitor did to it, and the slow drift. */
  apply(home: View, width: number, now: number, step: number, { still, held }: { still: boolean; held: boolean }): View {
    this.limit = Math.min(38, 3 + (((width / 2) * home.range * this.zoom) / home.focal) * (180 / Math.PI) * 1.1);
    if (still) {
      if (this.returning) this.lon = this.lat = 0;
      this.returning = false;
      this.zoom = this.zoomTo;
    } else {
      if (Math.abs(this.lon) + Math.abs(this.lat) < 0.05) this.returning = false;
      this.zoom += (this.zoomTo - this.zoom) * (1 - Math.exp(-step * 10));
      if (!this.held) {
        this.turn(this.speed[0] * step, this.speed[1] * step);
        const slower = Math.exp(-step * 3.2);
        this.speed = [this.speed[0] * slower, this.speed[1] * slower];
        if (this.returning || (now - this.touched > REST_SECONDS && !held)) {
          const back = Math.exp(-step * (this.returning ? 5 : 0.9));
          this.lon *= back;
          this.lat *= back;
          this.zoomTo = 1 + (this.zoomTo - 1) * back;
        }
      }
      // it waits while a light is picked out, so that the label stays under the eye
      if (!held && !this.held) this.drift += step;
    }
    const angle = (this.drift / DRIFT.seconds) * Math.PI * 2;
    return {
      ...home,
      lon: home.lon + this.lon + (still ? 0 : Math.sin(angle) * DRIFT.lon),
      lat: home.lat + this.lat + (still ? 0 : (Math.cos(angle * 0.7) - 1) * DRIFT.lat),
      range: home.range * this.zoom,
      // from far away more from above, so that the whole globe stays round and in the picture
      tilt: this.zoom > 1 ? home.tilt - (this.zoom - 1) * 12 : home.tilt,
    };
  }

  listen(canvas: HTMLCanvasElement, wishes: Wishes): () => void {
    const fingers = new Map<number, [number, number]>();
    let from: [number, number] = [0, 0];
    let moved = false;
    let lastMove = 0;
    const where = (e: PointerEvent): [number, number] => {
      const box = canvas.getBoundingClientRect();
      return [e.clientX - box.left, e.clientY - box.top];
    };
    const now = () => performance.now() / 1000;
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      fingers.set(e.pointerId, where(e));
      canvas.setPointerCapture(e.pointerId);
      if (fingers.size === 1) {
        from = where(e);
        moved = false;
      } else moved = true;
      this.held = true;
      this.returning = false;
      this.speed = [0, 0];
      this.touched = now();
    };
    const move = (e: PointerEvent) => {
      const at = where(e);
      const before = fingers.get(e.pointerId);
      if (!before) {
        if (e.pointerType === 'mouse' && !wishes.busy()) wishes.hover(...at);
        return;
      }
      if (!moved && Math.hypot(at[0] - from[0], at[1] - from[1]) < (e.pointerType === 'mouse' ? 4 : 9)) return;
      if (!moved) {
        moved = true;
        if (e.pointerType === 'mouse') wishes.hover(null, null);
      }
      if (wishes.busy()) return;
      const wide = fingers.size > 1 ? spread() : 0;
      fingers.set(e.pointerId, at);
      if (fingers.size > 1) {
        const wider = spread();
        if (wide > 10 && wider > 10) this.zoomBy(wide / wider);
      }
      const { perPixel, tilt } = wishes.scale();
      const share = 1 / fingers.size;
      const lon = -(at[0] - before[0]) * perPixel * share;
      const lat = ((at[1] - before[1]) * perPixel * share) / Math.max(0.45, Math.cos((tilt * Math.PI) / 180));
      this.turn(lon, lat);
      const step = Math.max(0.008, now() - lastMove);
      const keep = 0.65;
      this.speed = [this.speed[0] * keep + (lon / step) * (1 - keep), this.speed[1] * keep + (lat / step) * (1 - keep)];
      lastMove = this.touched = now();
      wishes.changed();
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      if (fingers.size) return;
      this.held = false;
      this.touched = now();
      // held still before letting go: no run-out
      if (now() - lastMove > 0.09) this.speed = [0, 0];
      if (!moved && e.type === 'pointerup') wishes.press(...where(e), e.pointerType !== 'mouse');
    };
    const leave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !fingers.size) wishes.hover(null, null);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (wishes.busy()) return;
      const lines = e.deltaMode === 1 ? 16 : 1;
      this.zoomBy(Math.exp(clamp(e.deltaY * lines, -160, 160) * 0.0016));
      this.touched = now();
      wishes.changed();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('wheel', wheel);
    };
  }
}
