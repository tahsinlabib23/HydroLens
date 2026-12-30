import * as THREE from 'three';
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COMMON, type Shared } from './glsl.ts';

type Rgb = [number, number, number];
const TAR: Rgb = [0.034, 0.029, 0.026];
const WOOD: Rgb = [0.17, 0.115, 0.068];
const PALE_WOOD: Rgb = [0.3, 0.22, 0.135];
const BAMBOO: Rgb = [0.34, 0.265, 0.14];
const MAT: Rgb = [0.27, 0.205, 0.115];

/** What the surface is made of; the shader draws planks, woven mat or cloth on it. */
const PLAIN = 0;
const PLANKS = 1;
const WOVEN = 2;
const CLOTH = 3;

const VERTEX = /* glsl */ `
attribute vec3 tint;attribute float made;
uniform float uTime;uniform float uAppear;
varying vec3 vW;varying vec3 vN;varying vec3 vTint;varying vec2 vUv;varying float vMade;
void main(){
  vec3 p=position;
  if(made>2.5)p+=normal*sin(uv.x*3.14)*sin(uv.y*3.14)*(.10*sin(uTime*.8+uv.y*2.5)+.05*sin(uTime*2.1+uv.x*5.));
  vec4 w=modelMatrix*vec4(p,1.);vW=w.xyz;vN=mat3(modelMatrix)*normal;vTint=tint;vUv=uv;vMade=made;
  gl_Position=projectionMatrix*viewMatrix*w;}`;
const FRAGMENT = /* glsl */ `
varying vec3 vW;varying vec3 vN;varying vec3 vTint;varying vec2 vUv;varying float vMade;
uniform float uAppear;
void main(){
  hideUnderWater(vW.y);
  // comes out of the haze dot by dot instead of popping up
  if(uAppear<1.&&fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.0671,.00584))))>uAppear)discard;
  vec3 view=normalize(uCam-vW);
  vec3 n=normalize(vN);
  float back=dot(n,view)<0.?1.:0.;if(back>.5)n=-n;
  vec3 c=vTint;
  vec4 grain=texture2D(uNoise,vUv*vec2(.8,.35));
  if(vMade<.5)c*=.8+.4*grain.g;
  else if(vMade<1.5){
    float lap=abs(fract(vUv.y)-.5)*2.;
    c*=(.62+.75*grain.r)*(1.-.45*smoothstep(.86,1.,lap));
    c*=.85+.3*texture2D(uNoise,vUv*vec2(.13,1.7)).a;
  }else if(vMade<2.5){
    vec2 w=vUv*vec2(34.,22.);float over=step(.5,fract((floor(w.x)+floor(w.y))*.5));
    vec2 f=abs(fract(w)-.5)*2.;
    c*=mix(.72,1.12,over)*(1.-.35*smoothstep(.7,1.,max(f.x,f.y)))*(.7+.6*grain.r);
  }else{
    // old cotton: seams, patches in other shades, stains near the foot
    vec2 s=vUv*vec2(4.,6.);vec2 id=floor(s+vec2(0.,step(1.,mod(floor(s.x),2.))*.5));
    float patchy=fract(sin(dot(id,vec2(12.9,78.2)))*437.5);
    c*=.86+.24*patchy;
    if(patchy>.86)c=mix(c,vec3(.36,.19,.10),.55);
    if(patchy<.07)c=mix(c,vec3(.20,.25,.25),.45);
    vec2 e=abs(fract(s)-.5)*2.;
    c*=1.-.2*smoothstep(.93,1.,max(e.x,e.y*.985));
    c*=.72+.5*grain.r;
    c*=mix(.74,1.,smoothstep(0.,.45,vUv.y+(grain.g-.5)*.4));
  }
  float damp=smoothstep(.34,.02,vW.y-uLevel);
  c*=1.-.45*damp*step(vMade,1.5);
  vec3 col=lit(c,n);
  // light falls through the sail from behind
  if(vMade>2.5)col=col*.72+c*uGlow*uSunPower*(.34+.45*max(dot(-n,uSunDir),0.));
  if(vMade>.5&&vMade<1.5)col+=airTowards(-view)*pow(1.-max(dot(n,view),0.),4.)*.12;
  gl_FragColor=toScreen(throughAir(col,vW),1.);
}`;

