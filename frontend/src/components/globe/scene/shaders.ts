/**
 * The pictures are drawn by the graphics card from the view directly: the globe pixel by pixel (so its edge is round
 * and its dots are sharp at every distance), the rivers and the lights of the places as thin strips above it.
 */

/** The camera, shared by all four programs. */
const EYE = `#version 300 es
precision highp float;
uniform vec2 uSize;    // pixels
uniform vec2 uAxis;    // the pixel straight ahead, counted from the lower left
uniform float uFocal;  // pixels
uniform vec3 uEye;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uAhead;
`;

const PROJECT = `
vec2 toPixels(vec3 p) {
  vec3 v = p - uEye;
  return uAxis + vec2(dot(v, uRight), dot(v, uUp)) * uFocal / max(dot(v, uAhead), 1e-5);
}
vec4 clip(vec2 px) { return vec4(px / uSize * 2.0 - 1.0, 0.0, 1.0); }
/* 1 on our side of the globe, 0 behind the horizon */
float facing(vec3 spot) { return smoothstep(0.0, 0.035, dot(spot, uEye) - 1.0); }
`;

export const GLOBE_VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

export const GLOBE_PIXEL = `${EYE}
uniform float uEyeGap;
uniform float uDotStep;     // degrees between dots
uniform float uShow;        // 0 to 1 while the scene appears
uniform float uLift;        // 1: the country is a little brighter, to stand out from far away; 0: as on the map
uniform sampler2D uEarth;
uniform sampler2D uCountry;
uniform sampler2D uNear[2];
uniform vec4 uNearAt[2];    // sin and cos of latitude, longitude (radians), half the width (radians of longitude)
uniform float uNearShow[2];
uniform vec3 uMidUp;        // the axes of the earth picture
uniform vec3 uMidEast;
uniform vec3 uMidNorth;
uniform vec3 uEarthMap;     // reach (radians), power, longitude of the middle (radians)
uniform vec4 uCountryBox;   // west, east (radians), south, north (Mercator)
out vec4 outColour;

const float PI = 3.14159265359;

float mercator(float sinLat) { return 0.5 * log((1.0 + sinLat) / (1.0 - sinLat)); }

/* longitude measured from a middle that is close by; exact enough for a few metres */
float lonFrom(vec3 p, float lon0) {
  float s = sin(lon0), c = cos(lon0);
  return atan(p.x * c - p.z * s, p.x * s + p.z * c);
}

vec2 earthUv(vec3 p) {
  float away = acos(clamp(dot(p, uMidUp), -1.0, 1.0));
  vec2 side = vec2(dot(p, uMidEast), dot(p, uMidNorth));
  float r = pow(min(away / uEarthMap.x, 1.0), uEarthMap.y);
  side *= r / max(length(side), 1e-6);
  return vec2(side.x, -side.y) * 0.5 + 0.5;
}

/* what a dot of this level looks like: sea floor, shelf, plain, mountain, ice */
vec4 dotLook(float level, float nearness) {
  vec3 sea = mix(vec3(0.040, 0.150, 0.190), vec3(0.090, 0.310, 0.360), smoothstep(0.0, 0.42, level));
  vec3 plain = mix(vec3(0.215, 0.400, 0.420), vec3(0.560, 0.800, 0.755), nearness * nearness);
  vec3 rock = mix(vec3(0.270, 0.440, 0.450), vec3(0.870, 0.840, 0.740), nearness * nearness);
  vec3 ice = vec3(0.960, 0.990, 1.0);
  float land = step(0.5, level);
  vec3 colour = mix(sea, mix(plain, mix(rock, ice, smoothstep(0.84, 0.97, level)), smoothstep(0.64, 0.78, level)), land);
  float radius = mix(mix(0.11, 0.16, level * 2.4), mix(0.20, 0.27, smoothstep(0.62, 0.95, level)), land);
  return vec4(colour, radius);
}

/* one sheet of dots: rows of equal latitude, every second row moved by half a step */
vec3 dots(vec3 p, float stepDeg, float footprint, float nearness) {
  float s = radians(stepDeg);
  float lat = asin(clamp(p.y, -1.0, 1.0));
  float line = floor(lat / s);
  float latC = (line + 0.5) * s;
  float count = max(6.0, floor(2.0 * PI * cos(latC) / s));
  float turn = atan(p.x, p.z) / (2.0 * PI) * count + mod(line, 2.0) * 0.5;
  float lonC = (floor(turn) + 0.5 - mod(line, 2.0) * 0.5) / count * 2.0 * PI;
  vec3 c = vec3(cos(latC) * sin(lonC), sin(latC), cos(latC) * cos(lonC));
  vec4 look = dotLook(textureLod(uEarth, earthUv(c), 0.0).r, nearness);
  float away = length(p - c) / s;
  float soft = clamp(footprint / s, 0.02, 0.5);
  float ink = 1.0 - smoothstep(look.a - soft * 0.7, look.a + soft * 0.7, away);
  /* far away, where dots are smaller than pixels: their average, of the ground right here */
  float far = smoothstep(0.20, 0.55, soft);
  if (far <= 0.0) return look.rgb * ink;
  vec4 here = dotLook(textureLod(uEarth, earthUv(p), 0.0).r, nearness);
  return mix(look.rgb * ink, here.rgb * PI * here.a * here.a * 1.25, far);
}

vec3 surface(vec3 p, float t, float inward) {
  float footprint = t / uFocal / max(inward, 0.12);
  float nearness = clamp(1.0 - acos(clamp(dot(p, uMidUp), -1.0, 1.0)) / 0.50, 0.0, 1.0);

  /* ground under the dots: just enough to tell land from sea */
  float level = textureLod(uEarth, earthUv(p), 0.0).r;
  float land = smoothstep(0.44, 0.56, level);
  vec3 colour = mix(vec3(0.004, 0.018, 0.024) + vec3(0.004, 0.030, 0.036) * level * 2.0, vec3(0.020, 0.050, 0.052), land);
  colour *= 0.55 + 0.75 * nearness;

  float fine = clamp(-log2(uDotStep / 0.22), 0.0, 6.0);
  float whole = floor(fine);
  float part = smoothstep(0.35, 0.65, fine - whole);
  float stepA = 0.22 / exp2(whole);
  vec3 ink = vec3(0.0);
  if (part < 1.0) ink += dots(p, stepA, footprint, nearness) * (1.0 - part);
  if (part > 0.0) ink += dots(p, stepA * 0.5, footprint, nearness) * part;
  colour += ink * (0.40 + 0.62 * nearness);

  /* the country as the satellite sees it */
  vec2 at = vec2(lonFrom(p, uEarthMap.z) + uEarthMap.z, mercator(p.y));
  vec2 uv = vec2((at.x - uCountryBox.x) / (uCountryBox.y - uCountryBox.x), (uCountryBox.w - at.y) / (uCountryBox.w - uCountryBox.z));
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    vec4 seen = textureGrad(uCountry, uv, dx, dy);
    vec3 lit = pow(seen.rgb, vec3(1.0 - 0.14 * uLift)) * (1.0 + 0.24 * uLift);
    colour = mix(colour, lit, seen.a);
  }
  for (int i = 0; i < 2; i++) {
    if (uNearShow[i] <= 0.0) continue;
    vec4 m = uNearAt[i];
    float north = atanh(clamp((p.y - m.x) / (1.0 - p.y * m.x), -0.99, 0.99));
    vec2 q = vec2(lonFrom(p, m.z), -north) / m.w;
    vec2 qx = dFdx(q) * 0.5, qy = dFdy(q) * 0.5;
    float edge = max(abs(q.x), abs(q.y));
    if (edge < 1.0) {
      vec2 at2 = q * 0.5 + 0.5;
      vec4 seen = i == 0 ? textureGrad(uNear[0], at2, qx, qy) : textureGrad(uNear[1], at2, qx, qy);
      colour = mix(colour, seen.rgb, seen.a * uNearShow[i] * (1.0 - smoothstep(0.72, 0.98, edge)));
    }
  }
  return colour;
}

void main() {
  vec3 ray = normalize(uAhead * uFocal + uRight * (gl_FragCoord.x - uAxis.x) + uUp * (gl_FragCoord.y - uAxis.y));
  float b = -dot(ray, uEye);
  float miss = b * b - uEyeGap;                 // below 0: the ray passes the globe
  float t = uEyeGap / (b + sqrt(max(miss, 0.0)));
  vec3 p = normalize(uEye + ray * t);
  float inward = sqrt(max(miss, 0.0));          // cosine between the ray and the ground's upright

  /* the texture steps need every pixel to be worked out, also those beside the globe */
  vec3 ground = surface(p, t, inward);
  float haze = pow(1.0 - inward, 6.0);
  ground = ground * (1.0 - 0.72 * haze) + vec3(0.024, 0.200, 0.192) * haze;

  float height = max(sqrt(max(1.0 - miss, 0.0)) - 1.0, 0.0); // how high above the ground the ray passes
  vec3 q = uEye + ray * b;                                   // where it is lowest
  float upper = smoothstep(-0.35, 0.75, dot(normalize(q), uUp));
  vec3 air = vec3(0.075, 0.560, 0.530) * exp(-height / 0.0085) * 0.60 + vec3(0.016, 0.200, 0.185) * exp(-height / 0.036) * 0.55;
  air *= mix(0.28, 1.0, upper) * step(0.0, b);

  float pixel = b / uFocal;
  float cover = b > 0.0 ? smoothstep(-pixel, pixel, 1.0 - sqrt(max(1.0 - miss, 0.0))) : 0.0;
  if (miss > pixel * 4.0) cover = 1.0;
  vec3 colour = mix(air, ground, cover) * uShow;
  /* a grain below one step of the screen, against bands in the dark */
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  outColour = vec4(colour + grain / 255.0, 1.0);
}`;

