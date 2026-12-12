import * as THREE from 'three';
import { NOISE_GLSL } from './glsl/noise.js';

export const VIEW_MODES = {
  'Final fire': 0,
  'UV (raw)': 1,
  'UV after transforms (checker)': 2,
  'Noise only': 3,
  'Shape mask': 4,
  'Intensity field': 5,
  'Attribute: aRandom': 6,
  'Attribute: aSheet': 7,
  'Normals': 8,
  'Vertex displacement': 9,
};

export function createFireUniforms() {
  return {
    uTime: { value: 0 },

    // vertex
    uBillboard: { value: false },
    uTaper: { value: 0.35 },
    uSway: { value: 0.12 },
    uSwaySpeed: { value: 2.0 },
    uDisplace: { value: 0.08 },
    uDispFreq: { value: 2.5 },
    uJitter: { value: 0.0 },
    uPointSize: { value: 4.0 },

    // uv
    uUvMode: { value: 0 },
    uUvScale: { value: new THREE.Vector2(3, 2) },
    uUvOffset: { value: new THREE.Vector2(0, 0) },
    uScrollSpeed: { value: 1.2 },
    uTwist: { value: 0.0 },
    uRippleAmp: { value: 0.03 },
    uRippleFreq: { value: 10.0 },
    uRippleSpeed: { value: 6.0 },
    uNoiseSpace: { value: 0 },

    // noise
    uBaseNoise: { value: 2 },
    uFractal: { value: 1 },
    uOctaves: { value: 4 },
    uLacunarity: { value: 2.0 },
    uGain: { value: 0.5 },
    uEvolve: { value: 0.4 },
    uWarp: { value: 0.35 },
    uInvert: { value: false },

    // shape + colour
    uUseShape: { value: true },
    uBaseWidth: { value: 0.42 },
    uShapePower: { value: 0.8 },
    uShapeNoise: { value: 0.35 },
    uFalloff: { value: 1.1 },
    uNoiseAmount: { value: 0.85 },
    uIntensity: { value: 1.1 },
    uThreshold: { value: 0.12 },
    uSoftness: { value: 0.35 },
    uColor0: { value: new THREE.Color('#3a0500') },
    uColor1: { value: new THREE.Color('#d42a00') },
    uColor2: { value: new THREE.Color('#ff9a1f') },
    uColor3: { value: new THREE.Color('#fff4c2') },
    uBrightness: { value: 1.0 },

    // debug
    uView: { value: 0 },
    uHelperColor: { value: new THREE.Color('#5ad1ff') },
  };
}

// ------------------------------------------------------------------ vertex
const vertexShader = /* glsl */ `
${NOISE_GLSL}

uniform float uTime;
uniform bool  uBillboard;
uniform float uTaper;
uniform float uSway;
uniform float uSwaySpeed;
uniform float uDisplace;
uniform float uDispFreq;
uniform float uJitter;
uniform float uScrollSpeed;
uniform float uPointSize;

attribute float aRandom;   // custom: random per vertex
attribute float aSheet;    // custom: sheet index

varying vec2  vUv;
varying float vRandom;
varying float vSheet;
varying vec3  vNormal;
varying vec3  vObjPos;
varying float vDisp;

void main() {
  vUv = uv;
  vRandom = aRandom;
  vSheet = aSheet;
  vNormal = normal;
  vObjPos = position;

  float h = uv.y;                // 0 at the base, 1 at the tip
  vec3 pos = position;

  // 1. Taper: pull vertices toward the Y axis as they go up.
  pos.xz *= 1.0 - uTaper * h;

  // 2. Sway: the tip moves more than the base (h*h).
  pos.x += sin(uTime * uSwaySpeed + h * 3.0 + aSheet * 1.7) * uSway * h * h;
  pos.z += cos(uTime * uSwaySpeed * 0.8 + h * 2.0 + aSheet) * uSway * 0.5 * h * h;

  // 3. Noise displacement along the normal, scrolling upward like the flame.
  float d = simplex3(position * uDispFreq - vec3(0.0, uTime * uScrollSpeed, 0.0) + aSheet * 3.1);
  vDisp = d;
  pos += normal * (d * uDisplace * h + (aRandom - 0.5) * uJitter);

  vec4 mv;
  if (uBillboard) {
    // Keep the object's origin, but lay the sheet flat in view space,
    // so it always faces the camera.
    mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xyz += pos;
  } else {
    mv = modelViewMatrix * vec4(pos, 1.0);
  }
  gl_Position = projectionMatrix * mv;

  #ifdef POINTS
  gl_PointSize = uPointSize;
  #endif
}
`;

