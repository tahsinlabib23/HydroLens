import * as THREE from 'three';
import { COMMON, type Shared } from './glsl.ts';
import { FAN } from './ground.ts';

/** `wakes`: for each boat its x and z, how far it is turned, and half its length. */
export function createWater(shared: Shared, depth: THREE.Texture, centreX: number, waves: THREE.Texture, wakes: THREE.Vector4[]) {
  const own = {
    uMirror: { value: null as THREE.Texture | null },
    uScreen: { value: new THREE.Vector2(1, 1) },
    uGround: { value: depth },
    uWaves: { value: waves },
    uCentreX: { value: centreX },
    uBoats: { value: wakes },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...own },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: 'uniform float uLevel;varying vec3 vW;void main(){vW=vec3(position.x,uLevel,position.z);gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}',
    fragmentShader:
      COMMON +
      /* glsl */ `
varying vec3 vW;
uniform sampler2D uMirror,uGround,uWaves;uniform vec2 uScreen;uniform float uCentreX;uniform vec4 uBoats[${wakes.length}];
float groundAt(vec2 p){
  float d=max(-p.y,${FAN.near.toFixed(1)});
  vec2 g=vec2((p.x-uCentreX)/(d*${FAN.spread}+${FAN.start.toFixed(1)})*.5+.5,log(d/${FAN.near.toFixed(1)})/${Math.log(FAN.far / FAN.near).toFixed(5)});
  vec2 n=vec2(${FAN.cols}.,${FAN.rows}.);
  return texture2D(uGround,(g*(n-1.)+.5)/n).r;
}
void main(){
  vec2 p=vW.xz;vec3 ray=uCam-vW;float dist=length(ray);vec3 view=ray/dist;
  // the river runs towards the viewer, faster in the middle of a channel, and never quite straight
  vec4 bend=texture2D(uNoise,p*.0045+vec2(0.,-uDrift*.0012));
  float depth=uLevel-groundAt(p);
  vec2 q=p+(bend.rg-.5)*vec2(16.,9.);
  float s=uDrift;
  float open=smoothstep(.1,2.,depth);
  vec4 w1=texture2D(uWaves,q*vec2(.052,.038)+vec2(.002,-.030)*s)*2.-1.;
  vec4 w2=texture2D(uWaves,q*vec2(.021,.013)+vec2(-.003,-.0115)*s+.37)*2.-1.;
  vec4 w3=texture2D(uWaves,q.yx*vec2(.17,.13)+vec2(-.074,.012)*s+vec2(0.,uTime*.03))*2.-1.;
  // smooth boils and slicks between rippled water: the mark of a big silty river
  vec4 patch1=texture2D(uNoise,q*vec2(.017,.008)+vec2(.0,-.0072)*s);
  vec4 patch2=texture2D(uNoise,q*vec2(.05,.021)+vec2(.0,-.0205)*s+.6);
  float ruffled=smoothstep(.34,.62,patch1.r*.6+patch2.g*.4);
  float nearby=smoothstep(170.,8.,dist);
  vec2 slope=w1.rg*mix(.05,.17,ruffled)+w2.rg*mix(.08,.14,ruffled)+(w1.ba*.10+w3.ba*.15+w3.gr*.08)*mix(.2,1.,ruffled)*nearby;
  slope*=mix(.35,1.,open)*(.62+.42*uFlow);
  slope+=(w3.ba+w1.ab)*uRain*.22*nearby;

  // boats push the water aside
  float foam=0.,still=0.;
  for(int i=0;i<${wakes.length};i++){
    vec2 to=p-uBoats[i].xy;float c=cos(uBoats[i].z),k=sin(uBoats[i].z),len=uBoats[i].w;
    vec2 b=vec2(to.x*c-to.y*k,to.x*k+to.y*c)/len;
    float behind=-b.y+.75;
    float arm=abs(abs(b.x)-.18-behind*.24);
    float wake=smoothstep(.16,.0,arm)*smoothstep(0.,.5,behind)*smoothstep(5.5,.8,behind);
    slope+=vec2(sign(b.x),.5)*wake*.16*sin(behind*20.-uTime*1.5);
    float hull=length(vec2(b.x*3.6,b.y));
    foam+=smoothstep(1.16,.98,hull)*.35+wake*.22;
    still+=smoothstep(1.5,.9,hull);
  }
  vec3 n=normalize(vec3(-slope.x,1.,-slope.y*1.15));
  float facing=max(dot(n,view),0.);
  float fresnel=.02+.98*pow(1.-facing,5.);
  // far away the eye sees mostly the sides of waves that lean towards it
  fresnel=min(fresnel,mix(.94,.62,smoothstep(40.,330.,dist)));

  vec2 uv=gl_FragCoord.xy/uScreen;
  float reach=mix(.06,.028,smoothstep(12.,140.,dist));
  uv+=vec2(slope.x*reach*.55,-abs(slope.y)*reach*1.6-slope.y*reach);
  vec3 seen=texture2D(uMirror,clamp(uv,vec2(.002),vec2(.998))).rgb;
  vec3 mirrored=seen*seen*2.;

  // silt: the water itself is brown and lets little light through
  float thick=smoothstep(0.,1.5,depth);
  vec3 bed=vec3(.27,.225,.155);
  vec3 body=mix(mix(bed,uSilt*1.45,.55),uSilt,thick);
  body*=.80+.42*(patch1.g*.55+patch2.r*.45);
  body=mix(body,uSilt*1.5,smoothstep(.55,.8,patch2.b*.6+patch1.b*.4)*.35);
  body*=skylight(.8)*.92+uGlow*uSunPower*.22;
  vec3 col=mix(body,mirrored,clamp(fresnel*1.02,0.,1.));

  // light behind the clouds, broken up on the waves
  vec3 h=normalize(view+uSunDir);
  col+=uGlow*uSunPower*(pow(max(dot(n,h),0.),90.)*.32+pow(max(dot(n,h),0.),600.)*.9*nearby);

  // foam where the water runs onto sand, and thin lines of it drifting along the seams of the current
  vec4 lace=texture2D(uNoise,q*vec2(.33,.27)+vec2(0.,-.13)*s);
  vec4 lace2=texture2D(uNoise,q*vec2(.9,.62)+vec2(.02,-.31)*s);
  float bubbles=smoothstep(.42,.75,lace.b*.55+lace2.b*.45);
  float lap=.10+.07*sin(uTime*.7+p.x*.35+bend.r*20.);
  foam+=smoothstep(lap+.16,.02,depth)*bubbles*.75;
  float seam=abs(texture2D(uNoise,q*vec2(.030,.0062)+vec2(0.,-.0052)*s).r-.5);
  foam+=smoothstep(.011,.0,seam)*bubbles*open*.5*smoothstep(150.,30.,dist)*(.35+.65*uFlow);
  col=mix(col,(skylight(1.)*.62+uGlow*.12)*vec3(.98,.96,.9),clamp(foam,0.,.72));

  float alpha=smoothstep(.0,.13,depth+.02);
  gl_FragColor=toScreen(throughAir(col,vW),max(alpha,step(330.,dist)));
}`,
  });
  // a fan of a few triangles is enough: every wave is made in the shader
  const geometry = new THREE.PlaneGeometry(2400, 900, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, -445);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return {
    mesh,
    own,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