export const RIVER_VERTEX = `${EYE}
layout(location = 0) in vec3 aSpot;
layout(location = 1) in vec3 aBefore;
layout(location = 2) in vec3 aAfter;
layout(location = 3) in vec4 aData;  // side, km to the sea, km from the source, rank
uniform float uPixel;                // screen pixels per CSS pixel
out float vSide;
out float vHalf;
out float vToSea;
out float vStrength;
out float vRank;
${PROJECT}
void main() {
  vec2 a = toPixels(aBefore), b = toPixels(aAfter);
  vec2 along = normalize(b - a + vec2(1e-4, 0.0));
  float grown = smoothstep(0.0, 1500.0, aData.z);
  float width = aData.w < 1.5 ? mix(1.1, 2.9, grown) : aData.w < 2.5 ? mix(0.8, 1.4, grown * 1.6) : 0.8;
  vHalf = width * uPixel * 0.5;
  float reach = vHalf + 1.0 + (aData.w < 1.5 ? 2.0 * uPixel : 0.0);
  vSide = aData.x * reach;
  vToSea = aData.y;
  vRank = aData.w;
  /* thin at the source, lost in the sea at the end */
  vStrength = facing(aSpot) * smoothstep(0.0, 120.0, aData.z) * smoothstep(0.0, 130.0, aData.y);
  gl_Position = clip(toPixels(aSpot) + vec2(-along.y, along.x) * vSide);
}`;