/** Collects small painted shapes and joins them into one mesh. */
export class Carpenter {
  private parts: THREE.BufferGeometry[];
  constructor() {
    this.parts = [];
  }
  /** `shade`: darkens with height, for things that stand inside the boat. */
  add(geometry: THREE.BufferGeometry, tint: Rgb, made = PLAIN, matrix?: THREE.Matrix4, shade?: (x: number, y: number, z: number) => number): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) g.applyMatrix4(matrix);
    const n = g.attributes.position.count;
    const p = g.attributes.position as THREE.BufferAttribute;
    const colour = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = shade ? shade(p.getX(i), p.getY(i), p.getZ(i)) : 1;
      colour.set([tint[0] * k, tint[1] * k, tint[2] * k], i * 3);
    }
    g.setAttribute('tint', new THREE.BufferAttribute(colour, 3));
    g.setAttribute('made', new THREE.BufferAttribute(new Float32Array(n).fill(made), 1));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.parts.push(g);
    if (g !== geometry) geometry.dispose();
    return this;
  }
  /** A round pole through points [x, y, z]. */
  pole(points: number[][], r: number, tint: Rgb, thin = 1, sides = 6): this {
    const line = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...(p as [number, number, number]))));
    const steps = Math.max(1, (points.length - 1) * (points.length > 2 ? 5 : 1));
    const g = new THREE.TubeGeometry(line, steps, r, sides);
    if (thin !== 1) {
      const p = g.attributes.position as THREE.BufferAttribute;
      const c = new THREE.Vector3();
      for (let i = 0; i <= steps; i++) {
        line.getPointAt(i / steps, c);
        const k = 1 + (thin - 1) * (i / steps);
        for (let j = 0; j <= sides; j++) {
          const at = i * (sides + 1) + j;
          p.setXYZ(at, c.x + (p.getX(at) - c.x) * k, c.y + (p.getY(at) - c.y) * k, c.z + (p.getZ(at) - c.z) * k);
        }
      }
    }
    return this.add(g, tint);
  }
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, tint: Rgb): this {
    return this.add(new THREE.SphereGeometry(1, 12, 9), tint, PLAIN, new THREE.Matrix4().makeScale(rx, ry, rz).setPosition(x, y, z));
  }
  /** Takes over a finished, already painted shape. */
  adopt(g: THREE.BufferGeometry): this {
    this.parts.push(g);
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = mergeBufferGeometries(this.parts, false)!;
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return g;
  }
}

const LENGTH = 11;
const BEAM = 2.5;
const halfBeam = (u: number) => (BEAM / 2) * Math.pow(Math.sin(Math.PI * Math.min(0.985, 0.04 + 0.945 * u)), 0.72) * (u > 0.5 ? 1 - 0.16 * (u - 0.5) * 2 : 1);
const sheer = (u: number) => 0.62 + 1.75 * Math.pow(Math.max(0, 0.5 - u) * 2, 2.7) + 1.05 * Math.pow(Math.max(0, u - 0.5) * 2, 2.6);
const keel = (u: number) => -0.42 + (u < 0.5 ? 2.35 : 1.72) * Math.pow(Math.abs(u - 0.5) * 2, 3.4);

