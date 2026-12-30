import * as THREE from 'three';
import { COMMON, type Shared } from './glsl.ts';

export function createSky(shared: Shared) {
  const own = {
    uCover: { value: 0.6 },
    uGloom: { value: 0.4 },
    uScreen: { value: new THREE.Vector2(1, 1) },
    /** where the words stand, in parts of the screen: half width of the lowest lines, half width of all, lower edge, horizon (from below) */
    uWords: { value: new THREE.Vector4(0.2, 0.3, 0.6, 0.5) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...own },
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vRay;void main(){vRay=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}',
    fragmentShader:
      COMMON +
      /* glsl */ `
varying vec3 vRay;uniform float uCover,uGloom;uniform vec2 uScreen;uniform vec4 uWords;
// How thick the clouds are over a point of the flat cloud layer
float cloud(vec2 p,vec2 wind){
  vec4 a=texture2D(uNoise,p*.031+wind);
  vec4 b=texture2D(uNoise,p*.097+wind*2.3+a.rg*.05);
  vec4 c=texture2D(uNoise,p*.33+wind*4.);
  return a.r*.62+(b.b-.25)*.52+(b.g-.5)*.2+(c.b-.4)*.17+(c.a-.5)*.05;
}
void main(){
  vec3 r=normalize(vRay);
  float up=max(r.y,0.);
  vec3 air=airTowards(r);
  vec3 clear=mix(air,uZenith,1.-exp(-up*6.5));
  float toSun=max(dot(r,uSunDir),0.);
  clear+=uGlow*(pow(toSun,5.)*.16+pow(toSun,40.)*.1);
  vec3 col=clear;
  float heap=0.;
  if(up>.004){
    vec2 wind=vec2(uTime*.00042,uTime*.00016);
    vec2 p=r.xz/(up+.19)*4.6;
    float d=cloud(p,wind);
    heap=d-.5;
    float edge=mix(.78,.30,uCover);
    float body=smoothstep(edge,edge+.17,d);
    // light comes from ahead, above and to the left: compare with the cloud a step nearer to the sun
    float s=cloud(p+vec2(-.75,-1.5),wind);
    float light=clamp(.52+(d-s)*2.1-(d-edge)*1.05,0.,1.);
    vec3 dark=mix(uZenith*1.1+uHorizon*.12,uZenith*.55+uHorizon*.055,uGloom);
    vec3 bright=mix(uHorizon*.95+uGlow*.2,uHorizon*.5,uGloom*.75);
    vec3 cumulus=mix(dark,bright,light*light*(3.-2.*light));
    cumulus+=uGlow*pow(toSun,3.)*.22*(1.-smoothstep(edge,edge+.32,d));
    float seen=1.-exp(-up*13.);
    col=mix(clear,cumulus,body*seen*.94);
    // a thin veil higher up
    float veil=texture2D(uNoise,p*vec2(.02,.008)-wind).g;
    col=mix(col,uHorizon*.8,smoothstep(.45,.75,veil)*.16*seen*(1.-body));
    // rain falling from the far clouds
    float curtain=smoothstep(.42,.7,texture2D(uNoise,vec2(r.x*.55+uTime*.0009,.31+up*.1)).r)*smoothstep(.2,.02,up);
    col=mix(col,uZenith*1.6+uHorizon*.2,curtain*uRain*.55);
  }
  if(uFinal>.5){
    // the cloud deck hangs lower and darker where the words stand, so that they can always be read
    vec2 at=gl_FragCoord.xy/uScreen;
    float across=(at.x-.5)/(uWords.y*1.6);
    // beside the words it hangs higher and is torn more, so that its lower edge is no straight line
    float side=smoothstep(uWords.x,uWords.x+.32,abs(at.x-.5));
    float torn=(texture2D(uNoise,vec2(at.x*.30+uTime*.0006,at.y*.9)).r-.5)*mix(.05,.2,side)+(texture2D(uNoise,vec2(at.x*1.1,at.y*3.+uTime*.0004)).b-.4)*mix(.022,.09,side)+heap*side*.5;
    float deck=smoothstep(uWords.w-.012+side*.03,uWords.z-.002+side*.3,at.y+torn)*mix(.58,1.,exp(-across*across*across*across));
    float bright=dot(col,vec3(.3,.59,.11));
    // bright cloud is held back more than dark cloud, which keeps the shapes
    col*=mix(vec3(1.),vec3(.9,1.,1.09)*min(1.,.129/(bright+.08)),deck);
  }
  gl_FragColor=toScreen(col,1.);
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    set: (cover: number, gloom: number) => {
      own.uCover.value = cover;
      own.uGloom.value = gloom;
    },
    words: own.uWords.value,
    screen: own.uScreen.value,
    dispose: () => {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