export const RIVER_PIXEL = `${EYE}
in float vSide;
in float vHalf;
in float vToSea;
in float vStrength;
in float vRank;
uniform float uTime;    // seconds; stands still when motion is not wanted
uniform float uShow;
out vec4 outColour;
const float APART = 760.0;  // km between two pulses of light
const float SPEED = 105.0;  // km a second
void main() {
  float line = 1.0 - smoothstep(vHalf - 0.6, vHalf + 0.6, abs(vSide));
  /* a sharp front towards the sea and a long tail behind it */
  float phase = fract((vToSea + uTime * SPEED) / APART);
  float pulse = exp(-phase * 6.5) * smoothstep(0.0, 0.012, phase) + 0.9 * smoothstep(0.985, 1.0, phase);
  float main = step(vRank, 1.5);
  pulse *= vRank < 1.5 ? 1.0 : vRank < 2.5 ? 0.45 : 0.0;
  /* in the delta the satellite picture shows the rivers themselves; the line steps back there */
  float inland = smoothstep(180.0, 620.0, vToSea);
  float rest = mix(0.30, 0.62, main) * mix(0.42, 1.0, inland);
  vec3 colour = mix(vec3(0.115, 0.560, 0.600), vec3(0.800, 1.0, 0.975), pulse);
  float glow = main * exp(-abs(vSide) / max(vHalf * 1.1, 0.8)) * 0.20;
  float ink = (line * (rest + pulse * mix(0.45, 0.75, main)) + glow * pulse) * vStrength * uShow;
  outColour = vec4(colour * ink, ink * 0.85);
}`;

