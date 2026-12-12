import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl/noise.js';

/**
 * Burnt firewood, fully procedural (no textures):
 *
 *   bark   "alligator" char: the crust splits into blocky cells (3D Voronoi in
 *          the log's own space → no seam around the log). Cell tops carry
 *          grey-white ash or glossy black charcoal, the cracks are deep and
 *          black, and near the flames / coals they glow with embers.
 *          Raised cells + deep cracks are a per-pixel bump.
 *   ends   the cut face: pale wood with growth rings, radial splits and a
 *          charred rim; ends that reach into the fire char completely.
 *
 * Use with CylinderGeometry: new Mesh(geometry, [bark, ends, ends])
 * (groups: side, top cap, bottom cap).
 */
export function createLogMaterials(fireUniforms) {
  const shared = {
    uIntensity: fireUniforms.uIntensity,
    uFlicker: fireUniforms.uFlicker,
    uTime: fireUniforms.uTime,
    uChar: { value: new THREE.Color('#0a0706') },
    uCharWarm: { value: new THREE.Color('#1c130d') },
    uAsh: { value: new THREE.Color('#8d877f') },
    uAshLight: { value: new THREE.Color('#d2cabe') },
    uBark: { value: new THREE.Color('#3a2a1c') },
    uWood: { value: new THREE.Color('#c7a273') },
    uWoodDark: { value: new THREE.Color('#8a673f') },
    uEmber: { value: new THREE.Color('#ff5a12') },
  };

  const bark = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  bark.onBeforeCompile = (shader) => patch(shader, shared, BARK_FRAGMENT);
  const ends = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  ends.onBeforeCompile = (shader) => patch(shader, shared, ENDS_FRAGMENT);
  return { bark, ends };
}

function patch(shader, uniforms, fragment) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      varying vec3 vLocal;     // log space (metres): cylinder axis = y
      varying vec3 vWorld;
      varying vec3 vSeed;      // per-log offset so no two logs share a pattern
      varying vec2 vCapUv;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vLocal = position;
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vSeed = modelMatrix[3].xyz * 7.31 + vec3(modelMatrix[0].x, modelMatrix[1].y, modelMatrix[2].z) * 3.7;
      vCapUv = uv;`);

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      ${NOISE_GLSL}
      ${COMMON_FRAGMENT}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      ${fragment.color}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = logRoughness;`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      ${BUMP_FRAGMENT}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += logEmber;`);
}

const COMMON_FRAGMENT = /* glsl */ `
  uniform float uIntensity, uFlicker, uTime;
  uniform vec3 uChar, uCharWarm, uAsh, uAshLight, uBark, uWood, uWoodDark, uEmber;
  varying vec3 vLocal, vWorld, vSeed;
  varying vec2 vCapUv;

  float logHeight;       // bump height, set in the colour step
  float logRoughness;
  vec3 logEmber;

  // How burnt this point is: close to the fire's axis and low over the coals.
  float burnAmount() {
    float axis = 1.0 - smoothstep(0.05, 0.38, length(vWorld.xz));
    return clamp(axis * (1.0 - smoothstep(0.25, 0.75, vWorld.y)) + axis * 0.35, 0.0, 1.0);
  }

  // Voronoi with a blocky metric: x = F1, y = F2 (distances), z = cell id.
  vec3 charCells(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    float f1 = 8.0, f2 = 8.0, id = 0.0;
    for (int z = -1; z <= 1; z++)
    for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec3 o = vec3(x, y, z);
      vec3 r = o + hash33(i + o) * 0.9 - f;
      vec3 a = abs(r);
      float d = mix(length(r), max(a.x, max(a.y, a.z)), 0.65);   // round → square-ish cells
      if (d < f1) { f2 = f1; f1 = d; id = hash13(i + o); }
      else if (d < f2) { f2 = d; }
    }
    return vec3(f1, f2, id);
  }

  // Normal from a height via screen-space derivatives. Called for every pixel
  // (no branch around it): derivatives in divergent branches are undefined.
  vec3 bumpNormal(vec3 n, float h, float scale, float faceDir) {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec2 dh = vec2(dFdx(h), dFdy(h)) * scale;
    if (dot(sx, sx) < 1e-20 || dot(sy, sy) < 1e-20) return n;
    sx = normalize(sx); sy = normalize(sy);
    vec3 r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1) * faceDir;
    vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
    vec3 b = abs(det) * n - g;
    return dot(b, b) > 1e-12 ? normalize(b) : n;
  }
