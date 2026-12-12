import * as THREE from 'three';
import { viewportUniforms } from '../viewport.js';
import { NOISE_GLSL } from '../glsl/noise.js';

/**
 * Soft smoke: large Points drawn with NORMAL blending (smoke absorbs light,
 * it doesn't emit it). Same life-cycle trick as the embers:
 * life = fract(time * speed + offset), so the GPU loops every puff for free.
 */
export function createSmoke(count = 90) {
  const uniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0.5 },
    uWind: { value: 0 },
    uHeight: { value: 1 },
    uScale: viewportUniforms.uViewScale,   // world size → pixels (viewport.js, kept live)
  };

  const position = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  const offset = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    position.set([(Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3], i * 3);
    speed[i] = 0.08 + Math.random() * 0.06;
    offset[i] = Math.random();
  }

  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(position, 3))
    .setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1))
    .setAttribute('aOffset', new THREE.BufferAttribute(offset, 1));

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWind;
      uniform float uHeight;
      uniform float uScale;
      attribute float aSpeed;
      attribute float aOffset;
      varying float vLife;
      varying float vSeed;

      void main() {
        float life = fract(uTime * aSpeed + aOffset);
        vLife = life;
        vSeed = aOffset;

        vec3 p = position;
        p.y += 1.1 * uHeight + life * 3.2;                         // starts above the flames
        p.x += sin(life * 3.0 + aOffset * 10.0) * 0.3 * life;
        p.z += cos(life * 2.5 + aOffset * 7.0) * 0.3 * life;
        p.x += uWind * life * life * 3.0;                          // wind bends the column

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float worldSize = mix(0.35, 2.2, life);                    // puffs expand as they rise
        gl_PointSize = worldSize * projectionMatrix[1][1] * uScale / -mv.z;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uTime;
      uniform float uOpacity;
      varying float vLife;
      varying float vSeed;

      void main() {
        vec2 pc = rot2(vSeed * 6.28 + vLife) * (gl_PointCoord - 0.5);
        float disc = smoothstep(0.5, 0.05, length(pc));
        float wisps = valueNoise(vec3(pc * 3.5 + vSeed * 20.0, uTime * 0.15 + vSeed));
        float fade = smoothstep(0.0, 0.2, vLife) * (1.0 - vLife);
        float alpha = disc * (0.35 + 0.9 * wisps) * fade * uOpacity * 0.35;

        // Warm where the fire lights it from below, cool grey higher up.
        vec3 color = mix(vec3(0.35, 0.16, 0.07), vec3(0.08, 0.085, 0.1), smoothstep(0.0, 0.35, vLife));
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, uniforms };
}
