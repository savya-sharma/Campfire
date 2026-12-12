import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { VertexNormalsHelper } from 'three/addons/helpers/VertexNormalsHelper.js';

import { createFireGeometry } from './fireGeometry.js';
import { uniforms, fireMaterial, wireMaterial } from './fireMaterial.js';
import { createEmbers } from './embers.js';
import { createSmoke } from './smoke.js';
import { NOISE_GLSL } from '../glsl/noise.js';
import { createLogMaterials } from './logMaterial.js';

const FLAME_SCALE = 0.8; // the fire lab's 2-unit-tall flame, scaled to campfire size

/**
 * Everything that belongs to the fire: the shader flame (unchanged fire lab),
 * glowing coal bed, charred logs, embers, sparks and smoke.
 * It also produces one shared FLICKER signal, so the flame brightness and the
 * firelight (lighting.js) always pulse together.
 */
export function createCampfire({ sheets, segments }) {
  const group = new THREE.Group();
  const perlin = new ImprovedNoise();

  // ----------------------------------------------------------- flame (fire lab)
  const flame = new THREE.Group();
  flame.scale.setScalar(FLAME_SCALE);
  flame.position.y = 0.05;
  const fire = new THREE.Mesh(createFireGeometry({ sheets, segments }), fireMaterial);
  const wire = new THREE.Mesh(fire.geometry, wireMaterial);
  fire.frustumCulled = wire.frustumCulled = false; // the shader moves vertices outside the bounds
  fire.renderOrder = 2;
  flame.add(fire, wire);
  group.add(flame);

  let normalsHelper = new VertexNormalsHelper(fire, 0.12, '#ff4fd8');

  // ----------------------------------------------------------- coal bed
  const coals = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 48),
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: uniforms.uTime,            // shared uniform objects → always in sync with the flame
        uIntensity: uniforms.uIntensity,
        uFlicker: uniforms.uFlicker,
        uColorDeep: uniforms.uColorDeep,
        uColorMid: uniforms.uColorMid,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${NOISE_GLSL}
        uniform float uTime;
        uniform float uIntensity;
        uniform float uFlicker;
        uniform vec3 uColorDeep;
        uniform vec3 uColorMid;
        varying vec2 vPos;
        void main() {
          float r = length(vPos) / 0.42;
          float cells = worleyNoise(vec3(vPos * 11.0, uTime * 0.25));
          float pulse = valueNoise(vec3(vPos * 5.0, uTime * 0.8));
          float glow = pow(cells, 3.0) * (0.4 + pulse) * smoothstep(1.0, 0.25, r);
          vec3 color = mix(uColorDeep, uColorMid, glow) * glow * uIntensity * uFlicker * 2.5;
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  coals.rotation.x = -Math.PI / 2;
  coals.position.y = 0.012;
  coals.renderOrder = 1;
  group.add(coals);

  // ----------------------------------------------------------- charred logs
  const logs = createLogs();
  group.add(logs);

  // ----------------------------------------------------------- particles
  const embers = createEmbers(160, { rise: 2.4, spread: 0.4, size: 3.5 });
  const sparks = createEmbers(70, {
    rise: 3.4, spread: 0.6, size: 1.8, speed: 1.9, radius: 0.2, hot: '#ffffff', cold: '#ffb040',
  });
  const smoke = createSmoke();
  embers.points.renderOrder = sparks.points.renderOrder = 4;
  smoke.points.renderOrder = 3;
  group.add(embers.points, sparks.points, smoke.points);

  // ----------------------------------------------------------- API
  function rebuild(settings) {
    fire.geometry.dispose();
    fire.geometry = wire.geometry = createFireGeometry(settings);

    const parent = normalsHelper.parent;
    parent?.remove(normalsHelper);
    normalsHelper.dispose();
    normalsHelper = new VertexNormalsHelper(fire, 0.12, '#ff4fd8');
    parent?.add(normalsHelper);
  }

  function setEmberDensity(density) {
    embers.setCount(Math.round(160 * density));
    sparks.setCount(Math.round(70 * density));
  }

  const state = { flicker: 1 };

  /** Called every frame with the accumulated (delta-time based) time. */
  function update(time, settings) {
    // Two octaves of 1D Perlin noise: slow breathing + fast crackle.
    state.flicker = THREE.MathUtils.clamp(
      1 + 0.14 * perlin.noise(time * 1.6, 0.3, 0.7) + 0.07 * perlin.noise(time * 9.0, 4.1, 1.3),
      0.7, 1.25,
    );
    uniforms.uFlicker.value = state.flicker;
    uniforms.uTime.value = time;
    uniforms.uWind.value = settings.wind;

    flame.scale.y = FLAME_SCALE * settings.flameHeight;
    for (const p of [embers, sparks, smoke]) {
      p.uniforms.uTime.value = time;
      p.uniforms.uWind.value = settings.wind;
      p.uniforms.uHeight.value = settings.flameHeight;
    }
    smoke.uniforms.uOpacity.value = settings.smoke;
    embers.uniforms.uSize.value = 3.5 * settings.particleSize;   // base sizes from createEmbers() above
    sparks.uniforms.uSize.value = 1.8 * settings.particleSize;
    if (normalsHelper.visible) normalsHelper.update();
  }

  return {
    group, fire, wire, smoke, state,
    get normalsHelper() { return normalsHelper; },
    rebuild, setEmberDensity, update,
  };
}

/** Two base logs + a teepee of sticks: irregular, charred, glowing where they burn. */
function createLogs() {
  const perlin = new ImprovedNoise();
  const geometry = new THREE.CylinderGeometry(0.065, 0.08, 1.0, 18, 14);
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const bump = 1 + 0.12 * perlin.noise(v.x * 9, v.y * 3, v.z * 9);  // bark irregularity
    pos.setXYZ(i, v.x * bump, v.y, v.z * bump);
  }
  geometry.computeVertexNormals();

  const stickGeometry = geometry.clone().scale(0.6, 0.8, 0.6);   // thinner, shorter sticks

  // Charred "alligator" bark on the sides, cut wood on the ends (logMaterial.js).
  // CylinderGeometry groups: 0 side, 1 top cap, 2 bottom cap.
  const { bark, ends } = createLogMaterials(uniforms);
  const materials = [bark, ends, ends];

  const logs = new THREE.Group();

  // Two base logs lying across the coal bed.
  for (const { rotY, y } of [{ rotY: 0.5, y: 0.06 }, { rotY: 2.3, y: 0.1 }]) {
    const log = new THREE.Mesh(geometry, materials);
    log.position.y = y;
    log.rotation.set(0, rotY, Math.PI / 2, 'YXZ');
    log.castShadow = log.receiveShadow = true;
    logs.add(log);
  }

  // A teepee of sticks leaning in toward the flame.
  const count = 6;
  for (let i = 0; i < count; i++) {
    const pivot = new THREE.Object3D();
    pivot.rotation.y = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    const stick = new THREE.Mesh(stickGeometry, materials);
    const lean = 0.42 + Math.random() * 0.12;            // radians from vertical
    stick.rotation.z = lean;                              // top tips toward the centre
    stick.position.set(Math.sin(lean) * 0.4 * 0.5 + 0.08, Math.cos(lean) * 0.4, 0);
    stick.castShadow = stick.receiveShadow = true;
    pivot.add(stick);
    logs.add(pivot);
  }
  return logs;
}