/** One light: a thin upright line above the place. */
export const STEM_VERTEX = `${EYE}
layout(location = 0) in vec3 aSpot;
layout(location = 1) in vec3 aLook;  // height, brightness 0 to 1, how much it is picked out 0 to 1
uniform float uPixel;
out float vUp;
out float vSide;
out float vHalf;
out vec2 vLook;
${PROJECT}
void main() {
  vUp = float(gl_VertexID >> 1);
  float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  vec2 a = toPixels(aSpot), b = toPixels(aSpot * (1.0 + aLook.x));
  vec2 along = normalize(b - a + vec2(0.0, 1e-3));
  vHalf = mix(0.8, 1.35, aLook.z) * uPixel;
  vSide = side * (vHalf + 1.0);
  vLook = aLook.yz * facing(aSpot);
  gl_Position = clip(mix(a, b, vUp) + vec2(-along.y, along.x) * vSide);
}`;
export const STEM_PIXEL = `${EYE}
in float vUp;
in float vSide;
in float vHalf;
in vec2 vLook;
uniform float uShow;
out vec4 outColour;
void main() {
  float line = 1.0 - smoothstep(vHalf - 0.6, vHalf + 0.6, abs(vSide));
  vec3 colour = mix(vec3(0.960, 0.650, 0.137), vec3(1.0, 0.880, 0.660), max(vLook.y, vUp * 0.35));
  float ink = line * mix(0.30, 1.0, vUp) * mix(0.50, 1.0, vLook.x) * uShow;
  outColour = vec4(colour * ink, ink);
}`;

/** The head of a light, and the ring where it stands. */
export const HEAD_VERTEX = `${EYE}
layout(location = 0) in vec3 aSpot;
layout(location = 1) in vec3 aLook;
uniform float uPixel;
uniform float uTop;   // 1: the head; 0: the foot
out vec2 vAt;
out vec2 vLook;
out float vRadius;
${PROJECT}
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vRadius = uTop > 0.5 ? mix(2.4, 4.2, aLook.y * 0.35 + aLook.z * 0.65) * uPixel : mix(3.0, 7.5, aLook.z) * uPixel;
  float reach = uTop > 0.5 ? vRadius * 4.5 : vRadius + 2.0;
  vAt = corner * reach;
  vLook = aLook.yz * facing(aSpot);
  /* the ring lies on the ground, so it is seen from the side */
  vec2 lie = uTop > 0.5 ? vec2(1.0) : vec2(1.0, clamp(-dot(uAhead, aSpot), 0.25, 1.0));
  gl_Position = clip(toPixels(aSpot * (1.0 + aLook.x * uTop)) + vAt * lie);
}`;
export const HEAD_PIXEL = `${EYE}
in vec2 vAt;
in vec2 vLook;
in float vRadius;
uniform float uTop;
uniform float uShow;
out vec4 outColour;
void main() {
  float away = length(vAt);
  vec3 amber = vec3(0.960, 0.650, 0.137);
  if (uTop > 0.5) {
    float core = 1.0 - smoothstep(vRadius - 0.8, vRadius + 0.8, away);
    float halo = exp(-away / vRadius * 1.15) * smoothstep(vRadius * 4.4, vRadius * 1.5, away) * mix(0.10, 0.55, vLook.x);
    float ink = max(core * mix(0.60, 1.0, vLook.x), halo) * uShow;
    outColour = vec4(mix(amber, vec3(1.0, 0.94, 0.82), core * (0.25 + 0.6 * vLook.y)) * ink, core * ink);
  } else {
    float ring = 1.0 - smoothstep(0.55, 1.5, abs(away - vRadius));
    float ink = ring * mix(0.25, 0.9, max(vLook.x * 0.6, vLook.y)) * uShow;
    outColour = vec4(amber * ink, ink);
  }
}`;
