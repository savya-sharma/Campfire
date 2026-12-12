import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { createNoiseTexture, NOISE_CELLS } from '../glsl/noiseTexture.js';

const perlin = new ImprovedNoise();
const noise = (x, z, freq, seed = 0) => perlin.noise(x * freq + seed, 0.37, z * freq + seed);
const { smoothstep } = THREE.MathUtils;

/**
 * Ground height at (x, z). Grass and rocks call this too, so everything sits
 * exactly on the terrain.
 *   - 3 octaves of Perlin noise for gentle unevenness
 *   - calmer in the sandy clearing around the fire (origin), which has its
 *     own soft relief (sandRelief) instead of being flat
 *   - rising into low hills in the distance to close the horizon
 */
export function heightAt(x, z) {
  const d = Math.hypot(x, z);
  let h = noise(x, z, 0.12) * 0.9 + noise(x, z, 0.35, 10) * 0.22 + noise(x, z, 1.1, 20) * 0.05;
  h *= smoothstep(d, 1.4, 5.0);
  h += smoothstep(d, 9, 22) * (2.2 + noise(x, z, 0.07, 30) * 2.5);
  h += sandRelief(x, z, d);
  return h;
}

/**
 * The sandy clearing is not a flat disc:
 *   - the fire bed itself (r < ~0.6 m) stays level so the logs and coals sit flush
 *   - a low rim of sand and ash pushed up around it
 *   - soft, uneven drifts across the clearing, fading out into the meadow
 * Fine grain (ripples, footprints) is added per pixel in the shader as bump.
 */
function sandRelief(x, z, d) {
  const fade = smoothstep(d, 0.55, 1.1) * (1 - smoothstep(d, 3.0, 5.0));
  const drifts = noise(x, z, 0.9, 70) * 0.07 + noise(x, z, 1.8, 80) * 0.025;
  const rim = 0.045 * Math.exp(-(((d - 0.95) / 0.3) ** 2));
  return drifts * fade + rim;
}

/**
 * Height of the RENDERED terrain surface at (x, z): the mesh is a grid of
 * flat triangles, so between its vertices it is not exactly heightAt().
 * Objects that must touch the visible ground (rocks) use this.
 * Falls back to heightAt() before the terrain mesh exists.
 */
const MAX_CONTACTS = 4;   // rocks that get a contact shadow
let grid = null;   // { size, segments } of the built mesh
export function surfaceHeightAt(x, z) {
  if (!grid) return heightAt(x, z);
  const step = grid.size / grid.segments;
  const half = grid.size / 2;
  const fx = (x + half) / step;
  const fz = (z + half) / step;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const w = fz - iz;
  const x0 = -half + ix * step;
  const z0 = -half + iz * step;
  // PlaneGeometry splits each cell along the (ix, iz+1)–(ix+1, iz) diagonal.
  const ha = heightAt(x0, z0);
  const hb = heightAt(x0, z0 + step);
  const hc = heightAt(x0 + step, z0 + step);
  const hd = heightAt(x0 + step, z0);
  return u + w <= 1
    ? ha + u * (hd - ha) + w * (hb - ha)
    : hc + (1 - u) * (hb - hc) + (1 - w) * (hd - hc);
}

/** 0..1 wetness: damp patches in the meadow just beyond the sand (dew the heat hasn't dried). */
function dampAt(x, z) {
  const d = Math.hypot(x, z);
  const ring = smoothstep(d, 2.2, 2.9) * (1 - smoothstep(d, 3.6, 5.5));
  return ring * THREE.MathUtils.clamp(noise(x, z, 0.9, 50) * 2.2 + 0.35, 0, 1);
}

/**
 * The ground surface. Its look comes from the ground map (groundMap.js):
 * the fragment shader samples the map per pixel and blends four ground
 * materials, each with its own procedural detail and roughness:
 *   lush   dark loam under the green meadow
 *   dry    pale straw litter with fine streaks
 *   bare   trampled soil with small pebbles
 *   moss   deep green, a little smoother
 * Ash and char around the fire and the damp ring are layered on top.
 *
 * Returns the mesh and its uniforms (uShowMap = debug view of the map).
 */
