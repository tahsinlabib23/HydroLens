import { drawSatellite } from '../../map/satelliteFile';
import type { GlobePlace } from '../globePlaces.ts';
import { fillTexture, type Program } from './gl.ts';
import { EARTH_METRES, type View } from './view.ts';

const RAD = Math.PI / 180;
/** The first picture reaches from the country picture down to the map; the second is as sharp as the map itself. */
const WIDE_METRES = 90_000;

/** Sharp satellite pictures around the place the camera will dive to, fetched as soon as the visitor points at it. */
export class Approach {
  gl: WebGL2RenderingContext;
  unit: number;
  textures: WebGLTexture[];
  at: Float32Array[];
  ready: boolean[];
  shown: number[];
  place: string | null;
  stopper: AbortController | null;

  constructor(gl: WebGL2RenderingContext, unit: number) {
    this.gl = gl;
    this.unit = unit;
    this.at = [new Float32Array(4), new Float32Array(4)];
    this.ready = [false, false];
    this.shown = [0, 0];
    this.place = null;
    this.stopper = null;
    const empty = document.createElement('canvas');
    empty.width = empty.height = 1;
    this.textures = [0, 1].map((i) => {
      const texture = gl.createTexture()!;
      fillTexture(gl, texture, unit + i, empty);
      return texture;
    });
  }

  prepare(place: GlobePlace, arrival: View, screenWidth: number, changed: () => void) {
    if (this.place === place.id) return;
    this.stop();
    this.place = place.id;
    this.ready = [false, false];
    this.shown = [0, 0];
    const stopper = new AbortController();
    this.stopper = stopper;
    const mapMetres = (screenWidth / arrival.focal) * arrival.range * EARTH_METRES * 1.35;
    [WIDE_METRES, mapMetres].forEach((metres, i) => {
      if (i === 1 && metres > WIDE_METRES * 0.7) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = screenWidth <= 720 ? 1024 : 1536;
      drawSatellite(canvas, [place.lat, place.lon], metres, stopper.signal)
        .then((drawn) => {
          if (!drawn || stopper.signal.aborted || this.gl.isContextLost()) return;
          fillTexture(this.gl, this.textures[i], this.unit + i, canvas);
          const half = metres / 2 / (EARTH_METRES * Math.cos(place.lat * RAD));
          this.at[i].set([Math.sin(place.lat * RAD), Math.cos(place.lat * RAD), place.lon * RAD, half]);
          this.ready[i] = true;
          changed();
        })
        // without it the dive only looks softer
        .catch(() => undefined);
    });
  }

  /** `down`: 0 far away, 1 close to the ground. */
  apply(globe: Program, step: number, down: number) {
    this.at.forEach((at, i) => {
      if (this.ready[i]) this.shown[i] = Math.min(1, this.shown[i] + step * 3);
      globe.set(`uNearAt[${i}]`, at);
      globe.set(`uNearShow[${i}]`, this.shown[i] * down);
    });
  }

  stop() {
    this.stopper?.abort();
    this.stopper = null;
    this.place = null;
  }
}
