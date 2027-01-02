import * as THREE from 'three';

/** Values every part of the scene shares: one light, one air, one water level. */
export function createShared() {
  return {
    uTime: { value: 0 },
    uLevel: { value: 2 },
    /** 1 while the picture itself is drawn, 0 while its mirror image for the water is drawn */
    uFinal: { value: 1 },
    uHaze: { value: 0.003 },
    uRain: { value: 0 },
    uGreen: { value: 1 },
    uBloom: { value: 1 },
    uFlow: { value: 1 },
    /** metres the water has travelled so far; grows with the flow, so a new season never makes it jump */
    uDrift: { value: 0 },
    uSunPower: { value: 1 },
    uCam: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(-0.38, 0.42, -0.82).normalize() },
    uZenith: { value: new THREE.Vector3() },
    uHorizon: { value: new THREE.Vector3() },
    uGlow: { value: new THREE.Vector3() },
    uSilt: { value: new THREE.Vector3() },
    uNoise: { value: null as THREE.Texture | null },
  };
}
export type Shared = ReturnType<typeof createShared>;

/** Light, air and the last step to screen colours. Every fragment shader starts with this. */
export const COMMON = /* glsl */ `
precision highp float;
uniform float uTime,uLevel,uFinal,uHaze,uRain,uGreen,uBloom,uFlow,uDrift,uSunPower;
uniform vec3 uCam,uSunDir,uZenith,uHorizon,uGlow,uSilt;
uniform sampler2D uNoise;
vec3 fromSrgb(vec3 c){return pow(c,vec3(2.2));}
// Air low over the river: brighter towards the hidden sun
vec3 airTowards(vec3 ray){
  float s=max(dot(normalize(vec3(ray.x,0.,ray.z)),normalize(vec3(uSunDir.x,0.,uSunDir.z))),0.);
  return mix(uHorizon,uGlow,pow(s,7.)*.85);
}
vec3 throughAir(vec3 c,vec3 p){
  vec3 ray=p-uCam;float d=length(ray);
  return mix(c,airTowards(ray/d)*.86,1.-exp(-pow(d*uHaze,1.65)));
}
vec3 skylight(float up){return mix(uHorizon*.42+uSilt*.2,uZenith*1.5+uHorizon*.62,up*.5+.5);}
vec3 lit(vec3 colour,vec3 n){
  float sun=max(dot(n,uSunDir),0.);
  return colour*(skylight(n.y)+uGlow*uSunPower*sun*1.05);
}
vec4 toScreen(vec3 c,float a){
  if(uFinal<.5)return vec4(sqrt(clamp(c*.5,0.,1.)),a);
  c*=.9;
  c=c*(2.35*c+.07)/(c*(2.1*c+.70)+.15);
  float grey=dot(c,vec3(.3,.59,.11));
  c=mix(vec3(grey),c,1.14);
  c=mix(c*vec3(.90,1.,1.07),c*vec3(1.01,1.,.985),smoothstep(.05,.65,grey));
  return vec4(pow(max(c,0.),vec3(.4545)),a);
}
void hideUnderWater(float y){if(uFinal<.5&&y<uLevel-.03)discard;}
`;

/**
 * A repeating picture of four kinds of noise, drawn once by the graphics card. Clouds, sand, mud and water all read it,
 * which is far cheaper than working noise out again for every dot of every frame.
 * r: soft hills, g: another set, b: billows, a: fine grain
 */
