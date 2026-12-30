import type { View } from './geo.ts';
import type { Streams } from './streams.ts';

/**
 * Strokes gliding along the rivers: they say which way the water runs, not how fast. The streams they follow are worked
 * out once (streams.ts) in map coordinates, so the strokes stay in their river while the map is moved.
 */
const LOOKS = [
  { colour: '#3fd0d8', alpha: 0.78 },
  { colour: '#9cf0e4', alpha: 0.82 },
  { colour: '#ffffff', alpha: 0.95 },
];
const LOOK_OF = [0, 1, 0, 2, 1, 0, 1, 2, 0, 1];
/** tail, middle, head: thin and faint to thick and bright */
const TAPER = [
  { until: 0.42, alpha: 0.26, width: 0.5 },
  { until: 0.74, alpha: 0.6, width: 0.78 },
  { until: 1, alpha: 1, width: 1 },
];
const SPEED = 40; // pixels a second
const CHANGE_MS = 600;

export class Flow {
  private ctx: CanvasRenderingContext2D;
  private now: Streams | null = null;
  private old: Streams | null = null;
  private changed = 0;
  private frame = 0;
  private time = 0;
  private last = 0;
  private on = false;
  private still = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private view: () => View,
    private dpr: () => number,
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  show(streams: Streams | null) {
    if (streams === this.now) return;
    this.old = this.now;
    this.now = streams;
    this.changed = performance.now();
    this.refresh();
  }

  /** `on`: the map is in front and the layer is switched on. `still`: this person asked for less motion. */
  run(on: boolean, still: boolean) {
    this.on = on;
    this.still = still;
    this.refresh();
  }

  /** The map moved or changed size while nothing is gliding: draw the still strokes again. */
  refresh() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.on && !this.still && (this.now || this.old)) {
      this.last = 0;
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    if (this.still) this.old = null;
    this.draw(1);
  }

  /** The map has just been drawn in a new position: move the strokes in the same picture, not one later. */
  follow() {
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.tick(performance.now());
    } else if (this.still) this.draw(1);
  }

  destroy() {
    this.on = false;
    cancelAnimationFrame(this.frame);
    this.now = this.old = null;
  }

  private tick = (at: number) => {
    this.frame = 0;
    if (!this.on || this.still) return;
    this.time += this.last ? Math.min(0.05, (at - this.last) / 1000) : 0;
    this.last = at;
    const part = Math.max(0, Math.min(1, (at - this.changed) / CHANGE_MS));
    if (part >= 1) this.old = null;
    this.draw(part);
    // nothing to glide any more: stop until there is
    if (this.now || this.old) this.frame = requestAnimationFrame(this.tick);
  };

  private draw(part: number) {
    const { ctx } = this;
    const dpr = this.dpr();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width / dpr, this.canvas.height / dpr);
    if (!this.on) return;
    const view = this.view();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (this.old) this.strokes(this.old, view, 1 - part);
    if (this.now) this.strokes(this.now, view, part);
    ctx.globalAlpha = 1;
  }

  private strokes({ points, starts, pace, step }: Streams, view: View, strength: number) {
    const { ctx } = this;
    const { k, tx, ty, width, height } = view;
    const between = step * k; // pixels from one point of a stream to the next
    const stride = Math.max(1, Math.round(7 / between));
    const body = Math.max(1.3, Math.min(3, 1.3 + (view.zoom - 8) * 0.24));
    const paths = LOOKS.map(() => TAPER.map(() => new Path2D()));
    const under = new Path2D();
    for (let i = 0; i + 1 < starts.length; i++) {
      const first = starts[i];
      const count = starts[i + 1] - first;
      const length = (count - 1) * between;
      if (length < 12) continue;
      const luck = ((i * 2654435761) >>> 0) / 4294967296;
      const long = Math.min(length * 0.85, 46 + 60 * luck);
      const every = long + 26 + 60 * ((luck * 7.3) % 1);
      const looks = paths[LOOK_OF[i % LOOK_OF.length]];
      const from = ((this.time * SPEED * pace[i] + luck * 997) % every) - long;
      for (let s = from; s < length; s += every) {
        const tail = Math.max(0, s);
        const head = Math.min(length, s + long);
        if (head - tail < 6) continue;
        const a = first + Math.floor(tail / between);
        const b = Math.min(first + count - 1, first + Math.ceil(head / between));
        const hx = points[b * 2] * k + tx;
        const hy = points[b * 2 + 1] * k + ty;
        const ax = points[a * 2] * k + tx;
        const ay = points[a * 2 + 1] * k + ty;
        if ((hx < -20 && ax < -20) || (hy < -20 && ay < -20) || (hx > width + 20 && ax > width + 20) || (hy > height + 20 && ay > height + 20)) continue;
        const at = (way: number): [number, number] => {
          const f = Math.min(count - 1.001, Math.max(0, way / between));
          const n = first + Math.floor(f);
          const share = f - Math.floor(f);
          return [
            (points[n * 2] + (points[n * 2 + 2] - points[n * 2]) * share) * k + tx,
            (points[n * 2 + 1] + (points[n * 2 + 3] - points[n * 2 + 1]) * share) * k + ty,
          ];
        };
        let begin = tail;
        TAPER.forEach(({ until }, t) => {
          const end = tail + (head - tail) * until;
          const path = looks[t];
          const [x, y] = at(begin);
          path.moveTo(x, y);
          if (t) under.moveTo(x, y);
          for (let n = Math.ceil(begin / between / stride) * stride; n * between < end; n += stride) {
            if (n * between <= begin) continue;
            const px = points[(first + n) * 2] * k + tx;
            const py = points[(first + n) * 2 + 1] * k + ty;
            path.lineTo(px, py);
            if (t) under.lineTo(px, py);
          }
          const [ex, ey] = at(end);
          path.lineTo(ex, ey);
          if (t) under.lineTo(ex, ey);
          begin = end;
        });
      }
    }
    // a soft dark bed, so that the strokes also read on sand and shallow water
    ctx.globalAlpha = 0.24 * strength;
    ctx.strokeStyle = '#04333c';
    ctx.lineWidth = body * 2.4;
    ctx.stroke(under);
    LOOKS.forEach((look, l) => {
      ctx.strokeStyle = look.colour;
      TAPER.forEach((taper, t) => {
        ctx.globalAlpha = look.alpha * taper.alpha * strength;
        ctx.lineWidth = body * taper.width;
        ctx.stroke(paths[l][t]);
      });
    });
  }
}
