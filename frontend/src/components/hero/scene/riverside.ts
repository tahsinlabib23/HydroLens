import * as THREE from 'three';
import { Carpenter } from './boats.ts';
import { COMMON, type Shared } from './glsl.ts';

type Rgb = [number, number, number];
const OLD_BAMBOO: Rgb = [0.21, 0.165, 0.095];

/**
 * A bheshal: the big lift net of the Bengal rivers. Two long bamboos spread a net over the water; the fisherman walks up
 * the frame to tip it. Origin: the foot of the frame at the bank, the net reaching out to the right.
 */
export function buildLiftNet(): { frame: THREE.BufferGeometry; net: THREE.BufferGeometry } {
  const c = new Carpenter();
  const tipA = [8.6, 4.5, -2.9];
  const tipB = [8.2, 4.2, 3.3];
  const heel = [-2.7, 1.9, 0];
  const pivot = [0, 2.3, 0];
  for (const [t, bend] of [[tipA, -0.25], [tipB, 0.25]] as Array<[number[], number]>)
    c.pole([heel, [pivot[0], pivot[1], bend], [t[0] * 0.55, 3.25, t[2] * 0.55], t], 0.075, OLD_BAMBOO, 0.45, 6);
  c.pole([[tipA[0] * 0.62, 3.42, tipA[2] * 0.62], [tipB[0] * 0.62, 3.3, tipB[2] * 0.62]], 0.045, OLD_BAMBOO, 1, 5);
  // the stand in the water with a small platform
  const post: Rgb = [0.13, 0.105, 0.07];
  for (const [x, z] of [[-0.9, -0.8], [-0.9, 0.8], [0.8, -0.8], [0.8, 0.8]]) c.pole([[x * 1.25, -4, z * 1.25], [x, 2.35, z]], 0.06, post, 0.85, 6);
  for (const z of [-0.8, 0.8]) c.pole([[-1.2, 1.55, z], [1.1, 1.55, z]], 0.045, post, 1, 5);
  for (let i = 0; i < 9; i++) c.pole([[-1 + i * 0.24, 1.62, -0.95], [-1 + i * 0.24, 1.62, 0.95]], 0.045, OLD_BAMBOO, 1, 5);
  c.pole([[0.8, 2.3, -1.1], [0.8, 2.3, 1.1]], 0.05, post, 1, 5).pole([[-3.3, 1.6, 0], [-0.9, 1.58, 0]], 0.07, OLD_BAMBOO, 1, 5);
  // tall pole and stays that carry the frame
  c.pole([[0, 1.6, 0], [-0.25, 7.2, 0]], 0.065, OLD_BAMBOO, 0.6, 6);
  const rope: Rgb = [0.09, 0.075, 0.05];
  for (const to of [tipA, tipB, heel]) c.pole([[-0.24, 7.05, 0], to], 0.015, rope, 1, 3);

  // the net hangs between the two bamboos and sags towards the water
  const steps = 14;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++)
    for (let j = 0; j <= steps; j++) {
      const u = i / steps;
      const v = (j / steps) * 2 - 1;
      const along = 0.6 + u * 8;
      const half = 0.25 + u * 2.95;
      const top = 2.35 + u * 2.05;
      const sag = Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.04)) * (1 - v * v) * 2.9 + (1 - v * v) * u * 0.7;
      position.push(along - (1 - v * v) * u * 0.35, top - sag, v * half);
      uv.push(u * 8.5, v * half);
      if (i < steps && j < steps) {
        const a = i * (steps + 1) + j;
        index.push(a, a + 1, a + steps + 1, a + 1, a + steps + 2, a + steps + 1);
      }
    }
  const net = new THREE.BufferGeometry();
  net.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  net.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  net.setIndex(index);
  net.computeVertexNormals();
  return { frame: c.build(), net };
}
/** Threads are far thinner than a dot of the screen, so the net is drawn as a fine veil, denser where it is seen edge on. */
export function netMaterial(shared: Shared) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vW;varying vec3 vN;varying vec2 vUv;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=mat3(modelMatrix)*normal;vUv=uv;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader:
      COMMON +
      /* glsl */ `
varying vec3 vW;varying vec3 vN;varying vec2 vUv;
void main(){
  if(vW.y<uLevel)discard;
  vec3 view=normalize(uCam-vW);
  float edge=1.-abs(dot(normalize(vN),view));
  vec2 g=abs(fract(vUv*2.2)-.5)*2.;
  float a=.13+.34*edge*edge+.16*smoothstep(.8,1.,max(g.x,g.y))+.05*texture2D(uNoise,vUv*.1).r;
  gl_FragColor=toScreen(throughAir(vec3(.12,.15,.14)*(uHorizon+uZenith),vW),a);
}`,
  });
}