export function createTerrain(segments, groundMap) {
  const geometry = new THREE.PlaneGeometry(groundMap.size, groundMap.size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  grid = { size: groundMap.size, segments };

  const pos = geometry.attributes.position;
  const damp = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    damp[i] = dampAt(x, z);
  }
  geometry.setAttribute('aDamp', new THREE.BufferAttribute(damp, 1));
  geometry.computeVertexNormals();

  const uniforms = {
    uGroundMap: { value: groundMap.texture },
    uGroundSize: { value: groundMap.size },
    uShowMap: { value: 0 },
    // Two tones per ground type (sRGB hex → linear automatically).
    uLushA: { value: new THREE.Color('#1c2714') }, uLushB: { value: new THREE.Color('#2a3a1c') },
    uDryA: { value: new THREE.Color('#3f3421') }, uDryB: { value: new THREE.Color('#5a4a2d') },
    uBareA: { value: new THREE.Color('#2b2117') }, uBareB: { value: new THREE.Color('#3d2f21') },
    uMossA: { value: new THREE.Color('#15230f') }, uMossB: { value: new THREE.Color('#22361a') },
    uSandA: { value: new THREE.Color('#4f4232') }, uSandB: { value: new THREE.Color('#6e5d46') },
    uSandBump: { value: 1.2 },
    uDetail: { value: createNoiseTexture() },   // tileable noise: 1 fetch instead of ~8 hashes
    uAsh: { value: new THREE.Color('#2a2724') },
    uChar: { value: new THREE.Color('#0c0b0a') },
    // Rock contact shadows (setContacts): per rock, centre + axis direction, radii.
    uContactA: { value: Array.from({ length: MAX_CONTACTS }, () => new THREE.Vector4()) },
    uContactR: { value: Array.from({ length: MAX_CONTACTS }, () => new THREE.Vector2()) },
  };

  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aDamp;
        varying float vDamp;
        varying vec2 vGround;      // world x / z (the mesh sits at the origin)`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vDamp = aDamp;
        vGround = position.xz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uGroundMap, uDetail;
        // Noise fetch: TN(p) ≈ valueNoise(p) in 4 independent channels (lattice spacing 1).
        #define TN(p) texture2D(uDetail, (p) / ${NOISE_CELLS.toFixed(1)})
        uniform float uGroundSize, uShowMap;
        uniform vec3 uLushA, uLushB, uDryA, uDryB, uBareA, uBareB, uMossA, uMossB, uSandA, uSandB, uAsh, uChar;
        uniform float uSandBump;
        uniform vec4 uContactA[${MAX_CONTACTS}];   // x, z, cos, sin of each rock's contact ellipse
        uniform vec2 uContactR[${MAX_CONTACTS}];   // its radii (0 = unused)
        varying float vDamp;
        varying vec2 vGround;
        vec4 groundWeights;        // shared by the colour, roughness and normal steps
        float sandMask;

        // Bump from a height value via screen-space derivatives (same idea as
        // three's bumpmap chunk): tilts the normal without extra geometry.
        // The caller passes derivatives computed OUTSIDE any branch (derivatives
        // in non-uniform control flow are undefined: on Direct3D they gave NaN
        // pixels, which bloom then smeared across the whole screen).
        // Degenerate cases fall back to the unbumped normal instead of NaN.
        vec3 perturbBySand(vec3 sigmaX, vec3 sigmaY, vec3 surfNormal, vec2 dHdxy, float faceDir) {
          if (dot(sigmaX, sigmaX) < 1e-20 || dot(sigmaY, sigmaY) < 1e-20) return surfNormal;
          sigmaX = normalize(sigmaX);
          sigmaY = normalize(sigmaY);
          vec3 r1 = cross(sigmaY, surfNormal);
          vec3 r2 = cross(surfNormal, sigmaX);
          float det = dot(sigmaX, r1) * faceDir;
          vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
          vec3 n = abs(det) * surfNormal - grad;
          return dot(n, n) > 1e-12 ? normalize(n) : surfNormal;
        }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 gp = vGround;
        // A tiny noise wobble on the lookup hides the map's texel grid.
        vec2 wobble = TN(gp * 1.7).rg - 0.5;
        vec4 g = texture2D(uGroundMap, gp / uGroundSize + 0.5 + wobble * 0.006);
        g /= max(g.r + g.g + g.b + g.a, 1e-3);
        groundWeights = g;

        // Procedural detail per ground type.
        float n1 = TN(gp * 3.0).b;                    // soft mottling
        float n2 = TN(gp * 11.0).a;                   // fine grain
        float streak = TN(gp * vec2(26.0, 5.0)).r;     // straw streaks
        float pebble = smoothstep(0.78, 0.86, TN(gp * 22.0 + 3.7).g);

        vec3 lush = mix(uLushA, uLushB, n1 * 0.7 + n2 * 0.3);
        vec3 dry  = mix(uDryA, uDryB, streak * 0.7 + n1 * 0.3);
        vec3 bare = mix(uBareA, uBareB, n2) + pebble * vec3(0.05, 0.045, 0.04);
        vec3 moss = mix(uMossA, uMossB, n1 * 0.5 + n2 * 0.5);
        vec3 ground = lush * g.r + dry * g.g + bare * g.b + moss * g.a;

        // Sand around the fire, with a ragged edge where it meets the meadow.
        float d = length(gp);
        float sandEdge = (TN(gp * 0.9).a - 0.5) * 0.9;
        sandMask = 1.0 - smoothstep(1.7, 2.7, d + sandEdge);
        float sandGrain = TN(gp * 40.0).b;
        vec3 sand = mix(uSandA, uSandB, n1 * 0.6 + sandGrain * 0.4);
        ground = mix(ground, sand, sandMask);

        // Grey ash close to the fire, black char right under it.
        ground = mix(ground, uAsh, 1.0 - smoothstep(0.45, 1.15, d));
        ground = mix(ground, uChar, 1.0 - smoothstep(0.2, 0.62, d));
        diffuseColor.rgb *= ground * mix(0.88, 1.08, n2);

        // Contact shadow: where a rock sits, light can't reach the sand right
        // against it (ambient occlusion; also the low coal glow, which casts no
        // shadow, would otherwise light the sand right behind a rock). Without
        // it a rock reads as hovering. Darkest at the contact line, fading out
        // over ~25 cm.
        float contactAO = 1.0;
        for (int i = 0; i < ${MAX_CONTACTS}; i++) {
          vec2 r = uContactR[i];
          if (r.x <= 0.0) continue;
          vec4 c = uContactA[i];
          vec2 q = gp - c.xy;
          q = vec2(dot(q, c.zw), dot(q, vec2(-c.w, c.z)));
          float outside = (length(q / r) - 1.0) * min(r.x, r.y);   // ≈ metres outside the outline
          contactAO *= mix(0.15, 1.0, smoothstep(0.0, 0.25, outside));
        }
        diffuseColor.rgb *= contactAO;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Per-type roughness: soil is dusty, moss slightly smoother.
        roughnessFactor = mix(dot(groundWeights, vec4(0.95, 0.9, 1.0, 0.8)), 0.92, sandMask);
        // Damp ground: darker and much smoother → it catches soft firelight reflections.
        roughnessFactor = mix(roughnessFactor, 0.55, vDamp);
        diffuseColor.rgb *= 1.0 - 0.25 * vDamp;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Sand micro-relief: soft wind ripples + shallow dents (footprints, settled ash).
        // Everything here runs for every pixel (no branch) so the derivatives are valid.
        {
          vec2 sp = vGround;
          float ripples = sin(dot(sp, vec2(0.8, 0.6)) * 22.0 + TN(sp * 2.0 + 5.1).r * 6.0) * 0.5 + 0.5;
          float dents = TN(sp * 6.0 + 9.3).g;
          float grainH = TN(sp * 30.0 + 1.9).a;
          float sandH = sandMask * (ripples * 0.25 + dents * 0.55 + grainH * 0.2);
          vec2 dH = vec2(dFdx(sandH), dFdy(sandH)) * uSandBump;
          vec3 sigmaX = dFdx(-vViewPosition);
          vec3 sigmaY = dFdy(-vViewPosition);
          vec3 bumped = perturbBySand(sigmaX, sigmaY, normal, dH, faceDirection);
          normal = normalize(mix(normal, bumped, step(0.001, sandMask)));
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Debug: show the ground map itself (R lush, G dry, B bare, A moss).
        vec3 mapColor = groundWeights.r * vec3(0.1, 0.6, 0.15) + groundWeights.g * vec3(0.8, 0.65, 0.2)
                      + groundWeights.b * vec3(0.45, 0.25, 0.12) + groundWeights.a * vec3(0.1, 0.45, 0.45);
        totalEmissiveRadiance += mapColor * uShowMap;`);
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;

  /** Contact ellipses from rocks.js ({ x, z, cos, sin, rx, rz }). */
  function setContacts(contacts) {
    for (let i = 0; i < MAX_CONTACTS; i++) {
      const c = contacts[i];
      uniforms.uContactA.value[i].set(c?.x ?? 0, c?.z ?? 0, c?.cos ?? 1, c?.sin ?? 0);
      uniforms.uContactR.value[i].set(c?.rx ?? 0, c?.rz ?? 0);
    }
  }

  return { mesh, uniforms, setContacts };
}
