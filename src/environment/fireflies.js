import * as THREE from 'three';
import { viewportUniforms } from '../viewport.js';
import { heightAt } from './terrain.js';

/**
 * Fireflies: one THREE.Points draw call. Each firefly has a fixed "home"
 * somewhere in the meadow (never near the flames) and wanders around it in
 * the vertex shader, so the CPU does no per-frame work.
 *
 *   aHome   (vec3)  home position on the terrain, 0.1–1.2 above the ground
 *   aSeed   (float) random seed → its own wander path and blink rhythm
 *   aSpeed  (float) how lazily it drifts
 *
 * They are depth-tested against the grass (additive, no depth write), so a
 * firefly drifting behind tall stems disappears and reappears naturally.
 */
export function createFireflies(count) {
  const uniforms = {
    uTime: { value: 0 },
    uBrightness: { value: 1 },
    uPointScale: viewportUniforms.uPointScale,   // live: pixel ratio × viewport × FOV (viewport.js)
    uColor: { value: new THREE.Color('#d4ff6a') },
  };

  const home = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const speed = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    // Ring from 2.6 m (clear of the fire + smoke) out into the background.
    const r = Math.sqrt(THREE.MathUtils.lerp(2.6 ** 2, 10 ** 2, Math.random()));
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    // Most hover just above the grass tops; a few float higher.
    const lift = Math.random() < 0.7 ? THREE.MathUtils.lerp(0.45, 1.0, Math.random()) : THREE.MathUtils.lerp(1.1, 1.8, Math.random());
    home.set([x, heightAt(x, z) + lift, z], i * 3);
    seed[i] = Math.random();
    speed[i] = THREE.MathUtils.lerp(0.5, 1.3, Math.random());
  }

  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(home, 3))
    .setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    .setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPointScale;
      attribute float aSeed;
      attribute float aSpeed;
      varying float vGlow;

      void main() {
        float t = uTime * aSpeed * 0.35;
        float s = aSeed * 100.0;

        // Wander: unrelated sines per axis → a slow, looping, organic path (±~0.8 m).
        vec3 p = position;
        p.x += sin(t * 1.3 + s) * 0.55 + sin(t * 2.9 + s * 1.7) * 0.25;
        p.z += cos(t * 1.1 + s * 0.6) * 0.55 + sin(t * 2.3 + s * 2.3) * 0.25;
        p.y += sin(t * 1.7 + s * 1.3) * 0.15 + sin(t * 4.1 + s) * 0.05;

        // Glow: a soft pulse every few seconds, plus long dark spells now and then.
        float pulse = pow(0.5 + 0.5 * sin(uTime * (0.9 + aSeed * 0.8) + s), 3.0);
        float awake = smoothstep(-0.45, 0.2, sin(uTime * 0.11 + s * 0.37));
        vGlow = (0.15 + 0.85 * pulse) * awake;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        // Same falloff as the scene's FogExp2 (0.05) → distant ones sink into the night.
        float depth = -mv.z;
        vGlow *= exp(-pow(0.05 * depth, 2.0));

        gl_PointSize = max((5.0 + 7.0 * vGlow) * uPointScale * (7.0 / depth), 2.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uBrightness;
      varying float vGlow;

      void main() {
        float d = length(gl_PointCoord - 0.5);
        float core = smoothstep(0.16, 0.0, d);          // tiny bright body
        float halo = pow(smoothstep(0.5, 0.0, d), 2.0) * 0.6;   // soft glow around it
        float a = (core + halo) * vGlow * uBrightness;
        gl_FragColor = vec4(uColor * 2.2, a);            // slightly HDR → gentle bloom, not a flare
        #include <colorspace_fragment>
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 5;

  /** Show a fraction of the fireflies (0..1 of the quality budget). Homes are random, so any subset is well spread. */
  function setAmount(fraction) {
    geometry.setDrawRange(0, Math.round(count * THREE.MathUtils.clamp(fraction, 0, 1)));
  }

  return { points, uniforms, setAmount };
}
