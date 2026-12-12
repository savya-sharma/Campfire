import * as THREE from 'three';
import { viewportUniforms } from '../viewport.js';

/**
 * Sparks as THREE.Points. The CPU writes each particle's attributes once;
 * the vertex shader turns (attributes + time) into a position every frame.
 *
 * Used twice by campfire.js: slow glowing embers and fast tiny sparks.
 */
export function createEmbers(count, {
  rise = 2.6, spread = 0.35, size = 6, speed = 1, radius = 0.3,
  hot = '#fff0a0', cold = '#ff3a00',
} = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uSpeed: { value: speed },
    uSize: { value: size },
    uRise: { value: rise },
    uSpread: { value: spread },
    uWind: { value: 0 },
    uHeight: { value: 1 },
    uPointScale: viewportUniforms.uPointScale,   // live: pixel ratio × viewport × FOV (viewport.js)
    uHot: { value: new THREE.Color(hot) },
    uCold: { value: new THREE.Color(cold) },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform float uSize;
      uniform float uRise;
      uniform float uSpread;
      uniform float uWind;
      uniform float uHeight;
      uniform float uPointScale;
      attribute float aSpeed;
      attribute float aOffset;
      varying float vLife;

      void main() {
        float life = fract(uTime * aSpeed * uSpeed + aOffset);  // 0 → 1, loops
        vLife = life;

        vec3 p = position;
        p.y += life * uRise * uHeight;
        p.x += sin(life * 6.0 + aOffset * 20.0 + uTime) * uSpread * life;
        p.z += cos(life * 5.0 + aOffset * 13.0 + uTime) * uSpread * life;
        p.x += uWind * life * life * 1.6;                        // carried by the wind

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * uPointScale * (1.0 - life) * (10.0 / -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHot;
      uniform vec3 uCold;
      varying float vLife;
      void main() {
        float glow = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        float fade = (1.0 - vLife) * smoothstep(0.0, 0.08, vLife);
        vec3 color = mix(uHot, uCold, vLife) * 2.0;              // > 1 → picked up by bloom
        gl_FragColor = vec4(color, glow * fade);
        #include <colorspace_fragment>
      }
    `,
  });

  const points = new THREE.Points(new THREE.BufferGeometry(), material);
  points.frustumCulled = false;

  function setCount(n) {
    const position = new Float32Array(n * 3);
    const speedAttr = new Float32Array(n);
    const offset = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius; // sqrt → even spread over the disc
      position.set([Math.cos(a) * r, 0.1 + Math.random() * 0.2, Math.sin(a) * r], i * 3);
      speedAttr[i] = 0.25 + Math.random() * 0.5;
      offset[i] = Math.random();
    }
    points.geometry.dispose();
    points.geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(position, 3))
      .setAttribute('aSpeed', new THREE.BufferAttribute(speedAttr, 1))
      .setAttribute('aOffset', new THREE.BufferAttribute(offset, 1));
  }

  setCount(count);
  return { points, uniforms, setCount };
}
