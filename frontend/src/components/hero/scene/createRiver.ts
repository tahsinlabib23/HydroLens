import * as THREE from 'three';
import { buildBoat, madeMaterial } from './boats.ts';
import { createShared, drawNoise, drawWaves } from './glsl.ts';
import { bankEdge, BOAT_COURSE, FAR_COURSE, groundAt } from './ground.ts';
import { createLand, heightTexture, measureGround } from './land.ts';
import { createPlanter, growPlants, hyacinthRaft, shadeOf, type Plant, type Sheet } from './plants.ts';
import { buildLiftNet, buildPoles, createBirds, createRain, netMaterial } from './riverside.ts';
import { keepHorizon, viewAngle } from '../still.ts';
import { emptyLook, lookAt, shortestStep, wrapMonth } from './season.ts';
import { createSky } from './sky.ts';
import { createWater } from './water.ts';

const picture = {
  sand: new URL('../../../assets/river/coast_sand_01_diff.jpg', import.meta.url).href,
  sandNormal: new URL('../../../assets/river/coast_sand_01_nor_gl.jpg', import.meta.url).href,
  mud: new URL('../../../assets/river/brown_mud_diff.jpg', import.meta.url).href,
  mudNormal: new URL('../../../assets/river/brown_mud_nor_gl.jpg', import.meta.url).href,
  grass: new URL('../../../assets/river/sparse_grass_diff.jpg', import.meta.url).href,
  trees: new URL('../../../assets/river/plants-trees.webp', import.meta.url).href,
  kash: new URL('../../../assets/river/plants-kash.webp', import.meta.url).href,
  small: new URL('../../../assets/river/plants-small.webp', import.meta.url).href,
  homestead: new URL('../../../assets/river/homestead.webp', import.meta.url).href,
};

/** Dots drawn per frame at most; more is not visible on this soft scene but costs a lot. */
const MOST_PIXELS = 2_000_000;
/** Slower than this for a while, and the picture is drawn a little coarser. */
const SLOW_FRAME_MS = 21;
const COARSEST = 0.55;

export interface River {
  /** Glide to this month (0 = January, fractions allowed). */
  setMonth: (month: number) => void;
  /**
   * Size of the canvas in CSS pixels, how far down the horizon lies (0 top … 1 bottom), and what stands in front of it
   * in the same parts of the picture: the words in the sky, and the strip between button and season bar that is free.
   */
  setView: (width: number, height: number, horizon: number, front: { width: number; lowWidth: number; bottom: number; freeFrom: number; freeTo: number }) => void;
  /** Pointer position, -1 … 1 from the middle. */
  lean: (x: number, y: number) => void;
  setRunning: (running: boolean) => void;
  /** Frames drawn and the size they are drawn at, for checking the speed. */
  stats: () => { frames: number; ratio: number; triangles: number; calls: number };
  dispose: () => void;
}
export interface RiverOptions {
  month: number;
  /** One picture that only changes with the month, for visitors who want no movement. */
  still: boolean;
  signal: AbortSignal;
  onFirstPicture: () => void;
  /** The graphics card gave up: show the still instead. */
  onLost: () => void;
}

const pause = () => new Promise<void>((done) => setTimeout(done, 0));
const mixNumber = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