// ---------------------------------------------------------------- fragment
const fragmentShader = /* glsl */ `
${NOISE_GLSL}

uniform float uTime;
uniform int   uUvMode;
uniform vec2  uUvScale;
uniform vec2  uUvOffset;
uniform float uScrollSpeed;
uniform float uTwist;
uniform float uRippleAmp;
uniform float uRippleFreq;
uniform float uRippleSpeed;
uniform int   uNoiseSpace;

uniform int   uBaseNoise;
uniform int   uFractal;
uniform int   uOctaves;
uniform float uLacunarity;
uniform float uGain;
uniform float uEvolve;
uniform float uWarp;
uniform bool  uInvert;

uniform bool  uUseShape;
uniform float uBaseWidth;
uniform float uShapePower;
uniform float uShapeNoise;
uniform float uFalloff;
uniform float uNoiseAmount;
uniform float uIntensity;
uniform float uThreshold;
uniform float uSoftness;
uniform vec3  uColor0;
uniform vec3  uColor1;
uniform vec3  uColor2;
uniform vec3  uColor3;
uniform float uBrightness;

uniform int   uView;

varying vec2  vUv;
varying float vRandom;
varying float vSheet;
varying vec3  vNormal;
varying vec3  vObjPos;
varying float vDisp;

vec3 ramp(float t) {
  vec3 c = mix(uColor0, uColor1, smoothstep(0.0, 0.33, t));
  c = mix(c, uColor2, smoothstep(0.33, 0.66, t));
  c = mix(c, uColor3, smoothstep(0.66, 1.0, t));
  return c;
}

void main() {
  float h = vUv.y;

  // ---------------------------------------------------- 1. UV playground
  // Centre x so the flame's axis is x = 0, base at y = 0.
  vec2 c = vUv - vec2(0.5, 0.0);

  // Ripple: offset x by a sine wave travelling up.
  c.x += sin(h * uRippleFreq - uTime * uRippleSpeed) * uRippleAmp * h;

  // Twist: rotate more the higher we go.
  c = rot2(uTwist * h) * c;

  vec2 q = c;
  if (uUvMode == 1) q.x = abs(q.x);                                  // mirrored
  else if (uUvMode == 2) q = vec2(atan(c.x, c.y) / PI, length(c));   // polar

  q = q * uUvScale + uUvOffset;
  q.y -= uTime * uScrollSpeed;   // scrolling the UVs down = noise moves UP

  // 3D sample point: either UV space (+ time as 3rd axis = evolution),
  // or object space (seamless across sheets and around the cylinder).
  vec3 p;
  if (uNoiseSpace == 0) {
    p = vec3(q, uTime * uEvolve + vSheet * 7.31);
  } else {
    p = vObjPos * vec3(uUvScale.x, uUvScale.y, uUvScale.x);
    p.xy += uUvOffset;
    p.y -= uTime * uScrollSpeed;
    p += vec3(0.37, 0.0, 0.61) * uTime * uEvolve;
  }

  // ---------------------------------------------------- 2. domain warp
  if (uWarp > 0.0) {
    vec2 w = vec2(baseNoise(p + vec3(5.2, 1.3, 2.8), uBaseNoise),
                  baseNoise(p + vec3(1.7, 9.2, 4.1), uBaseNoise)) * 2.0 - 1.0;
    p.xy += w * uWarp;
  }

  // ---------------------------------------------------- 3. noise
  float n = fractalNoise(p, uBaseNoise, uFractal, uOctaves, uLacunarity, uGain);
  if (uInvert) n = 1.0 - n;

  // ---------------------------------------------------- 4. flame shape
  float shapeX = c.x + (n - 0.5) * uShapeNoise * h;     // noise licks the edges
  float width  = uBaseWidth * pow(max(1.0 - h, 0.0), uShapePower);
  float shape  = uUseShape ? 1.0 - smoothstep(width * 0.35, width + 1e-4, abs(shapeX)) : 1.0;
  float body   = shape * pow(max(1.0 - h, 0.0), uFalloff) * smoothstep(0.0, 0.06, h);

  float intensity = body * mix(1.0, n * 2.0, uNoiseAmount) * uIntensity;
  float alpha = smoothstep(uThreshold, uThreshold + uSoftness, intensity);
  vec3 color = ramp(clamp(intensity, 0.0, 1.0)) * uBrightness;

  // ---------------------------------------------------- 5. debug views
  if (uView == 1) { color = vec3(vUv, 0.0); alpha = 1.0; }
  else if (uView == 2) {
    float checker = mod(floor(p.x) + floor(p.y), 2.0);
    color = mix(vec3(fract(p.xy), 0.0) * 0.85, vec3(1.0), checker * 0.25);
    alpha = 1.0;
  }
  else if (uView == 3) { color = vec3(n); alpha = 1.0; }
  else if (uView == 4) { color = vec3(shape); alpha = 1.0; }
  else if (uView == 5) { color = vec3(intensity); alpha = 1.0; }
  else if (uView == 6) { color = vec3(vRandom); alpha = 1.0; }
  else if (uView == 7) { color = 0.5 + 0.5 * cos(6.2831 * (vSheet * 0.21 + vec3(0.0, 0.33, 0.67))); alpha = 1.0; }
  else if (uView == 8) { color = normalize(vNormal) * 0.5 + 0.5; alpha = 1.0; }
  else if (uView == 9) { color = mix(vec3(0.1, 0.2, 1.0), vec3(1.0, 0.3, 0.1), vDisp * 0.5 + 0.5); alpha = 1.0; }

  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

// Flat colour for the wireframe / vertex-point helpers.
const helperFragmentShader = /* glsl */ `
uniform vec3 uHelperColor;
void main() {
  gl_FragColor = vec4(uHelperColor, 0.6);
  #include <colorspace_fragment>
}
`;

/**
 * Three materials that SHARE one uniforms object, so the wireframe and the
 * vertex dots follow exactly the same vertex displacement as the fire.
 */
export function createFireMaterials(uniforms) {
  const fire = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const wire = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader: helperFragmentShader,
    wireframe: true,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.ShaderMaterial({
    uniforms,
    defines: { POINTS: '' },
    vertexShader,
    fragmentShader: helperFragmentShader,
    transparent: true,
    depthWrite: false,
  });

  return { fire, wire, points };
}
