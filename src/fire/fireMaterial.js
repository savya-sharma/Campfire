import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl/noise.js';

export const VIEWS = {
  'Final fire': 0,
  'UV': 1,
  'UV after transforms': 2,
  'Noise': 3,
  'Shape mask': 4,
  'aRandom': 5,
  'aSheet': 6,
  'Normals': 7,
};

export const uniforms = {
  uTime: { value: 0 },
  uView: { value: 0 },

  // vertex shader
  uTaper: { value: 0.35 },
  uSway: { value: 0.12 },
  uDisplace: { value: 0.08 },
  uJitter: { value: 0 },

  // UV
  uUvMode: { value: 0 },
  uUvScale: { value: new THREE.Vector2(3, 2) },
  uScroll: { value: 1.2 },
  uTwist: { value: 0 },

  // noise
  uNoiseType: { value: 2 },
  uFractal: { value: 1 },
  uOctaves: { value: 4 },
  uLacunarity: { value: 2 },
  uGain: { value: 0.5 },
  uEvolve: { value: 0.4 },
  uWarp: { value: 0.35 },

  // look
  uWidth: { value: 0.42 },
  uFalloff: { value: 1.1 },
  uIntensity: { value: 1.1 },
  uColorDeep: { value: new THREE.Color('#5a0800') },  // dark red edges
  uColorLow: { value: new THREE.Color('#d42a00') },   // orange-red body
  uColorMid: { value: new THREE.Color('#ff9a1f') },   // yellow-orange
  uColorHigh: { value: new THREE.Color('#fff4c2') },  // hot core

  // driven by the scene (campfire.js)
  uFlicker: { value: 1 },      // shared flicker signal, also drives the firelight
  uWind: { value: 0 },         // leans the flame sideways
  uTurbulence: { value: 1 },   // multiplies warp + displacement
};