/** Bamboo poles that fishermen leave standing in the shallows. */
export function buildPoles(spots: Array<[number, number, number, number]>): THREE.BufferGeometry {
  const c = new Carpenter();
  for (const [x, z, top, lean] of spots) c.pole([[x, -3.5, z], [x + lean * 0.5, (top - 3.5) / 2, z], [x + lean, top, z + lean * 0.4]], 0.05, [0.12, 0.095, 0.06], 0.7, 5);
  return c.build();
}

/** Egrets crossing the sky in a loose line; they flap in the shader. */
export function createBirds(shared: Shared, count: number) {
  const g = new THREE.InstancedBufferGeometry();
  // half a body and one wing of two parts, mirrored: x across, z back
  const wing = [0.05, 0, -0.16, 0.42, 0, -0.2, 0.05, 0, 0.13, 0.42, 0, -0.2, 0.42, 0, 0.12, 0.05, 0, 0.13, 0.42, 0, -0.2, 1, 0, 0.1, 0.42, 0, 0.12];
  const body = [0, 0, -0.55, 0.06, 0, -0.1, 0, 0, 0.62, 0, 0.05, -0.55, 0, -0.06, -0.05, 0, 0.02, 0.62];
  const all = [...wing, ...wing.map((v, i) => (i % 3 === 0 ? -v : v)), ...body, ...body.map((v, i) => (i % 3 === 0 ? -v : v))];
  g.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
  const seat = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const row = Math.ceil(i / 2);
    seat.set([row * 1.9 + ((i * 37) % 7) * 0.16, side * row * 1.25 + ((i * 13) % 5) * 0.14, i * 1.3, 0.92 + ((i * 7) % 4) * 0.05], i * 4);
  }
  g.setAttribute('seat', new THREE.InstancedBufferAttribute(seat, 4));
  g.instanceCount = count;
  const own = { uLead: { value: new THREE.Vector3() }, uWay: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...own },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec4 seat;uniform float uTime,uWay;uniform vec3 uLead;varying vec3 vW;varying float vUp;
void main(){
  vec3 p=position*seat.w;float span=abs(position.x);
  float beat=uTime*7.5+seat.z;
  float glide=smoothstep(-.35,.15,sin(uTime*.45+seat.z*.4));
  float lift=sin(beat)*glide+.18;
  p.y+=span*lift*.62+max(span-.42,0.)*(sin(beat-.9)*glide*.75);
  p.y+=-.06*sin(beat)*glide;
  p+=vec3(seat.y,sin(uTime*.6+seat.z)*.14,seat.x);
  float c=cos(uWay),s=sin(uWay);
  vec3 w=uLead+vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c);
  vW=w;vUp=lift;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`,
    fragmentShader: COMMON + 'varying vec3 vW;varying float vUp;void main(){vec3 c=vec3(.78,.79,.76)*(uZenith*1.1+uHorizon*.75+uGlow*.25);gl_FragColor=toScreen(throughAir(c,vW),1.);}',
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    fly: (t: number) => {
      // from the right edge away over the far river, never across the words; then a quiet minute without birds
      const s = ((t + 9) % 110) / 50;
      own.uLead.value.set(122 - 26 * s, 21 + 7 * s + Math.sin(t * 0.21) * 1.2, -140 - 300 * s);
      own.uWay.value = Math.PI + 0.087;
    },
    dispose: () => {
      g.dispose();
      material.dispose();
    },
  };
}

/** Light monsoon rain close to the viewer. */
export function createRain(shared: Shared) {
  const drops = 900;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  const seat = new Float32Array(drops * 3);
  for (let i = 0; i < drops; i++) seat.set([((i * 0.754877) % 1) * 2 - 1, (i * 0.569840) % 1, Math.pow((i * 0.31767) % 1, 0.7)], i * 3);
  g.setAttribute('seat', new THREE.InstancedBufferAttribute(seat, 3));
  g.instanceCount = drops;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 seat;uniform float uTime;uniform vec3 uCam;varying float vA;
void main(){
  float d=5.+seat.z*34.;
  float y=mod(seat.y*22.-uTime*(9.5+seat.z*2.),22.)-8.;
  vec3 w=vec3(uCam.x+seat.x*d*.95,uCam.y+y,uCam.z-d);
  float len=.55;
  w+=vec3(position.x*(.006+d*.0009)-position.y*len*.10,position.y*len,0.);
  vA=(1.-abs(position.y-.5)*1.6)*smoothstep(5.,9.,d);
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`,
    fragmentShader: COMMON + 'varying float vA;void main(){gl_FragColor=toScreen(uHorizon*1.15,vA*uRain*.17);}',
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return {
    mesh,
    dispose: () => {
      g.dispose();
      material.dispose();
    },
  };
}
