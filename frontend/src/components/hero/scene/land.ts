import * as THREE from 'three';
import { COMMON, type Shared } from './glsl.ts';
import { bankEdge, BANK_TOP, FAN, fanDistance, fanHalfWidth, groundAt, growthAt, rough, smooth } from './ground.ts';

/** One height per step of the fan-shaped grid; the ground is built from it and the water reads its depth from it. */
export interface HeightField {
  heights: Float32Array;
  centreX: number;
}
export function measureGround(centreX: number): HeightField {
  const { cols, rows } = FAN;
  const heights = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    const d = fanDistance(j / (rows - 1));
    const half = fanHalfWidth(d);
    for (let i = 0; i < cols; i++) heights[j * cols + i] = groundAt(centreX + ((i / (cols - 1)) * 2 - 1) * half, -d);
  }
  return { heights, centreX };
}
export function heightTexture({ heights }: HeightField): THREE.DataTexture {
  const half = new Uint16Array(heights.length);
  for (let i = 0; i < heights.length; i++) half[i] = THREE.DataUtils.toHalfFloat(heights[i]);
  const t = new THREE.DataTexture(half, FAN.cols, FAN.rows, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const VERTEX = /* glsl */ `
attribute vec3 kind;varying vec3 vW;varying vec3 vN;varying vec3 vKind;
void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=normal;vKind=kind;gl_Position=projectionMatrix*viewMatrix*w;}`;

// kind.x: how much grows here, kind.y: 1 on the freshly cut bank, kind.z: shade from things standing above
const FRAGMENT = /* glsl */ `
varying vec3 vW;varying vec3 vN;varying vec3 vKind;
uniform sampler2D uSand,uMud,uGrass,uSandNor,uMudNor;
void main(){
  hideUnderWater(vW.y);
  vec2 p=vW.xz;float dist=length(uCam-vW);
  vec4 broad=texture2D(uNoise,p*.011),mid=texture2D(uNoise,p*.06+.37),fine=texture2D(uNoise,p*.31);
  float above=vW.y-uLevel+(mid.r-.5)*.34+(broad.g-.5)*.3;
  float near=smoothstep(95.,18.,dist);
  vec3 n=normalize(vN);

  // char sand: pale, a little mica, drawn into ripples by water and wind
  vec3 sand=mix(fromSrgb(texture2D(uSand,p*.23).rgb),fromSrgb(texture2D(uSand,p*.047+.4).rgb),.5);
  sand=mix(vec3(dot(sand,vec3(.35,.5,.15))),sand,.55)*vec3(2.3,2.12,1.86)*(.74+.52*mid.g);
  float wave=p.x*1.5+p.y*2.6+(mid.r-.5)*13.+(broad.g-.5)*40.;
  float slope=cos(wave)*near*smoothstep(.36,.62,broad.b+mid.g*.3);
  sand*=1.+.10*slope;
  // lines the falling water leaves on a beach, one below the other
  float lines=abs(fract((vW.y+(mid.r-.5)*.3)*3.4)-.5)*2.;
  sand*=1.-.16*smoothstep(.72,1.,lines)*smoothstep(1.6,.1,above)*step(vKind.x,.5);

  vec3 mud=mix(fromSrgb(texture2D(uMud,p*.21).rgb),fromSrgb(texture2D(uMud,p*.05).rgb),.4)*vec3(1.5,1.32,1.05);
  vec3 grass=mix(vec3(.21,.175,.095),vec3(.085,.115,.036),clamp(uGreen*.95+(mid.g-.5)*.5,0.,1.));
  grass*=.35+.95*fine.a+.9*(mid.r-.25);
  grass=mix(grass,vec3(.17,.15,.075),smoothstep(.5,.75,mid.b)*.45);
  grass=mix(grass,fromSrgb(texture2D(uGrass,p*.3).rgb)*vec3(1.5,1.7,1.05),.45);

  float grown=smoothstep(.18,.62,vKind.x*(.55+.9*mid.b)+(fine.r-.5)*.4)*smoothstep(.05,.5,above);
  vec3 c=mix(sand,grass,grown);
  vec3 bump=vec3(0.);
  bump.xz=(texture2D(uSandNor,p*.17).rg*2.-1.)*.3*near;
  bump.x+=slope*.22*(1.-grown);bump.z+=slope*.34*(1.-grown);

  // the cut bank: layers of silt and fine sand, the way the river laid them down
  if(vKind.y>.01){
    vec2 q=vec2(p.y*.9+p.x*.35,vW.y);
    float y=vW.y+(texture2D(uNoise,q*vec2(.02,.0)+.2).r-.5)*.9;
    float band=texture2D(uNoise,vec2(q.x*.006,y*.29)).r*.6+texture2D(uNoise,vec2(q.x*.017,y*1.1+.4)).g*.4;
    vec3 soil=mix(vec3(.135,.098,.06),vec3(.275,.215,.14),smoothstep(.38,.64,band));
    soil=mix(soil,vec3(.085,.066,.045),smoothstep(${(BANK_TOP - 0.75).toFixed(2)},${(BANK_TOP - 0.1).toFixed(2)},y));
    float cracks=texture2D(uNoise,q*vec2(.16,.035)).b*.7+texture2D(uNoise,q*vec2(.45,.12)).b*.3;
    soil*=.5+.95*smoothstep(.25,.7,cracks);
    soil*=.75+.5*texture2D(uMud,q*.33).g/.45*.5+.1;
    // roots and grass hanging over the edge
    float hang=smoothstep(${(BANK_TOP - 0.55).toFixed(2)},${(BANK_TOP + 0.1).toFixed(2)},vW.y+(texture2D(uNoise,vec2(q.x*.35,.1)).a-.5)*1.5+(fine.r-.5)*.3);
    soil=mix(soil,grass*.8,hang*.92);
    c=mix(c,soil,vKind.y);
    vec3 mn=texture2D(uMudNor,q*.24).rgb*2.-1.;
    bump=mix(bump,vec3(mn.y*.15,mn.y*.5,mn.x*.55),vKind.y);
  }
  // wet ground near the water is dark and shines a little
  float wet=smoothstep(mix(.42,.9,uRain),.0,above-uRain*.25);
  c=mix(c,mix(c,mud,.5),smoothstep(.3,-.1,above)*(1.-vKind.y));
  c*=1.-.52*wet-.18*uRain*(1.-wet);
  n=normalize(n+bump*(1.-wet*.6));
  vec3 view=normalize(uCam-vW);
  vec3 col=lit(c,n)*(1.-vKind.z);
  float shine=pow(1.-max(dot(n,view),0.),4.)*wet*.5;
  col=mix(col,airTowards(-view)*.8,shine);
  gl_FragColor=toScreen(throughAir(col,vW),1.);
}`;

export interface Ground {
  mesh: THREE.Group;
  dispose: () => void;
}

/** `shade`: soft shadows under trees and houses, given as [x, z, radius, strength]. */
export function createLand(shared: Shared, field: HeightField, textures: Record<'uSand' | 'uMud' | 'uGrass' | 'uSandNor' | 'uMudNor', THREE.Texture>, shade: Array<[number, number, number, number]>): Ground {
  const uniforms: Record<string, THREE.IUniform> = { ...shared };
  for (const [name, value] of Object.entries(textures)) uniforms[name] = { value };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: COMMON + FRAGMENT, side: THREE.DoubleSide });
  // Hundreds of small shadows: each is noted in the 10 m squares it touches, so that a point only looks at its neighbours
  const squares = new Map<number, typeof shade>();
  const square = (x: number, z: number) => Math.floor(x / 10) * 1000 + Math.floor(z / 10);
  for (const s of shade)
    for (const key of new Set([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => square(s[0] + i * s[2], s[1] + j * s[2]))))) {
      const list = squares.get(key);
      if (list) list.push(s);
      else squares.set(key, [s]);
    }
  const shadeAt = (x: number, z: number) => {
    let light = 1;
    for (const [sx, sz, r, k] of squares.get(square(x, z)) ?? []) {
      const d = ((x - sx) * (x - sx) + (z - sz) * (z - sz)) / (r * r);
      if (d < 1) light *= 1 - k * (1 - d) * (1 - d);
    }
    return 1 - light;
  };

  const { cols, rows } = FAN;
  const count = cols * rows;
  const position = new Float32Array(count * 3);
  const kind = new Float32Array(count * 3);
  for (let j = 0; j < rows; j++) {
    const d = fanDistance(j / (rows - 1));
    const half = fanHalfWidth(d);
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const x = field.centreX + ((i / (cols - 1)) * 2 - 1) * half;
      const y = field.heights[k];
      position[k * 3] = x;
      position[k * 3 + 1] = y;
      position[k * 3 + 2] = -d;
      if (y < -1) continue;
      kind[k * 3] = growthAt(x, -d);
      kind[k * 3 + 2] = shadeAt(x, -d);
    }
  }
  const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let at = 0;
  for (let j = 0; j < rows - 1; j++)
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      // squares that lie deep under water all year are left out
      if (Math.max(field.heights[a], field.heights[a + 1], field.heights[a + cols], field.heights[a + cols + 1]) < -1.2) continue;
      index.set([a, a + 1, a + cols, a + 1, a + cols + 1, a + cols], at);
      at += 6;
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('kind', new THREE.BufferAttribute(kind, 3));
  geometry.setIndex(new THREE.BufferAttribute(index.slice(0, at), 1));
  geometry.computeVertexNormals();
  upright(geometry);

  const bank = cutBankGeometry();
  const group = new THREE.Group();
  const parts = [geometry, bank, fallenEarth()];
  for (const g of parts) {
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return {
    mesh: group,
    dispose: () => {
      for (const g of parts) g.dispose();
      material.dispose();
    },
  };
}

