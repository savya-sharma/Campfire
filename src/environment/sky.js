import * as THREE from 'three';
import { viewportUniforms } from '../viewport.js';

export const HORIZON = new THREE.Color('#0d1a2e');
const ZENITH = new THREE.Color('#02040b');

// Where the visible moon sits: low, behind the fire from the starting camera.
export const MOON_DIRECTION = new THREE.Vector3(-0.5, 0.2, -0.85).normalize();

// Moon glow strength (Lighting › Moon glow). Separate from the bloom pass, which
// now only catches the fire: the moon disc stays just below the bloom threshold.
const moonGlow = { value: 1 };

function createDomeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uHorizon: { value: HORIZON },
      uZenith: { value: ZENITH },
      uMoonDir: { value: MOON_DIRECTION },
      uMoonGlow: moonGlow,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uZenith;
      uniform vec3 uMoonDir;
      uniform float uMoonGlow;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec3 color = mix(uHorizon, uZenith, smoothstep(-0.02, 0.55, dir.y));
        float halo = max(dot(dir, uMoonDir), 0.0);
        // Moon glow: a tight corona hugging the disc + a wide soft haze.
        float corona = pow(halo, 2000.0);
        color += uMoonGlow * (vec3(0.22, 0.27, 0.38) * corona
                            + vec3(0.05, 0.07, 0.12) * pow(halo, 32.0)
                            + vec3(0.01, 0.015, 0.03) * pow(halo, 6.0));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createSky() {
  const group = new THREE.Group();
  const domeGeometry = new THREE.SphereGeometry(90, 32, 16);
  const dome = new THREE.Mesh(domeGeometry, createDomeMaterial());
  // Drawn AFTER the solid scene (depth-tested, writes no depth): its shader then
  // runs only on the pixels where the sky is actually visible.
  dome.renderOrder = 10;
  dome.frustumCulled = false;
  group.add(dome);

  // ----------------------------------------------------------- stars
  const starCount = 1600;
  const positions = new Float32Array(starCount * 3);
  const seeds = new Float32Array(starCount);
  const v = new THREE.Vector3();
  for (let i = 0; i < starCount; i++) {
    do v.randomDirection(); while (v.y < 0.06);   // only above the horizon
    v.multiplyScalar(80);
    positions.set([v.x, v.y, v.z], i * 3);
    seeds[i] = Math.random();
  }
  const starUniforms = { uTime: { value: 0 }, uPixelRatio: viewportUniforms.uPixelRatio };   // live renderer pixel ratio
  const stars = new THREE.Points(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(positions, 3))
      .setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1)),
    new THREE.ShaderMaterial({
      uniforms: starUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPixelRatio;
        attribute float aSeed;
        varying float vBrightness;
        void main() {
          float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + aSeed * 3.0) + aSeed * 50.0);
          vBrightness = pow(aSeed, 3.0) * twinkle * smoothstep(0.0, 25.0, position.y);  // fade near horizon
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = (1.0 + aSeed * 1.6) * uPixelRatio;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vBrightness;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(vec3(0.8, 0.87, 1.0) * vBrightness, smoothstep(0.5, 0.0, d));
        }
      `,
    }),
  );
  stars.frustumCulled = false;
  group.add(stars);

  // ----------------------------------------------------------- moon
  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(1.5, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.92, 0.95, 1.0), fog: false, toneMapped: true }),   // < 1.0: no bloom
  );
  moon.position.copy(MOON_DIRECTION).multiplyScalar(85);
  moon.lookAt(0, 0, 0);
  group.add(moon);

  return {
    group,
    update(time) { starUniforms.uTime.value = time; },
    setMoonGlow(value) { moonGlow.value = value; },
  };
}

/**
 * Bakes the sky gradient into a pre-filtered environment map (PMREM).
 * Rough materials get a faint navy fill from it; the damp ground and rocks
 * get soft, believable reflections, without any real-time reflection pass.
 */
export function createEnvironmentMap(renderer) {
  const envScene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), createDomeMaterial());
  envScene.add(dome);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0, 0.1, 50);

  dome.geometry.dispose();
  dome.material.dispose();
  pmrem.dispose();
  return target.texture;
}