const NOISE_SHADER = /* glsl */ `
precision highp float;varying vec2 vUv;
vec2 h2(vec2 p,float n){p=mod(p,n);p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}
float grad(vec2 p,float n,float set){
  p*=n;vec2 i=floor(p),f=fract(p);vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  #define G(o) dot(fract(h2(i+o,n)*(1.+set))*2.-1.,f-o)
  return mix(mix(G(vec2(0,0)),G(vec2(1,0)),u.x),mix(G(vec2(0,1)),G(vec2(1,1)),u.x),u.y);
}
float cells(vec2 p,float n){
  p*=n;vec2 i=floor(p),f=fract(p);float d=1.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(x,y);vec2 q=o+h2(i+o,n)-f;d=min(d,dot(q,q));}
  return 1.-sqrt(d);
}
void main(){
  float a=0.,b=0.,w=.5,n=5.;
  for(int i=0;i<6;i++){a+=w*grad(vUv,n,1.);b+=w*grad(vUv,n+1.,2.);w*=.52;n*=2.;}
  float c=cells(vUv,6.)*.55+cells(vUv,13.)*.28+cells(vUv,27.)*.17;
  float g=grad(vUv,64.,3.)*.6+grad(vUv,128.,4.)*.4;
  gl_FragColor=vec4(a*.9+.5,b*.9+.5,c,g*.9+.5);
}`;

/** Slopes of small river waves, as a repeating picture: rg large chop, ba fine ripples. */
const WAVES_SHADER = /* glsl */ `
precision highp float;varying vec2 vUv;
vec2 h2(vec2 p,float n){p=mod(p,n);p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453)*2.-1.;}
float grad(vec2 p,vec2 n){
  p*=n;vec2 i=floor(p),f=fract(p);vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  #define W(o) dot(h2(mod(i+o,n),977.),f-o)
  return mix(mix(W(vec2(0,0)),W(vec2(1,0)),u.x),mix(W(vec2(0,1)),W(vec2(1,1)),u.x),u.y);
}
// Crests are sharper than troughs, and wider across the wind than along it
float chop(vec2 p){float s=0.,w=.5;vec2 n=vec2(7.,11.);
  for(int i=0;i<4;i++){float g=grad(p+float(i)*.13,n);s+=w*(1.-abs(g)*2.1);w*=.5;n*=2.;}return s;}
float ripple(vec2 p){float s=0.,w=.5;vec2 n=vec2(17.,23.);
  for(int i=0;i<3;i++){s+=w*grad(p+float(i)*.31,n);w*=.55;n*=2.;}return s;}
void main(){
  float e=1./512.;vec2 x=vec2(e,0.),y=vec2(0.,e);
  vec2 a=vec2(chop(vUv+x)-chop(vUv-x),chop(vUv+y)-chop(vUv-y))*9.;
  vec2 b=vec2(ripple(vUv+x)-ripple(vUv-x),ripple(vUv+y)-ripple(vUv-y))*7.;
  gl_FragColor=vec4(a,b)*.5+.5;
}`;

/**
 * Waits until the card has translated every shader handed to it. three's own compileAsync() goes on asking after the
 * renderer is gone, and then throws where nobody can catch it; this stops when `left` says so or the context is lost.
 */
export async function shadersReady(renderer: THREE.WebGLRenderer, left: () => boolean = () => false): Promise<void> {
  const waiting = () => (renderer.info.programs ?? []).some((p) => !(p as unknown as { isReady(): boolean }).isReady());
  while (!left() && !renderer.getContext().isContextLost() && waiting()) await new Promise((next) => setTimeout(next, 10));
}

async function drawOnce(renderer: THREE.WebGLRenderer, fragmentShader: string): Promise<THREE.WebGLRenderTarget> {
  const target = new THREE.WebGLRenderTarget(512, 512, {
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
    depthBuffer: false,
    anisotropy: 4,
  });
  const material = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader, depthTest: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const camera = new THREE.Camera();
  renderer.compile(scene, camera);
  await shadersReady(renderer);
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  quad.geometry.dispose();
  material.dispose();
  return target;
}
export const drawNoise = (renderer: THREE.WebGLRenderer) => drawOnce(renderer, NOISE_SHADER);
export const drawWaves = (renderer: THREE.WebGLRenderer) => drawOnce(renderer, WAVES_SHADER);