/** Ground is seen from above: its normals must point up whichever way its triangles turn. */
function upright(g: THREE.BufferGeometry) {
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
}

/** The face of the high bank, from the turf that hangs over the edge down to the water. */
function cutBankGeometry(): THREE.BufferGeometry {
  const along = 620;
  const down = 22;
  const position: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= along; i++) {
    const d = 9 * Math.pow(215 / 9, i / along);
    const z = -d;
    const e = 0.4;
    const edge = bankEdge(z);
    const tx = bankEdge(z - e) - bankEdge(z + e);
    const len = Math.hypot(tx, 2 * e);
    const outX = (2 * e) / len;
    const outZ = tx / len;
    const crumbled = Math.pow(rough(d * 0.23, 5.5), 2) * 1.5;
    const topY = groundAt(edge - 1.8, z);
    for (let j = 0; j <= down; j++) {
      let out: number;
      let y: number;
      if (j < 3) {
        out = [-1.9, -0.8, 0.12][j];
        y = topY + [0.02, 0.05, 0.0][j] + (rough(d * 1.7, j) - 0.5) * 0.12;
      } else {
        const t = (j - 3) / (down - 3);
        y = topY - 0.18 - t * (topY + 1.2);
        // pillars and hollows between vertical cracks, then the heap at the foot
        const pillar = rough(d * 0.55, y * 0.25) - 0.45;
        const lump = rough(d * 1.5, y * 1.3) - 0.5;
        out = -0.08 + t * 0.55 + pillar * 1.15 * smooth(0, 0.2, t) + lump * 0.42 + crumbled * smooth(0.45, 1, t) * 1.7;
      }
      position.push(edge + outX * out, y, z + outZ * out);
      kind.push(0.95, j < 2 ? 0 : 1, 0);
      if (i < along && j < down) {
        const a = i * (down + 1) + j;
        index.push(a, a + 1, a + down + 1, a + 1, a + down + 2, a + down + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // the face looks out over the river, to the right
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) if (n.getX(i) + n.getY(i) * 0.4 < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}

/** Blocks of earth that have slid into the water, the river takes them next. */
function fallenEarth(): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const kind: number[] = [];
  const lump = new THREE.IcosahedronGeometry(1, 3);
  const p = lump.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < 150; i++) {
    const r = (k: number) => rough(i * 7.31 + k * 3.7, k * 11.3 + i * 0.77);
    const d = 15 * Math.pow(170 / 15, Math.min(1, i / 150 + rough(i * 3.3, 1.5) * 0.06));
    const size = 0.14 + Math.pow(r(1), 2) * 0.6;
    const out = 0.7 + Math.pow(r(2), 1.5) * 4;
    const x = bankEdge(-d) + out;
    const y = groundAt(x, -d) + size * 0.1;
    const turn = r(4) * 6.3;
    const start = position.length;
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k);
      // blocky, flat on top, eaten away below
      const b = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
      v.multiplyScalar(0.55 + 0.45 / b);
      v.multiplyScalar(0.6 + rough(v.x * 1.7 + i, v.z * 1.9 + v.y * 1.4) * 0.85);
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      position.push(x + (v.x * c + v.z * s) * size, y + (v.y * 0.72 + v.x * 0.16) * size, -d + (v.z * c - v.x * s) * size * 1.15);
      kind.push(0, 1, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position.slice(start), 3));
    g.computeVertexNormals();
    // round the shading off a little so that it does not look cut from paper
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let k = 0; k < n.count; k++) {
      v.set(position[start + k * 3] - x, position[start + k * 3 + 1] - y, position[start + k * 3 + 2] + d).normalize();
      v.multiplyScalar(0.8).add(new THREE.Vector3().fromBufferAttribute(n, k)).normalize();
      normal.push(v.x, v.y, v.z);
    }
    g.dispose();
  }
  lump.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 3));
  return g;
}