`;

const BARK_FRAGMENT = {
  color: /* glsl */ `
    float burn = burnAmount();
    // Cells: ~1.6 cm around the log, ~4 cm along the grain (rectangular blocks).
    vec3 cp = vLocal * vec3(62.0, 25.0, 62.0) + vSeed;
    vec3 cells = charCells(cp);
    float edge = cells.y - cells.x;                         // 0 on a crack line
    // Anti-aliasing: widen each edge by its screen-space footprint, so thin
    // cracks fade smoothly instead of breaking into stair-steps / shimmer.
    float aa = fwidth(edge);
    float crack = 1.0 - smoothstep(0.045 - aa, 0.075 + aa, edge);
    float crackCore = (1.0 - smoothstep(0.02 - aa, 0.035 + aa, edge)) * (1.0 - smoothstep(0.08, 0.25, aa));
    float cellTop = smoothstep(0.05, 0.3 + aa, edge);       // raised middle of each cell
    float detail = 1.0 - smoothstep(0.08, 0.35, aa);        // fine detail fades with distance

    // Fine split lines inside cells and a little surface grain.
    float grain = mix(0.5, valueNoise(vLocal * vec3(160.0, 40.0, 160.0) + vSeed), detail);
    float fineCrack = smoothstep(0.82, 0.95, valueNoise(vLocal * vec3(90.0, 9.0, 90.0) + vSeed * 1.3)) * detail;

    // Each cell is either ashy (grey-white) or charcoal (black, glossy).
    float ashy = smoothstep(0.15, 0.6, cells.z + (grain - 0.5) * 0.3);
    vec3 ash = mix(uAsh, uAshLight, grain * cellTop);
    vec3 charcoal = mix(uChar, uCharWarm, grain * 0.6);
    vec3 crust = mix(charcoal, ash, ashy * cellTop);

    // Far from the fire a little unburnt bark shows through between cells.
    float rawBark = (1.0 - burn) * smoothstep(0.55, 0.8, valueNoise(vLocal * vec3(8.0, 3.0, 8.0) + vSeed)) * 0.7;
    crust = mix(crust, uBark * mix(0.7, 1.1, grain), rawBark);

    // Cracks go deep black; in the distance they blend toward an average tone.
    vec3 col = mix(crust, uChar * 0.5, max(crack, fineCrack * 0.8) * mix(0.55, 1.0, detail));
    diffuseColor.rgb = col;

    logHeight = cellTop * 0.8 + grain * 0.15 - fineCrack * 0.25;
    logRoughness = mix(0.62, 1.0, ashy * cellTop);          // charcoal has a sheen, ash is dusty

    // Embers glow only deep in the cracks, low down over the coals where the wood
    // burns hottest (pulsing, following the flame). Higher up it is just charred.
    float pulse = 0.5 + 0.5 * valueNoise(vec3(vLocal.xz * 9.0, vLocal.y * 4.0 + uTime * 0.7) + vSeed);
    float overCoals = (1.0 - smoothstep(0.05, 0.38, length(vWorld.xz))) * (1.0 - smoothstep(0.06, 0.3, vWorld.y));
    float glow = overCoals * pulse;
    logEmber = uEmber * (crackCore + fineCrack * 0.3) * glow * uIntensity * uFlicker * 2.5;
  `,
};

const ENDS_FRAGMENT = {
  color: /* glsl */ `
    // Cut ends stay pale wood (charred rim only) unless they sit right in the
    // flame, like the tips of the teepee sticks.
    float burn = 1.0 - smoothstep(0.08, 0.2, length(vWorld.xz));
    vec2 c = vCapUv - 0.5;
    float r = length(c) * 2.0;                              // 0 centre → 1 rim
    float a = atan(c.y, c.x);

    // Growth rings (slightly wobbly), radial drying splits, saw grain.
    float wobble = valueNoise(vec3(cos(a) * 2.0, sin(a) * 2.0, 0.0) + vSeed) * 0.6;
    float rings = 0.5 + 0.5 * sin((r + wobble * 0.08) * 70.0);
    float split = smoothstep(0.93, 0.99, valueNoise(vec3(a * 6.0, 0.0, 1.0) + vSeed)) * smoothstep(0.1, 0.5, r);
    float saw = valueNoise(vec3(c * vec2(200.0, 12.0), 3.0) + vSeed);

    vec3 wood = mix(uWoodDark, uWood, rings * 0.55 + saw * 0.25 + 0.2);
    wood = mix(wood, uChar, split);                         // dark splits

    // Charred rim + soot creeping in; ends in the fire are burnt through.
    float rim = smoothstep(0.78, 0.95, r + (saw - 0.5) * 0.08);
    float soot = smoothstep(0.55, 1.0, r) * 0.5;
    vec3 col = mix(wood, uCharWarm, soot);
    col = mix(col, uChar, rim);
    col = mix(col, uChar, smoothstep(0.35, 0.8, burn));
    diffuseColor.rgb = col;

    logHeight = rings * 0.12 - split * 0.5 + saw * 0.05;
    logRoughness = mix(0.8, 0.95, rim);

    float glow = smoothstep(0.5, 0.95, burn) * (0.6 + 0.4 * valueNoise(vec3(c * 18.0, uTime * 0.8) + vSeed));
    logEmber = uEmber * (rim * 0.6 + split) * glow * uIntensity * uFlicker * 3.0;
  `,
};

const BUMP_FRAGMENT = /* glsl */ `
  normal = bumpNormal(normal, logHeight, 0.9, faceDirection);
`;