/** The crescent hull of a Bengal country boat: low in the middle, high at the stern (u = 0), pointed at the bow (u = 1). */
function hull(inset: number): THREE.BufferGeometry {
  const along = 44;
  const round = 12;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= along; i++) {
    const u = i / along;
    for (let j = 0; j <= round * 2; j++) {
      const a = ((j - round) / round) * (Math.PI / 2);
      const side = Math.sign(a) * Math.pow(Math.abs(Math.sin(a)), 0.72);
      const x = side * Math.max(0.03, halfBeam(u) - inset);
      const y = keel(u) + inset * 1.6 + (sheer(u) - keel(u) - inset * 1.6) * Math.pow(1 - Math.cos(a), 0.86);
      position.push(x, y, (u - 0.5) * LENGTH);
      uv.push(u * 6, (Math.abs(j - round) / round) * 7);
      if (i < along && j < round * 2) {
        const k = i * (round * 2 + 1) + j;
        index.push(k, k + 1, k + round * 2 + 1, k + 1, k + round * 2 + 2, k + round * 2 + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A man of ordinary size: checked lungi, bare arms, a gamcha around the head. */
function person(c: Carpenter, x: number, y: number, z: number, turn: number, shirt: Rgb, lungi: Rgb, hands: Array<[number, number, number]>) {
  const skin: Rgb = [0.15, 0.085, 0.05];
  const at = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
  const body = new Carpenter();
  for (const s of [-1, 1]) {
    body.pole([[s * 0.1, 0, s * 0.07], [s * 0.095, 0.25, s * 0.05], [s * 0.09, 0.5, 0.02]], 0.052, skin);
    body.ball(s * 0.1, 0.03, 0.06 + s * 0.07, 0.045, 0.03, 0.11, skin);
  }
  const skirt = new THREE.CylinderGeometry(0.155, 0.225, 0.68, 14, 3, false);
  body.add(skirt, lungi, PLAIN, new THREE.Matrix4().makeScale(1, 1, 0.78).setPosition(0, 0.62, 0.01));
  const chest = new THREE.LatheGeometry([[0.14, 0], [0.155, 0.12], [0.185, 0.3], [0.19, 0.42], [0.12, 0.5], [0.06, 0.54]].map(([r, h]) => new THREE.Vector2(r, h)), 14);
  body.add(chest, shirt, PLAIN, new THREE.Matrix4().makeRotationX(0.1).multiply(new THREE.Matrix4().makeScale(1.05, 1, 0.68)).setPosition(0, 0.92, 0));
  body.pole([[0, 1.4, 0.05], [0, 1.52, 0.07]], 0.052, skin);
  body.ball(0, 1.61, 0.085, 0.083, 0.108, 0.098, skin);
  body.ball(0, 1.665, 0.07, 0.1, 0.07, 0.112, [0.34, 0.055, 0.04]);
  hands.forEach(([hx, hy, hz], i) => {
    const s = i ? 1 : -1;
    const shoulder = [s * 0.19, 1.34, 0.04];
    const elbow = [(shoulder[0] + hx) / 2 + s * 0.08, (shoulder[1] + hy) / 2 - 0.09, (shoulder[2] + hz) / 2 - 0.03];
    body.pole([shoulder, elbow, [hx, hy, hz]], 0.043, skin, 0.72);
    body.ball(hx, hy, hz, 0.045, 0.045, 0.05, skin);
  });
  const g = body.build().applyMatrix4(at);
  c.adopt(g);
}
/** A sail of old cotton hanging from a yard; wind fills it to the front. */
function sail(top: number, foot: number, low: number, high: number, z: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 16, 16);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5;
    const v = p.getY(i) + 0.5;
    const width = foot + (top - foot) * v;
    const belly = Math.sin(Math.PI * u) * Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * v)), 0.8);
    p.setXYZ(i, (u - 0.5) * width * (1 - 0.05 * belly), low + (high - low) * v - (1 - Math.pow(Math.abs(u - 0.5) * 2, 2)) * 0.16 * (1 - v) + (u - 0.5) * 0.5 * v, z + belly * 0.95);
  }
  g.computeVertexNormals();
  return g;
}

export interface BoatLook {
  sail?: Rgb;
  /** how far the yard is turned towards the wind */
  brace?: number;
}

