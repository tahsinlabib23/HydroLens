import * as THREE from 'three';
import { COMMON, type Shared } from './glsl.ts';
import { bankEdge, FAR_BANK, groundAt, growthAt, HOMESTEAD } from './ground.ts';

/** Always the same "random" numbers, so that the scene looks the same on every visit. */
export function randomFrom(seed: number) {
  let s = seed;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return (from: number, to: number) => from + (to - from) * next();
}

export type Sheet = 'trees' | 'kash' | 'small' | 'homestead';
interface Kind {
  sheet: Sheet;
  /** column and row in the sheet, and how many of each it has */
  cell: [number, number];
  of: [number, number];
  /** width and height in metres */
  size: [number, number];
  sway: number;
  /** follows the seasons (0 = never changes) */
  season: number;
}
const KINDS = {
  bamboo: { sheet: 'trees', cell: [0, 0], of: [2, 2], size: [11, 11], sway: 0.35, season: 0.35 },
  broadleaf: { sheet: 'trees', cell: [1, 0], of: [2, 2], size: [11, 11], sway: 0.12, season: 0.3 },
  palms: { sheet: 'trees', cell: [0, 1], of: [2, 2], size: [11, 11], sway: 0.2, season: 0.2 },
  bananas: { sheet: 'trees', cell: [1, 1], of: [2, 2], size: [5.6, 5.6], sway: 0.18, season: 0.3 },
  kashA: { sheet: 'kash', cell: [0, 0], of: [2, 2], size: [2.9, 2.9], sway: 0.22, season: 1 },
  kashB: { sheet: 'kash', cell: [0, 1], of: [2, 2], size: [2.9, 2.9], sway: 0.22, season: 1 },
  hyacinthA: { sheet: 'small', cell: [0, 0], of: [4, 2], size: [1.4, 1.4], sway: 0.02, season: 0.2 },
  hyacinthB: { sheet: 'small', cell: [1, 0], of: [4, 2], size: [1.4, 1.4], sway: 0.02, season: 0.2 },
  grass: { sheet: 'small', cell: [2, 0], of: [4, 2], size: [1.3, 1.3], sway: 0.05, season: 1 },
  shrub: { sheet: 'small', cell: [3, 0], of: [4, 2], size: [2.8, 2.8], sway: 0.06, season: 0.5 },
  egret: { sheet: 'small', cell: [0, 1], of: [4, 2], size: [1, 1], sway: 0, season: 0 },
  egretFeeding: { sheet: 'small', cell: [1, 1], of: [4, 2], size: [1, 1], sway: 0, season: 0 },
  straw: { sheet: 'small', cell: [2, 1], of: [4, 2], size: [3.8, 3.8], sway: 0, season: 0 },
  homestead: { sheet: 'homestead', cell: [0, 0], of: [1, 1], size: [26, 13], sway: 0, season: 0 },
} satisfies Record<string, Kind>;
export type KindName = keyof typeof KINDS;

export interface Plant {
  kind: KindName;
  x: number;
  y: number;
  z: number;
  scale?: number;
  flip?: boolean;
  /** 1 = as painted; darker below */
  tone?: number;
}