/** Fetched and unpacked away from the page's own thread, already the right way up for the graphics card. */
async function loadPicture(address: string, ground: boolean): Promise<THREE.Texture> {
  const answer = await fetch(address);
  if (!answer.ok) throw new Error(`picture ${answer.status}`);
  const bitmap = await createImageBitmap(await answer.blob(), { imageOrientation: 'flipY', premultiplyAlpha: ground ? 'none' : 'premultiply', colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bitmap as unknown as HTMLImageElement);
  t.flipY = false;
  if (ground) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ground ? 8 : 2;
  t.addEventListener('dispose', () => bitmap.close());
  t.needsUpdate = true;
  return t;
}
async function loadPictures(): Promise<Record<keyof typeof picture, THREE.Texture>> {
  const names = Object.keys(picture) as Array<keyof typeof picture>;
  const loaded = await Promise.all(names.map((name, i) => loadPicture(picture[name], i < 5)));
  return Object.fromEntries(names.map((name, i) => [name, loaded[i]])) as Record<keyof typeof picture, THREE.Texture>;
}

const onWater = ([x, z]: [number, number]) => new THREE.Vector3(x, 0, z);
const COURSE = new THREE.CatmullRomCurve3(BOAT_COURSE.map(onWater));
const COURSE_SECONDS = 620;
/** Where the main boat is when the page opens: well clear of the words, close enough to see its sail. */
const COURSE_START = 0.578;
/** The same on a phone, by distance: the boat has to fit between the button and the season bar. */
const courseAt = (distance: number) => {
  let t = 0.35;
  while (t < 0.75 && -COURSE.getPoint(t).z > distance) t += 0.002;
  return t;
};
const MAST = 7.4;
const FAR_ENDS = FAR_COURSE.map(onWater);
const FAR_SECONDS = 700;
const RAFTS: Array<[number, number, number]> = [[-6.5, 46, 0.85], [8.5, 98, 0.9], [-11, 150, 0.8], [6, 27, 0.6], [-1.5, 178, 0.8]];
/** The rafts drift from here to behind the viewer, then start again. */
const RAFT_WAY = 200;

/**
 * Builds the river scene into `canvas`. Resolves to null when this device cannot draw it (no WebGL 2, or only a slow
 * imitation of it) or when the visitor has already left; the still picture behind the canvas then simply stays.
 */
export async function createRiver(canvas: HTMLCanvasElement, { month, still, signal, onFirstPicture, onLost }: RiverOptions): Promise<River | null> {
  // the pictures travel while the graphics card gets ready
  const coming = loadPictures().catch(() => null);
  await pause();
  const attributes: WebGLContextAttributes = { antialias: true, alpha: false, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true };
  const context = canvas.getContext('webgl2', attributes);
  if (!context) {
    void coming.then((loaded) => loaded && Object.values(loaded).forEach((t) => t.dispose()));
    return null;
  }
  const pictures = await coming;
  if (!pictures || signal.aborted) {
    if (pictures) for (const t of Object.values(pictures)) t.dispose();
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }

  const cleanUp: Array<() => void> = [];
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  // prepareShaders() looks for faults itself, once, instead of after every shader
  renderer.debug.checkShaderErrors = false;
  // the shaders write finished screen colours themselves; one setting for mirror and screen also means one program for both
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  const multisampled = (context.getContextAttributes()?.antialias ?? false) && context.getParameter(context.SAMPLES) > 1;
  let lost = false;
  const onContextLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    onLost();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  const dispose = () => {
    canvas.removeEventListener('webglcontextlost', onContextLost);
    for (const job of cleanUp.reverse()) job();
    for (const t of Object.values(pictures)) t.dispose();
    renderer.dispose();
    context.getExtension('WEBGL_lose_context')?.loseContext();
  };

  /* ---------- the scene, built in steps so that the page stays responsive ---------- */
  const shared = createShared();
  const scene = new THREE.Scene();
  const [noise, waves] = await Promise.all([drawNoise(renderer), drawWaves(renderer)]);
  cleanUp.push(() => noise.dispose(), () => waves.dispose());
  shared.uNoise.value = noise.texture;
  await pause();

  const plants = growPlants();
  await pause();
  const field = measureGround(4);
  await pause();
  const land = createLand(shared, field, { uSand: pictures.sand, uSandNor: pictures.sandNormal, uMud: pictures.mud, uMudNor: pictures.mudNormal, uGrass: pictures.grass }, shadeOf(plants));
  scene.add(land.mesh);
  cleanUp.push(land.dispose);
  await pause();

  const sheets: Record<Sheet, THREE.Texture> = { trees: pictures.trees, kash: pictures.kash, small: pictures.small, homestead: pictures.homestead };
  const planter = createPlanter(shared, sheets, multisampled);
  cleanUp.push(planter.dispose);
  const shore: Plant[] = [
    { kind: 'egret', x: 24.2, z: -52, y: groundAt(24.2, -52) - 0.02 },
    { kind: 'egretFeeding', x: 25.8, z: -57, y: groundAt(25.8, -57) - 0.02, flip: true },
    { kind: 'egret', x: 27.5, z: -66, y: groundAt(27.5, -66) - 0.02, flip: true },
  ];
  for (const sheet of Object.keys(sheets) as Sheet[]) scene.add(planter.plant(sheet, [...plants, ...shore]));
  const rafts = RAFTS.map(([, , size], i) => {
    const mesh = planter.plant('small', hyacinthRaft(90 + i * 7, Math.round(190 * size), 1.7 * size, 4 * size));
    scene.add(mesh);
    return mesh;
  });
  await pause();

  const made = madeMaterial(shared);
  const madeFar = madeMaterial(shared);
  cleanUp.push(() => made.material.dispose(), () => madeFar.material.dispose());
  const place = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    cleanUp.push(() => geometry.dispose());
    return mesh;
  };
  const boat = place(buildBoat({ sail: [0.56, 0.5, 0.385], brace: -0.75 }), made.material);
  const farBoat = place(buildBoat({ sail: [0.36, 0.13, 0.065], brace: 0.55 }), madeFar.material);
  const steady = madeMaterial(shared);
  cleanUp.push(() => steady.material.dispose());
  const moored = place(buildBoat({}), steady.material);
  const netX = bankEdge(-63) + 4.4;
  const { frame: netFrame, net } = buildLiftNet();
  place(netFrame, steady.material).position.set(netX, 0.9, -63);
  const veil = netMaterial(shared);
  cleanUp.push(() => veil.dispose());
  const netMesh = place(net, veil);
  netMesh.position.set(netX, 0.9, -63);
  netMesh.renderOrder = 8;
  place(buildPoles([[21.5, -47, 3.7, 0.12], [20.6, -50.5, 3.9, -0.1], [21.9, -54, 3.6, 0.2], [20.9, -58.5, 4, 0.05], [22.6, -62, 3.5, -0.18], [-14.5, -47, 3.8, 0.2], [-15.6, -52, 3.6, -0.1]]), steady.material);

  const wakes = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  const depth = heightTexture(field);
  cleanUp.push(() => depth.dispose());
  const sky = createSky(shared);
  const water = createWater(shared, depth, field.centreX, waves.texture, wakes);
  const birds = createBirds(shared, 9);
  const rain = createRain(shared);
  scene.add(sky.mesh, water.mesh, birds.mesh, rain.mesh);
  cleanUp.push(sky.dispose, water.dispose, birds.dispose, rain.dispose);

  const mirror = new THREE.WebGLRenderTarget(8, 8, { generateMipmaps: false });
  cleanUp.push(() => mirror.dispose());
  water.own.uMirror.value = mirror.texture;

  /* ---------- camera ---------- */
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 1500);
  const mirrored = new THREE.PerspectiveCamera();
  mirrored.matrixAutoUpdate = false;
  const flip = new THREE.Matrix4();
  let width = 1;
  let height = 1;
  let horizon = 0.46;
  let ratio = 1;
  /** 0 = wide screen, 1 = phone held upright */
  let upright = 0;
  let eye = 5.2;
  let start = COURSE_START;
  const applySize = () => {
    const most = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MOST_PIXELS / (width * height)));
    const scale = most * ratio;
    renderer.setPixelRatio(scale);
    renderer.setSize(width, height, false);
    const w = renderer.domElement.width;
    const h = renderer.domElement.height;
    water.own.uScreen.value.set(w, h);
    sky.screen.set(w, h);
    mirror.setSize(Math.max(2, Math.round(w * 0.6)), Math.max(2, Math.round(h * 0.6)));
    const aspect = width / height;
    upright = 1 - Math.min(1, Math.max(0, (aspect - 0.5) / 0.7));
    camera.fov = viewAngle(aspect);
    camera.aspect = aspect;
    camera.setViewOffset(width, height, 0, (0.5 - horizon) * height, width, height);
  };

  /* ---------- time ---------- */
  const look = emptyLook();
  let now = wrapMonth(month);
  let target = now;
  let clock = 0;
  let previous = 0;
  let frames = 0;
  let slow = 0;
  let request = 0;
  let running = false;
  /** false until the size is known and the first picture is on the canvas */
  let shown = false;
  const pointer = new THREE.Vector2();
  const eased = new THREE.Vector2();
  const at = new THREE.Vector3();
  const ahead = new THREE.Vector3();

  function setSeason() {
    lookAt(now, look);
    shared.uLevel.value = look.level;
    shared.uFlow.value = look.flow;
    shared.uGreen.value = look.green;
    shared.uBloom.value = look.bloom;
    shared.uRain.value = look.rain;
    shared.uHaze.value = look.haze;
    shared.uSunPower.value = look.sun;
    shared.uZenith.value.fromArray(look.zenith);
    shared.uHorizon.value.fromArray(look.horizon);
    shared.uGlow.value.fromArray(look.glow);
    shared.uSilt.value.fromArray(look.silt);
    sky.set(look.cover, look.gloom);
    rain.mesh.visible = look.rain > 0.02;
  }

  function sit(mesh: THREE.Mesh, x: number, z: number, turn: number, beat: number) {
    mesh.position.set(x, look.level - 0.06 + Math.sin(clock * 0.9 + beat) * 0.045, z);
    mesh.rotation.set(Math.sin(clock * 0.7 + beat * 2) * 0.012, turn, Math.sin(clock * 0.85 + beat) * 0.02 + 0.02, 'YXZ');
  }

  function moveBoats() {
    const t = (start + clock / COURSE_SECONDS) % 1;
    COURSE.getPoint(t, at);
    COURSE.getPoint(Math.min(1, t + 0.004), ahead);
    // it drifts with the current while it points across it, the way boats cross a strong river
    const turn = Math.atan2(ahead.x - at.x, ahead.z - at.z) + 0.95;
    sit(boat, at.x, at.z, turn, 0);
    made.uAppear.value = Math.min(1, t * 30);
    wakes[0].set(at.x, at.z, turn, 5.5);

    const phase = (clock / FAR_SECONDS + 0.06) % 2;
    const s = phase < 1 ? phase : 2 - phase;
    at.lerpVectors(FAR_ENDS[0], FAR_ENDS[1], s);
    at.x += upright * 8.5;
    // turning round takes a while at both ends
    const heading = Math.PI * (phase < 1 ? Math.min(1, phase * 30) : 1 - Math.min(1, (phase - 1) * 30)) - 0.75;
    sit(farBoat, at.x, at.z, heading, 2.4);
    wakes[1].set(at.x, at.z, heading, 5.5);

    const mz = -84;
    const mx = Math.max(bankEdge(mz) + 2.6, bankEdge(mz) + 6.4 - look.level * 1.6);
    sit(moored, mx, mz, 2.9, 4.1);
    moored.scale.setScalar(0.72);
    wakes[2].set(mx, mz, 2.9, 0.001);

    rafts.forEach((raft, i) => {
      const [x, far] = RAFTS[i];
      const z = -RAFT_WAY + ((RAFT_WAY - far + shared.uDrift.value * 0.42) % RAFT_WAY);
      raft.position.set(x + Math.sin(z * 0.035 + i * 2) * 2.4, look.level, z);
      raft.visible = groundAt(raft.position.x, z) < look.level - 0.5;
    });
    birds.fly(clock);
  }

  function aim() {
    const across = mixNumber(0, 11.5, upright);
    camera.position.set(
      across + eased.x * 0.7 + Math.sin(clock * 0.07) * 0.35,
      look.level * 0.8 + eye - eased.y * 0.28 + Math.sin(clock * 0.11) * 0.16,
      Math.sin(clock * 0.05) * 0.5,
    );
    camera.updateMatrixWorld();
    shared.uCam.value.copy(camera.position);
  }

  function draw() {
    renderer.info.reset();
    // the river's mirror image: the same view, reflected at the water level
    flip.set(1, 0, 0, 0, 0, -1, 0, 2 * look.level, 0, 0, 1, 0, 0, 0, 0, 1);
    mirrored.matrixWorld.multiplyMatrices(flip, camera.matrixWorld);
    mirrored.projectionMatrix.copy(camera.projectionMatrix);
    mirrored.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    water.mesh.visible = false;
    const raining = rain.mesh.visible;
    rain.mesh.visible = false;
    shared.uFinal.value = 0;
    renderer.setRenderTarget(mirror);
    renderer.clear();
    renderer.render(scene, mirrored);
    renderer.setRenderTarget(null);
    water.mesh.visible = true;
    rain.mesh.visible = raining;
    shared.uFinal.value = 1;
    renderer.clear();
    renderer.render(scene, camera);
    frames++;
  }

  function advance(seconds: number) {
    clock += seconds;
    shared.uTime.value = clock;
    shared.uDrift.value += seconds * look.flow * 1.5;
    const step = shortestStep(now, target);
    now = still || Math.abs(step) < 0.002 ? target : wrapMonth(now + step * (1 - Math.exp(-seconds * 1.7)));
    eased.lerp(pointer, 1 - Math.exp(-seconds * 1.6));
    setSeason();
    moveBoats();
    aim();
  }

  function frame(time: number) {
    request = 0;
    if (!running || lost) return;
    const gap = previous ? time - previous : 16;
    previous = time;
    advance(Math.min(0.05, gap / 1000));
    draw();
    // too slow for this device: draw fewer dots, a little at a time
    if (gap < 250) slow = gap > SLOW_FRAME_MS ? slow + 1 : Math.max(0, slow - 1.5);
    if (slow > 45 && ratio > COARSEST) {
      ratio = Math.max(COARSEST, ratio * 0.86);
      slow = 0;
      applySize();
    }
    request = requestAnimationFrame(frame);
  }
  const redraw = () => {
    if (!shown || lost || running) return;
    advance(0);
    draw();
  };

  /**
   * Hands every shader to the graphics card at once and waits without holding up the page: the card translates them side
   * by side. False when the visitor has left or the card refuses one of them.
   */
  async function prepareShaders() {
    advance(0);
    const done = new Set<THREE.Material>();
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    const ready: Array<Promise<unknown>> = [];
    for (const mesh of meshes) {
      const material = mesh.material as THREE.Material;
      if (done.has(material)) continue;
      done.add(material);
      ready.push(renderer.compileAsync(mesh, camera, scene));
      await pause();
      if (signal.aborted || lost) return false;
    }
    await Promise.all(ready);
    if (signal.aborted || lost) return false;
    const programs = (renderer.info.programs ?? []).map((p) => (p as unknown as { program: WebGLProgram }).program);
    return programs.every((p) => context!.getProgramParameter(p, context!.LINK_STATUS));
  }

  if (still) clock = 6;
  setSeason();
  if (signal.aborted || !(await prepareShaders())) {
    dispose();
    return null;
  }

  return {
    setMonth: (next) => {
      target = wrapMonth(next);
      if (still) redraw();
    },
    setView: (w, h, line, front) => {
      if (w < 2 || h < 2) return;
      width = w;
      height = h;
      horizon = keepHorizon(line);
      sky.words.set(front.lowWidth / 2, front.width / 2, 1 - Math.min(front.bottom, horizon - 0.03), 1 - horizon);
      applySize();
      // on an upright screen: stand as high and put the boat as far away as it takes to see all of it below the button
      const focal = h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const top = (front.freeFrom - horizon) * h;
      const distance = Math.min(72, Math.max(44, ((MAST + 0.4) * focal) / Math.max(60, (front.freeTo - front.freeFrom) * h)));
      eye = mixNumber(5.2, Math.min(11, Math.max(8.4, MAST + (top * distance) / focal)), upright);
      start = mixNumber(COURSE_START, courseAt(distance), upright);
      const first = !shown;
      shown = true;
      if (first || !running) {
        advance(0);
        draw();
      }
      if (first) onFirstPicture();
    },
    lean: (x, y) => {
      pointer.set(x, y);
    },
    setRunning: (on) => {
      if (still || on === running) return;
      running = on;
      previous = 0;
      if (on && !request) request = requestAnimationFrame(frame);
      if (!on && request) {
        cancelAnimationFrame(request);
        request = 0;
      }
    },
    stats: () => ({ frames, ratio, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }),
    dispose: () => {
      running = false;
      if (request) cancelAnimationFrame(request);
      dispose();
    },
  };
}
