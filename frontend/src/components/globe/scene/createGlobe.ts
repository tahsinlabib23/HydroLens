import riversFile from '../../../assets/globe/rivers.json';
import { COUNTRY_BOX, COUNTRY_PICTURE, mercator } from '../countryPicture.ts';
import type { GlobePlace } from '../globePlaces.ts';
import { Approach } from './approach.ts';
import { fillTexture, loadPicture, program } from './gl.ts';
import { Handling } from './handling.ts';
import { Lights } from './lights.ts';
import { readRivers, RIBBON_FLOATS, riverRibbon, type StoredRiver } from './rivers.ts';
import { GLOBE_PIXEL, GLOBE_VERTEX, HEAD_PIXEL, HEAD_VERTEX, RIVER_PIXEL, RIVER_VERTEX, STEM_PIXEL, STEM_VERTEX } from './shaders.ts';
import { between, bezier, direction, eyeOf, farView, homeView, mapView, toScreen, type OnScreen, type View } from './view.ts';

const EARTH_PICTURE = new URL('../../../assets/globe/earth.webp', import.meta.url).href;

const RAD = Math.PI / 180;
/** How earth.webp was drawn (tools/build_globe_assets.py). */
const EARTH_MAP = { lat: 23.75, lon: 90.3, reach: 112, power: 0.6 };

const OPENING_SECONDS = 2.6;
const FLIGHT_SECONDS = 1.95;
const openingEase = bezier(0.3, 0.1, 0.1, 1);
const flightEase = bezier(0.46, 0.08, 0.16, 1);
/** Pixels between two dots at rest, on every screen. */
const DOT_PIXELS = 10.5;
const FINGER = 26;
const POINTER = 15;

export interface GlobeOptions {
  /** no movement by itself: no opening, no drift, no running light, no flight */
  still: boolean;
  /** the pointer is over this light (null: over none) */
  onPoint: (id: string | null) => void;
  /** a light was pressed; null: the globe beside the lights */
  onPress: (id: string | null) => void;
  /** after each picture: where a point of the globe now is on the screen */
  onDrawn: (find: (lat: number, lon: number, height?: number) => OnScreen, lightTop: (id: string) => OnScreen | null, range: number) => void;
  onLost: () => void;
}

export type Globe = Awaited<ReturnType<typeof createGlobe>>;