const VERTEX = /* glsl */ `
attribute vec3 place;attribute vec4 cell;attribute vec4 look;attribute vec2 size;
uniform float uTime;
varying vec2 vUv;varying vec3 vW;varying vec2 vLook;varying float vUp;
void main(){
  vec4 w=modelMatrix*vec4(place,1.);
  w.xy+=vec2(position.x,position.y)*size;
  float gust=sin(uTime*.55+place.x*.045+place.z*.03)*.5+.5;
  w.x+=look.z*size.y*.09*position.y*position.y*(gust*1.1+.35*sin(uTime*1.7+look.x)-.2);
  vW=w.xyz;vUp=position.y;vLook=vec2(look.y,look.w);
  vUv=cell.xy+vec2(position.x+.5,position.y)*cell.zw;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;
const FRAGMENT = /* glsl */ `
varying vec2 vUv;varying vec3 vW;varying vec2 vLook;varying float vUp;
uniform sampler2D uSheet;uniform float uPlumes;uniform float uSharp;
void main(){
  hideUnderWater(vW.y);
  vec4 t=texture2D(uSheet,vUv);
  // the second picture of a kash tuft has its flowers
  if(uPlumes>.5)t=mix(t,texture2D(uSheet,vUv+vec2(.5,0.)),uBloom);
  float a=uSharp>.5?clamp((t.a-.42)/max(fwidth(t.a),.001)+.5,0.,1.):t.a;
  if(a<(uSharp>.5?.08:.45))discard;
  vec3 c=fromSrgb(t.rgb/max(t.a,.02));
  float grey=dot(c,vec3(.33,.55,.12));
  float leafy=clamp((c.g-max(c.r,c.b)*.98)*14.,0.,1.);
  c=mix(c,vec3(1.45,1.2,.72)*grey,leafy*(1.-uGreen)*vLook.y*.85);
  vec3 light=uZenith*1.0+uHorizon*.62+uGlow*uSunPower*.3;
  c*=light*vLook.x*mix(.72,1.,smoothstep(0.,.3,vUp));
  gl_FragColor=toScreen(throughAir(c,vW),a);
}`;

export function createPlanter(shared: Shared, sheets: Record<Sheet, THREE.Texture>, multisampled: boolean) {
  const card = new THREE.PlaneGeometry(1, 1, 1, 3).translate(0, 0.5, 0);
  const materials = new Map<Sheet, THREE.ShaderMaterial>();
  const made: THREE.InstancedBufferGeometry[] = [];
  for (const sheet of Object.keys(sheets) as Sheet[])
    materials.set(
      sheet,
      new THREE.ShaderMaterial({
        uniforms: { ...shared, uSheet: { value: sheets[sheet] }, uPlumes: { value: sheet === 'kash' ? 1 : 0 }, uSharp: { value: multisampled ? 1 : 0 } },
        vertexShader: VERTEX,
        fragmentShader: COMMON + FRAGMENT,
        side: THREE.DoubleSide,
        alphaToCoverage: multisampled,
      }),
    );

  /** Plants of one sheet, drawn together. */
  function plant(sheet: Sheet, list: Plant[]): THREE.Mesh {
    const mine = list.filter((p) => KINDS[p.kind].sheet === sheet).sort((a, b) => b.z - a.z);
    const g = new THREE.InstancedBufferGeometry();
    g.index = card.index;
    g.setAttribute('position', card.attributes.position);
    const place = new Float32Array(mine.length * 3);
    const cell = new Float32Array(mine.length * 4);
    const look = new Float32Array(mine.length * 4);
    const size = new Float32Array(mine.length * 2);
    mine.forEach((p, i) => {
      const k: Kind = KINDS[p.kind];
      const s = p.scale ?? 1;
      const w = 1 / k.of[0];
      const h = 1 / k.of[1];
      // half a dot is left out all round, so that the neighbour in the sheet never shows
      const u = k.cell[0] * w + 0.001;
      const v = 1 - (k.cell[1] + 1) * h + 0.001;
      place.set([p.x, p.y, p.z], i * 3);
      size.set([k.size[0] * s, k.size[1] * s], i * 2);
      cell.set(p.flip ? [u + w - 0.002, v, -(w - 0.002), h - 0.003] : [u, v, w - 0.002, h - 0.003], i * 4);
      look.set([p.x * 1.7 + p.z, p.tone ?? 1, k.sway, k.season], i * 4);
    });
    g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 3));
    g.setAttribute('cell', new THREE.InstancedBufferAttribute(cell, 4));
    g.setAttribute('look', new THREE.InstancedBufferAttribute(look, 4));
    g.setAttribute('size', new THREE.InstancedBufferAttribute(size, 2));
    g.instanceCount = mine.length;
    made.push(g);
    const mesh = new THREE.Mesh(g, materials.get(sheet)!);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }
  return {
    plant,
    dispose: () => {
      card.dispose();
      for (const g of made) g.dispose();
      for (const m of materials.values()) m.dispose();
    },
  };
}

/** Everything that grows, stands or is built on the land. */
export function growPlants(): Plant[] {
  const out: Plant[] = [];
  const r = randomFrom(4711);
  const stand = (kind: KindName, x: number, z: number, scale: number, sink = 0.05, tone = r(0.88, 1.08)) => {
    const ground = groundAt(x, z);
    // nothing takes root where the river stands most of the year
    if (ground > 1.4) out.push({ kind, x, z, y: ground - sink, scale, flip: r(0, 1) > 0.5, tone });
  };

  // the homestead and the trees around it
  out.push({ kind: 'homestead', x: HOMESTEAD.x, z: HOMESTEAD.z, y: groundAt(HOMESTEAD.x + 4, HOMESTEAD.z) - 0.25 });
  stand('straw', HOMESTEAD.x + 11.6, HOMESTEAD.z + 6, 0.95);
  stand('straw', HOMESTEAD.x - 12.5, HOMESTEAD.z + 3, 0.8);
  for (const [kind, dx, dz, s] of [
    ['bamboo', 9.6, -6, 0.95], ['bamboo', -17, -3, 1.1], ['bananas', 10.8, 3.2, 0.95], ['bananas', -13.6, 1.5, 1], ['palms', 5.6, -9, 1.15], ['palms', -9, -12, 1.1],
    ['broadleaf', -22, -4, 1.1], ['broadleaf', 3, -14, 1.1], ['bananas', 13.4, 5.4, 0.7], ['bamboo', -28, 3, 1],
  ] as Array<[KindName, number, number, number]>) stand(kind, HOMESTEAD.x + dx, HOMESTEAD.z + dz, s);
  // village trees further along the bank
  for (let i = 0; i < 100; i++) {
    const z = -r(118, 330);
    const x = bankEdge(z) - r(7, 130);
    stand((['bamboo', 'broadleaf', 'broadleaf', 'palms', 'bananas'] as KindName[])[Math.floor(r(0, 5))], x, z, r(0.75, 1.2));
  }
  // grass, low bushes and some kash along the edge of the bank
  for (let i = 0; i < 900; i++) {
    const d = 12 * Math.pow(200 / 13, r(0, 1));
    const x = bankEdge(-d) - 0.1 - Math.pow(r(0, 1), 1.6) * 9;
    const pick = r(0, 1);
    if (pick < 0.8) stand('grass', x, -d, r(0.6, 1.15), 0.08);
    else if (pick < 0.9 && d > 40) stand('shrub', x - 1.6, -d, r(0.4, 0.75), 0.12);
    else if (d > 34) stand(pick < 0.95 ? 'kashA' : 'kashB', x - 0.8, -d, r(0.55, 0.85), 0.1);
  }
  // a fringe of grass along the very edge
  for (let i = 0; i < 620; i++) {
    const d = 11 * Math.pow(150 / 11, r(0, 1));
    stand('grass', bankEdge(-d) - 1.25 - r(-0.35, 1.1), -d, r(0.5, 0.95), 0.1, r(0.7, 1));
  }
  // kash on the big char
  let left = 1050;
  for (let tries = 0; tries < 9000 && left > 0; tries++) {
    const d = 20 * Math.pow(170 / 20, r(0, 1));
    const x = r(20, 24 + d * 0.95);
    if (growthAt(x, -d) < r(0.25, 0.95)) continue;
    left--;
    stand(r(0, 1) > 0.5 ? 'kashA' : 'kashB', x, -d, r(0.62, 1.02), 0.08);
    if (r(0, 1) < 0.35) stand('grass', x + r(-1.6, 1.6), -d + r(0, 1.5), r(0.7, 1.2), 0.06);
  }
  // chars further out: kash in front, a few trees and houses behind
  for (const [cx, cz, rx, rz, tufts, trees] of [[7, -262, 20, 40, 300, 12], [-78, -330, 24, 44, 160, 16], [82, -345, 26, 50, 160, 14], [20, -440, 44, 22, 60, 24]]) {
    for (let i = 0; i < tufts; i++) {
      const x = cx + r(-1, 1) * rx;
      const z = cz + r(-1, 1) * rz;
      if (growthAt(x, z) > 0.4) stand('kashA', x, z, r(0.8, 1.25));
    }
    for (let i = 0; i < trees; i++) {
      const x = cx + r(-0.75, 0.75) * rx;
      const z = cz - r(0.05, 0.75) * rz;
      stand((['bamboo', 'bananas', 'broadleaf', 'palms'] as KindName[])[i % 4], x, z, r(0.6, 0.9));
    }
  }
  out.push({ kind: 'homestead', x: 13, z: -272, y: groundAt(13, -272) - 0.2, scale: 0.72, flip: true });
  // the tree line on the far embankment
  for (let i = 0; i < 620; i++) {
    const z = FAR_BANK - r(8, 60);
    stand((['bamboo', 'broadleaf', 'broadleaf', 'broadleaf', 'palms'] as KindName[])[Math.floor(r(0, 5))], r(-520, 520), z, r(0.8, 1.5), 3.2);
  }
  return out;
}

/** Soft shadows on the ground under the larger things: [x, z, radius, strength]. */
export function shadeOf(plants: Plant[]): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (const p of plants) {
    if (p.z < -200) continue;
    if (p.kind === 'homestead') out.push([p.x - 4, p.z - 1, 9, 0.6], [p.x + 5, p.z - 1, 8, 0.6]);
    else if (p.kind === 'bamboo' || p.kind === 'broadleaf') out.push([p.x, p.z, 6, 0.55]);
    else if (p.kind === 'bananas' || p.kind === 'straw') out.push([p.x, p.z, 3.4, 0.5]);
    else if (p.kind.startsWith('kash') && p.z > -90) out.push([p.x, p.z, 1.5 * (p.scale ?? 1), 0.42]);
  }
  return out;
}

/** One raft of water hyacinth, around its own middle. */
export function hyacinthRaft(seed: number, count: number, rx: number, rz: number): Plant[] {
  const r = randomFrom(seed);
  return Array.from({ length: count }, () => {
    const a = r(0, 6.283);
    // a ragged outline, with loose plants around it
    const reach = 0.72 + 0.22 * Math.sin(a * 2 + seed) + 0.16 * Math.sin(a * 5 + seed * 3);
    const d = Math.sqrt(r(0, 1)) * reach * (r(0, 1) > 0.93 ? 1.45 : 1);
    return { kind: r(0, 1) > 0.55 ? 'hyacinthA' : 'hyacinthB', x: Math.cos(a) * d * rx, y: r(-0.09, -0.03), z: Math.sin(a) * d * rz, scale: r(0.4, 0.72) * (1.15 - d * 0.35), flip: r(0, 1) > 0.5, tone: r(0.5, 0.78) } as Plant;
  });
}