const vertexShader = /* glsl */ `
${NOISE_GLSL}

uniform float uTime;
uniform float uTaper;
uniform float uSway;
uniform float uDisplace;
uniform float uJitter;
uniform float uScroll;
uniform float uWind;
uniform float uTurbulence;

attribute float aRandom;
attribute float aSheet;

varying vec2 vUv;
varying float vRandom;
varying float vSheet;
varying vec3 vNormal;

void main() {
  vUv = uv;
  vRandom = aRandom;
  vSheet = aSheet;
  vNormal = normal;

  float h = uv.y;              // 0 at the base, 1 at the tip
  vec3 pos = position;

  pos.xz *= 1.0 - uTaper * h;                                        // narrow toward the top
  pos.x += sin(uTime * 2.0 + h * 3.0 + aSheet * 1.7) * uSway * h * h; // tip sways, base stays
  pos.x += uWind * 0.45 * h * h;                                      // wind leans the flame

  float d = simplex3(position * 2.5 - vec3(0.0, uTime * uScroll, 0.0) + aSheet * 3.1);
  pos += normal * (d * uDisplace * uTurbulence * h + (aRandom - 0.5) * uJitter); // bulge along the normal

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${NOISE_GLSL}

uniform float uTime;
uniform int uView;
uniform int uUvMode;
uniform vec2 uUvScale;
uniform float uScroll;
uniform float uTwist;
uniform int uNoiseType;
uniform int uFractal;
uniform int uOctaves;
uniform float uLacunarity;
uniform float uGain;
uniform float uEvolve;
uniform float uWarp;
uniform float uWidth;
uniform float uFalloff;
uniform float uIntensity;
uniform float uFlicker;
uniform float uTurbulence;
uniform vec3 uColorDeep;
uniform vec3 uColorLow;
uniform vec3 uColorMid;
uniform vec3 uColorHigh;

varying vec2 vUv;
varying float vRandom;
varying float vSheet;
varying vec3 vNormal;

void main() {
  float h = vUv.y;

  // 1. UVs: centre x, twist with height, pick a coordinate mode, scale, scroll.
  vec2 c = rot2(uTwist * h) * (vUv - vec2(0.5, 0.0));
  vec2 q = c;
  if (uUvMode == 1) q.x = abs(q.x);                                  // mirrored
  if (uUvMode == 2) q = vec2(atan(c.x, c.y) / PI, length(c));        // polar
  q = q * uUvScale - vec2(0.0, uTime * uScroll);                     // scroll down = fire moves up

  // 2. Noise: time is the 3rd axis so the pattern evolves; warp bends it.
  vec3 p = vec3(q, uTime * uEvolve + vSheet * 7.31);
  p.xy += uWarp * uTurbulence * (vec2(baseNoise(p + vec3(5.2, 1.3, 0.0), uNoiseType),
                        baseNoise(p + vec3(1.7, 9.2, 0.0), uNoiseType)) * 2.0 - 1.0);
  float n = fractalNoise(p, uNoiseType, uFractal, uOctaves, uLacunarity, uGain);

  // 3. Flame shape: wide at the bottom, narrow at the top, noisy edges.
  //    Each sheet gets its own, slowly breathing height → an uneven silhouette.
  float sheetHeight = 0.62 + 0.3 * hash13(vec3(vSheet * 17.0, 3.1, 7.7))
                    + 0.08 * sin(uTime * 1.7 + vSheet * 2.3);
  float hh = clamp(h / sheetHeight, 0.0, 1.0);
  float width = uWidth * pow(1.0 - hh, 0.8);
  float shape = 1.0 - smoothstep(width * 0.35, width + 1e-4, abs(c.x + (n - 0.5) * 0.35 * h));

  // 4. Heat: shape × fade with height × noise × flicker.
  float heat = shape * pow(1.0 - hh, uFalloff) * smoothstep(0.0, 0.06, h) * n * 2.0 * uIntensity * uFlicker;
  float alpha = smoothstep(0.12, 0.47, heat);

  // 4-stop colour ramp: dark red → orange → yellow → white-hot core.
  float t = clamp(heat, 0.0, 1.2);
  vec3 color = mix(uColorDeep, uColorLow, smoothstep(0.0, 0.3, t));
  color = mix(color, uColorMid, smoothstep(0.3, 0.65, t));
  color = mix(color, uColorHigh, smoothstep(0.65, 1.0, t));
  color *= 1.0 + 0.7 * smoothstep(0.9, 1.2, t);   // HDR core → feeds the bloom glow

  // 5. Debug views
  if (uView > 0) alpha = 1.0;
  if (uView == 1) color = vec3(vUv, 0.0);
  if (uView == 2) color = vec3(fract(p.xy), 0.0) + 0.2 * mod(floor(p.x) + floor(p.y), 2.0);
  if (uView == 3) color = vec3(n);
  if (uView == 4) color = vec3(shape);
  if (uView == 5) color = vec3(vRandom);
  if (uView == 6) color = 0.5 + 0.5 * cos(6.28 * (vSheet * 0.21 + vec3(0.0, 0.33, 0.67)));
  if (uView == 7) color = vNormal * 0.5 + 0.5;

  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

export const fireMaterial = new THREE.ShaderMaterial({
  uniforms,
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
});

// Same vertex shader + same uniforms → the wireframe bends exactly like the fire.
export const wireMaterial = new THREE.ShaderMaterial({
  uniforms,
  vertexShader,
  fragmentShader: 'void main() { gl_FragColor = vec4(0.35, 0.8, 1.0, 0.5); }',
  wireframe: true,
  transparent: true,
  depthWrite: false,
});

/** Debug views are solid colours: draw them opaque with normal blending. */
export function setView(view) {
  uniforms.uView.value = view;
  fireMaterial.blending = view === 0 ? THREE.AdditiveBlending : THREE.NormalBlending;
  fireMaterial.depthWrite = view !== 0;
}