/** Builds the globe in a canvas. Throws when this browser or graphics card cannot draw it. */
export async function createGlobe(canvas: HTMLCanvasElement, options: GlobeOptions, signal: AbortSignal) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!context) throw new Error('This browser has no WebGL 2.');
  const gl = context;
  const [earth, country] = await Promise.all([loadPicture(EARTH_PICTURE, signal), loadPicture(COUNTRY_PICTURE, signal)]);
  signal.throwIfAborted();

  const globe = program(gl, GLOBE_VERTEX, GLOBE_PIXEL);
  const river = program(gl, RIVER_VERTEX, RIVER_PIXEL);
  const stem = program(gl, STEM_VERTEX, STEM_PIXEL);
  const head = program(gl, HEAD_VERTEX, HEAD_PIXEL);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  fillTexture(gl, gl.createTexture()!, 0, earth, false);
  fillTexture(gl, gl.createTexture()!, 1, country);
  earth.close();
  country.close();
  const approach = new Approach(gl, 2);

  const ribbon = riverRibbon(readRivers(riversFile as StoredRiver[]));
  const ribbonCorners = ribbon.length / RIBBON_FLOATS;
  const attributes = (lengths: number[], perLight: boolean) => {
    const stride = lengths.reduce((a, b) => a + b, 0) * 4;
    let offset = 0;
    lengths.forEach((length, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, length, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(i, perLight ? 1 : 0);
      offset += length * 4;
    });
  };
  const nothing = gl.createVertexArray();
  const riverArray = gl.createVertexArray();
  gl.bindVertexArray(riverArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, ribbon, gl.STATIC_DRAW);
  attributes([3, 3, 3, 4], false);
  const lightArray = gl.createVertexArray();
  const lightBuffer = gl.createBuffer();
  gl.bindVertexArray(lightArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
  attributes([3, 3], true);

  // ---- what never changes for the globe's own program
  const lat0 = EARTH_MAP.lat * RAD;
  const lon0 = EARTH_MAP.lon * RAD;
  globe.use();
  globe.texture('uEarth', 0);
  globe.texture('uCountry', 1);
  globe.texture('uNear[0]', [2, 3]);
  globe.set('uMidUp', direction(EARTH_MAP.lat, EARTH_MAP.lon));
  globe.set('uMidEast', [Math.cos(lon0), 0, -Math.sin(lon0)]);
  globe.set('uMidNorth', [-Math.sin(lat0) * Math.sin(lon0), Math.cos(lat0), -Math.sin(lat0) * Math.cos(lon0)]);
  globe.set('uEarthMap', [EARTH_MAP.reach * RAD, EARTH_MAP.power, lon0]);
  globe.set('uCountryBox', [COUNTRY_BOX.west * RAD, COUNTRY_BOX.east * RAD, mercator(COUNTRY_BOX.south), mercator(COUNTRY_BOX.north)]);

  // ---- state
  const lights = new Lights();
  const handling = new Handling();
  let still = options.still;
  let width = 1;
  let height = 1;
  let free = { top: 200, bottom: 600 };
  let sharpness = Math.min(window.devicePixelRatio || 1, 1.75);
  let litId: string | null = null;
  let home = homeView(1440, 900, 280, 670);
  let view: View = home;
  let start: number | null = null;
  let flight: { from: View; to: View; began: number; near: () => void } | null = null;
  let arrived: View | null = null;
  let running = false;
  let frame = 0;
  let last = 0;
  let slow = 0;
  let gone = false;

  const measure = () => {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    canvas.width = Math.round(width * sharpness);
    canvas.height = Math.round(height * sharpness);
    home = homeView(width, height, free.top, free.bottom);
    if (flight) flight.to = { ...flight.to, focal: home.focal };
  };

  /** Seconds since the lights may rise: when the camera has almost arrived. */
  const lightClock = (now: number) => now - (start ?? now) - (still ? 0 : OPENING_SECONDS * 0.5);

  function currentView(now: number, step: number): View {
    if (arrived) return arrived;
    if (flight) {
      const t = (now - flight.began) / FLIGHT_SECONDS;
      if (t >= 0.64) flight.near();
      if (t >= 1) {
        arrived = flight.to;
        flight = null;
        return arrived;
      }
      return between(flight.from, flight.to, flightEase(t));
    }
    const opened = still ? 1 : openingEase((now - (start ?? now)) / OPENING_SECONDS);
    const rest = handling.apply(home, width, now, step, { still, held: litId !== null });
    return opened < 1 ? between(farView(home), rest, opened) : rest;
  }

  function draw(now: number, step: number) {
    view = currentView(now, step);
    const eye = eyeOf(view);
    const shown = still ? 1 : Math.min(1, (now - (start ?? now)) / 0.9);
    lights.move(lightClock(now), still ? Infinity : step, litId);
    const dive = flight || arrived ? Math.min(1, Math.max(0, Math.log(view.range / 0.2) / Math.log(home.range / 0.2))) : 1;
    const camera = {
      uSize: [canvas.width, canvas.height],
      uAxis: [(width / 2 + view.shiftX) * sharpness, (height / 2 - view.shiftY) * sharpness],
      uFocal: view.focal * sharpness,
      uEye: eye.at,
      uRight: eye.right,
      uUp: eye.up,
      uAhead: eye.ahead,
      uShow: shown,
      uPixel: sharpness,
    };
    const ready = (p: typeof globe) => {
      p.use();
      for (const [name, value] of Object.entries(camera)) p.set(name, value);
    };
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(nothing);
    ready(globe);
    globe.set('uEyeGap', eye.gap);
    globe.set('uDotStep', Math.min(1.1, (((DOT_PIXELS * home.range) / home.focal) * (flight || arrived ? view.range / home.range : 1)) / RAD));
    // the sharp pictures replace the country picture on the way down
    const down = Math.min(1, Math.max(0, (0.16 - view.range) / 0.11));
    globe.set('uLift', 1 - down);
    approach.apply(globe, step, down);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // colours arrive multiplied with their opacity, so light can also be added
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (dive > 0) {
      // smaller from far away, where the lights stand close together
      const lightSize = Math.min(1, Math.max(0.5, (home.range / view.range) ** 0.6));
      ready(river);
      river.set('uShow', shown * dive);
      river.set('uTime', still ? 2.2 : now);
      gl.bindVertexArray(riverArray);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, ribbonCorners);
      if (lights.list.length) {
        gl.bindVertexArray(lightArray);
        gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, lights.numbers, gl.DYNAMIC_DRAW);
        for (const [p, top] of [
          [head, 0],
          [stem, null],
          [head, 1],
        ] as const) {
          ready(p);
          p.set('uShow', shown * dive);
          p.set('uPixel', sharpness * lightSize);
          if (top !== null) p.set('uTop', top);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lights.list.length);
        }
      }
    }
    options.onDrawn(
      (lat, lon, above) => toScreen(view, eye, width, height, direction(lat, lon), above),
      (id) => {
        const i = lights.list.findIndex((light) => light.place.id === id);
        return i < 0 ? null : toScreen(view, eye, width, height, lights.list[i].spot, lights.heightOf(i));
      },
      view.range,
    );
  }

  function tick(ms: number) {
    if (gone) return;
    const now = ms / 1000;
    start ??= now;
    const step = last ? Math.min(0.1, now - last) : 0.016;
    if (last && now - last < 0.5) keepSmooth(now - last);
    last = now;
    draw(now, step);
    if (running) frame = requestAnimationFrame(tick);
  }
  /** Fewer pixels when this computer cannot keep up. */
  function keepSmooth(step: number) {
    slow = slow * 0.96 + (step > 0.0215 ? 0.04 : 0);
    if (slow > 0.6 && sharpness > 0.7) {
      sharpness = Math.max(0.7, sharpness * 0.82);
      slow = 0;
      measure();
    }
  }
  /** When nothing moves by itself, a picture is drawn only after a change. */
  function once() {
    if (gone || running) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  }

  /** The light at or near a point of the screen. */
  function lightAt(x: number, y: number, reach: number): string | null {
    const eye = eyeOf(view);
    let best: string | null = null;
    let least = reach;
    lights.list.forEach((light, i) => {
      const foot = toScreen(view, eye, width, height, light.spot);
      if (foot.facing <= 0) return;
      const top = toScreen(view, eye, width, height, light.spot, lights.heightOf(i));
      const [dx, dy] = [top.x - foot.x, top.y - foot.y];
      const along = Math.min(1, Math.max(0, ((x - foot.x) * dx + (y - foot.y) * dy) / Math.max(dx * dx + dy * dy, 1e-6)));
      // the open module's lights win when two are equally close
      const away = Math.hypot(x - foot.x - dx * along, y - foot.y - dy * along) + (light.place.open ? 0 : 2.5);
      if (away < least) {
        least = away;
        best = light.place.id;
      }
    });
    return best;
  }

  const stopListening = handling.listen(canvas, {
    scale: () => ({ perPixel: view.range / view.focal / RAD, tilt: view.tilt }),
    busy: () => flight !== null || arrived !== null,
    changed: once,
    hover: (x, y) => {
      const id = x === null || y === null ? null : lightAt(x, y, POINTER);
      canvas.style.cursor = id ? 'pointer' : '';
      options.onPoint(id);
    },
    press: (x, y, finger) => options.onPress(lightAt(x, y, finger ? FINGER : POINTER)),
  });
  const onLost = (e: Event) => {
    e.preventDefault();
    if (!gone) options.onLost();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  measure();

  return {
    /** The free part of the screen between the words and the buttons, in pixels from the top. */
    layout(top: number, bottom: number) {
      free = { top, bottom };
      measure();
      once();
    },
    places(list: GlobePlace[]) {
      lights.show(list, Math.max(0, last ? lightClock(last) : 0));
      once();
    },
    /** Picks out one light. `turnBack`: it was chosen beside the globe, so make sure it can be seen. */
    light(id: string | null, turnBack = false) {
      litId = id;
      if (id && turnBack) handling.turnBack();
      if (id) {
        const place = lights.list.find((light) => light.place.id === id)?.place;
        if (place) approach.prepare(place, mapView(home, place.lat, place.lon, place.zoom), width, once);
      }
      once();
    },
    still(on: boolean) {
      still = on;
      once();
    },
    /** Dives to a place. `near` is called when the map should start to show through. */
    fly(place: GlobePlace, near: () => void) {
      const to = mapView(home, place.lat, place.lon, place.zoom);
      approach.prepare(place, to, width, once);
      let told = false;
      flight = {
        from: view,
        to,
        began: performance.now() / 1000,
        near: () => {
          if (told) return;
          told = true;
          near();
        },
      };
    },
    /** Back to the resting view, for when the visitor returns before the scene was taken away. */
    rest() {
      flight = null;
      arrived = null;
      once();
    },
    run(on: boolean) {
      if (running === on || gone) return;
      running = on;
      last = 0;
      cancelAnimationFrame(frame);
      if (on) frame = requestAnimationFrame(tick);
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
      stopListening();
      approach.stop();
      canvas.removeEventListener('webglcontextlost', onLost);
      // frees the graphics memory at once instead of when the canvas is collected
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