export function buildBoat({ sail: cloth, brace = 0 }: BoatLook): THREE.BufferGeometry {
  const c = new Carpenter();
  const mid = (z: number) => z / LENGTH + 0.5;
  c.add(hull(0), TAR, PLANKS);
  c.add(hull(0.07), WOOD, PLANKS, undefined, (_x, y, z) => 0.3 + 0.7 * Math.min(1, Math.max(0, (y - keel(mid(z))) / (sheer(mid(z)) - keel(mid(z))))));
  // rails, with a worn, lighter edge
  for (const s of [-1, 1]) {
    const line = Array.from({ length: 23 }, (_, i) => {
      const u = 0.005 + (i / 22) * 0.99;
      return [s * (halfBeam(u) - 0.02), sheer(u) + 0.015, (u - 0.5) * LENGTH];
    });
    c.pole(line, 0.06, PALE_WOOD, 1, 5);
    c.pole(line.map(([x, y, z]) => [x * 1.012, y - 0.2, z]), 0.032, WOOD, 1, 4);
  }
  // deck of split bamboo, fore and aft of the shelter
  for (let i = 0; i < 40; i++) {
    const z = -3.6 + i * 0.19;
    const w = halfBeam(mid(z)) * 1.72;
    const k = 0.72 + ((i * 7) % 5) * 0.11;
    c.add(new THREE.BoxGeometry(w, 0.035, 0.165), [BAMBOO[0] * k, BAMBOO[1] * k, BAMBOO[2] * k], PLAIN, new THREE.Matrix4().setPosition(0, sheer(mid(z)) - 0.16, z));
  }
  // the shelter: a low arch of woven bamboo on hoops
  const arch = new THREE.CylinderGeometry(1, 1, 3.3, 22, 6, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
  const flat = new THREE.Matrix4().makeScale(1.13, 1.12, 1).setPosition(0, 0.56, -1.05);
  c.add(arch, MAT, WOVEN, flat);
  c.add(new THREE.CylinderGeometry(0.985, 0.985, 3.2, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), [0.045, 0.034, 0.02], PLAIN, flat);
  for (const z of [-2.68, -1.55, -0.45, 0.58])
    c.pole(Array.from({ length: 9 }, (_, i) => [Math.cos((i / 8) * Math.PI) * 1.15, 0.56 + Math.sin((i / 8) * Math.PI) * 1.14, z]), 0.035, BAMBOO, 1, 5);
  for (const a of [0.55, 1.57, 2.59]) c.pole([[Math.cos(a) * 1.17, 0.56 + Math.sin(a) * 1.16, -2.75], [Math.cos(a) * 1.17, 0.56 + Math.sin(a) * 1.16, 0.65]], 0.026, BAMBOO, 1, 5);
  // jute sacks and clay pots before the mast
  const sacks: number[][] = [[-0.4, 0.62, 2.95, 0.2], [0.36, 0.62, 3.05, 1.5], [0.02, 0.88, 3, 0.8], [-0.1, 0.62, 3.6, 0.4]];
  for (const [x, y, z, a] of sacks) c.add(new THREE.SphereGeometry(1, 12, 9), [0.3, 0.225, 0.13], WOVEN, new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeScale(0.52, 0.2, 0.32)).setPosition(x, y, z));
  c.ball(0.55, 0.62, 1.15, 0.17, 0.16, 0.17, [0.22, 0.09, 0.045]).ball(0.3, 0.6, 1.0, 0.13, 0.12, 0.13, [0.25, 0.1, 0.05]);

  if (cloth) {
    const mastZ = 1.75;
    c.pole([[0, 0, mastZ], [0.02, 3.6, mastZ - 0.03], [0.05, 7.3, mastZ - 0.1]], 0.085, WOOD, 0.55, 8);
    const turned = new THREE.Matrix4().makeRotationY(brace).setPosition(0, 0, mastZ + 0.12);
    c.add(sail(3.9, 3.2, 1.75, 6.35, 0), cloth, CLOTH, turned);
    const rig = new Carpenter();
    rig.pole([[-2.12, 6.1, 0], [0, 6.42, 0], [2.12, 6.62, 0]], 0.055, BAMBOO, 1, 6);
    rig.pole([[-1.68, 1.72, 0.02], [1.68, 1.72, 0.02]], 0.04, BAMBOO, 1, 6);
    c.adopt(rig.build().applyMatrix4(turned));
    const rope: Rgb = [0.1, 0.08, 0.055];
    const end = (x: number, y: number) => new THREE.Vector3(x, y, 0).applyMatrix4(turned);
    const yardLeft = end(-2.12, 6.1);
    const footLeft = end(-1.68, 1.72);
    const footRight = end(1.68, 1.72);
    c.pole([[0.05, 7.15, mastZ - 0.1], [0, sheer(0.99) + 0.05, LENGTH / 2 - 0.2]], 0.014, rope, 1, 3);
    c.pole([[0.05, 7.15, mastZ - 0.1], [0.75, sheer(0.2), -3.3]], 0.014, rope, 1, 3);
    c.pole([[0.05, 7.15, mastZ - 0.1], [-0.75, sheer(0.2), -3.3]], 0.014, rope, 1, 3);
    c.pole([yardLeft.toArray(), [-0.8, sheer(0.22), -3]], 0.011, rope, 1, 3);
    c.pole([footLeft.toArray(), [-1.1, 0.75, -0.2]], 0.012, rope, 1, 3);
    c.pole([footRight.toArray(), [1.1, 0.75, -0.2]], 0.012, rope, 1, 3);
    // the steersman on the stern, both hands on the long steering oar
    person(c, 0.05, sheer(0.12) - 0.12, -4.1, 0.25, [0.42, 0.42, 0.39], [0.06, 0.11, 0.17], [[0.28, 1.1, 0.34], [0.42, 1.18, 0.12]]);
    c.pole([[0.32, sheer(0.12) + 1.15, -3.72], [0.62, 1.5, -5.1], [1.02, -0.5, -6.9]], 0.042, WOOD, 1, 6);
    c.add(new THREE.BoxGeometry(0.05, 1.5, 0.34), WOOD, PLAIN, new THREE.Matrix4().makeRotationX(0.72).setPosition(0.98, -0.25, -6.7));
    // someone sitting in front of the shelter
    c.ball(-0.35, 0.86, 1.25, 0.2, 0.3, 0.19, [0.36, 0.055, 0.06]).ball(-0.35, 1.23, 1.28, 0.1, 0.12, 0.11, [0.36, 0.055, 0.06]).ball(-0.35, 1.22, 1.335, 0.072, 0.09, 0.07, [0.16, 0.09, 0.055]);
    c.ball(-0.33, 0.62, 1.45, 0.25, 0.13, 0.24, [0.36, 0.055, 0.06]);
  }
  return c.build();
}

/** The shared look of everything made by hand: boats, poles, the lift net's frame. */
export function madeMaterial(shared: Shared) {
  const uAppear = { value: 1 };
  const material = new THREE.ShaderMaterial({ uniforms: { ...shared, uAppear }, vertexShader: VERTEX, fragmentShader: COMMON + FRAGMENT, side: THREE.DoubleSide });
  return { material, uAppear };
}
