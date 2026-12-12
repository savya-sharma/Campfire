import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { heightAt } from './terrain.js';
import { ROCK_LAYOUT } from './rocks.js';

/**
 * Grass = InstancedMesh: one blade geometry drawn many thousands of times per
 * draw call. Each instance has its own matrix (position, rotation, height,
 * thickness), colour and curvature (aBend).
 *
 * Two levels of detail (LOD):
 *   near  dense, thin 3-segment blades around the fire (what the camera sees most)
 *   far   fewer, wider 2-segment blades out to the horizon (cheap coverage)
 * They cross-fade over a band, so there is no visible seam.
 *
 * Each level is split into angular sectors, each its own InstancedMesh with a
 * tight bounding sphere → three.js frustum-culls the sectors behind the camera.
 *
 * Wind is added in the vertex shader of a normal MeshStandardMaterial
 * (onBeforeCompile), so the grass keeps full lighting + shadows.
 */
const LEVELS = {
  near: { segments: 3, inner: 0.9, outer: 6.6, widthScale: 1.0 },
  far: { segments: 2, inner: 5.0, outer: 15, widthScale: 1.7 },
};
const BLEND = [5.0, 6.6];   // near fades out / far fades in across this radius band
const SECTORS = 8;

/**
 * Grass types, one per ground-map channel (groundMap.js: R lush, G dry, B bare, A moss).
 *   density   chance a blade survives on this ground (bare soil stays almost bald)
 *   tall      extra chance of tall stems (added to the tall-cluster noise field)
 *   short     chance of short tufts
 *   heights   [short], [medium], [tall] ranges, in metres
 *   width     blade width multiplier, droop = how much the blades arch over
 */
const GRASS_TYPES = [
  { // R — lush meadow: the original green grass
    density: 1, tall: 0.06, short: 0.3,
    heights: [[0.1, 0.2], [0.24, 0.42], [0.5, 0.85]], width: 1, droop: 1,
    palette: ['#4a7430', '#557d31', '#5f8838', '#66783a', '#3f652a', '#71783e', '#4c6b2e'],
  },
  { // G — dry grass: golden straw, taller and thinner, drooping heads
    density: 0.9, tall: 0.3, short: 0.12,
    heights: [[0.14, 0.24], [0.32, 0.52], [0.58, 0.95]], width: 0.85, droop: 1.4,
    palette: ['#8a7a43', '#9b8a4f', '#7c6c3b', '#a39257', '#8f7f48', '#76683a'],
  },
  { // B — bare soil: only a few short, scruffy sprigs
    density: 0.1, tall: 0, short: 0.75,
    heights: [[0.06, 0.14], [0.14, 0.22], [0.22, 0.3]], width: 1.1, droop: 0.8,
    palette: ['#5c6634', '#6a6a3a', '#56603a', '#6e6a40'],
  },
  { // A — moss & clover: low, dense, dark-green cover
    density: 0.85, tall: 0, short: 0.85,
    heights: [[0.04, 0.1], [0.1, 0.16], [0.16, 0.22]], width: 1.5, droop: 0.6,
    palette: ['#2f5226', '#35592a', '#3d6330', '#2a4a23'],
  },
].map((t) => ({ ...t, palette: t.palette.map((c) => new THREE.Color(c)) }));

export function createGrass({ near, far }, groundMap) {
  const uniforms = {
    uTime: { value: 0 },
    uWind: { value: 0 },      // global wind strength / direction (also bends the fire)
    uMotion: { value: 1 },    // how much the blades move
    uHeight: { value: 1 },    // global blade-height multiplier
  };

  const material = createGrassMaterial(uniforms);
  const group = new THREE.Group();
  const perlin = new ImprovedNoise();

  for (const [name, count] of [['near', near], ['far', far]]) {
    const level = LEVELS[name];
    const blades = scatter(count, name, level, perlin, groundMap);
    const baseGeometry = createBladeGeometry(level.segments);

    // Bucket blades by angle → one InstancedMesh per sector.
    const buckets = Array.from({ length: SECTORS }, () => []);
    for (const blade of blades) {
      const angle = Math.atan2(blade.z, blade.x) + Math.PI;
      buckets[Math.min(SECTORS - 1, Math.floor((angle / (Math.PI * 2)) * SECTORS))].push(blade);
    }
    for (const bucket of buckets) {
      // Only the near level receives shadows: every shadow caster (rocks, logs)
      // is within ~3 m of the fire, so shadow lookups on far blades are wasted.
      if (bucket.length) group.add(createSectorMesh(baseGeometry, material, bucket, name === 'near'));
    }
    baseGeometry.dispose(); // each sector cloned it; the template is no longer needed
  }

  // Blades were scattered in random order, so drawing only the first N of
  // each sector thins the whole field evenly. No rebuild, no GPU upload.
  const sectors = group.children.map((mesh) => ({ mesh, total: mesh.count }));
  function setDensity(fraction) {
    const f = THREE.MathUtils.clamp(fraction, 0.1, 1);   // capped at the quality budget
    for (const s of sectors) s.mesh.count = Math.max(1, Math.round(s.total * f));
  }

  return { group, uniforms, setDensity };
}

function createGrassMaterial(uniforms) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform float uWind;
        uniform float uMotion;
        uniform float uHeight;
        attribute float aBend;   // per-instance curvature (0 = straight, 1 = strongly arched)`)
      .replace('#include <project_vertex>', /* glsl */ `
        float h = position.y;                 // 0 at the root, 1 at the tip (blade-local)
        // Roots stay planted, tips move most; taller blades (longer instance Y axis) sway further.
        float bladeHeight = length(instanceMatrix[1].xyz) * uHeight;
        float bendWeight = h * h * clamp(bladeHeight / 0.3, 0.6, 2.4);

        // Per-blade resting curve: no two silhouettes are the same.
        vec3 blade = transformed;
        blade.y *= uHeight;                   // global height control (blade-local, roots stay put)
        blade.z += aBend * 0.45 * h * h;      // blade-local space: scaled by the instance afterwards
        blade.y -= aBend * 0.12 * h * h;

        vec4 mvPosition = instanceMatrix * vec4(blade, 1.0);   // blade → world (model matrix is identity)
        vec2 w = mvPosition.xz;

        // Layered waves rolling across the field + slow gusts.
        float wave = sin(w.x * 0.45 + uTime * 1.4) * 0.5
                   + sin(w.x * 1.1 + w.y * 0.7 + uTime * 2.3 + aBend * 2.0) * 0.25
                   + sin(w.y * 2.3 - uTime * 3.7) * 0.08;
        float gust = smoothstep(-0.3, 1.0, sin(w.x * 0.18 + w.y * 0.12 - uTime * 0.7));
        float bend = (wave * 0.5 + gust * 0.6) * uMotion + uWind * 0.8;

        mvPosition.x += bend * 0.16 * bendWeight;
        mvPosition.z += sin(uTime * 1.9 + w.x * 3.0 + aBend * 4.0) * 0.025 * uMotion * bendWeight;
        mvPosition.y -= abs(bend) * 0.03 * bendWeight;            // bending shortens the blade

        mvPosition = viewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
  };
  return material;
}

/** A tapered blade, 1 unit tall, with a slight built-in curve. Scaled per instance. */
function createBladeGeometry(segments) {
  const positions = [];
  const colors = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const v = i / segments;
    const halfWidth = 0.5 * (1 - Math.pow(v, 1.3));
    const curve = v * v * 0.12;                 // base lean; aBend adds the rest per blade
    const shade = 0.3 + 0.7 * v;                // darker at the root (ambient occlusion)
    positions.push(-halfWidth, v, curve, halfWidth, v, curve);
    colors.push(shade, shade, shade, shade, shade, shade);
    // Normals point up: the whole field shades like a soft surface instead of
    // thin cards that go black when seen from the side.
    normals.push(0, 1, 0, 0, 1, 0);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

function createSectorMesh(baseGeometry, material, blades, receiveShadow) {
  const geometry = baseGeometry.clone();
  const bend = new Float32Array(blades.length);
  const mesh = new THREE.InstancedMesh(geometry, material, blades.length);

  blades.forEach((b, i) => {
    mesh.setMatrixAt(i, b.matrix);
    mesh.setColorAt(i, b.color);
    bend[i] = b.bend;
  });
  geometry.setAttribute('aBend', new THREE.InstancedBufferAttribute(bend, 1));

  mesh.receiveShadow = receiveShadow;
  // Draw grass before the terrain: blades fill the depth buffer first, so the
  // terrain's (costly) shading is skipped wherever grass covers it (early-z).
  mesh.renderOrder = -2;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();   // tight sphere around this sector only → frustum culling works
  return mesh;
}

/**
 * Natural placement:
 *   - ~60% of blades grow in clumps (gaussian spread around clump centres)
 *   - the rest fill in uniformly, so there are no bald gaps between clumps
 *   - a gentle noise field varies density and height (never drops below 70%)
 *   - the ground map decides the grass TYPE under each blade (and thins it
 *     out on bare soil), so the meadow follows the ground's patterns
 */
function scatter(count, name, level, perlin, groundMap) {
  const { smoothstep, lerp } = THREE.MathUtils;
  const { inner, outer, widthScale } = level;
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();

  /** Weighted pick of a grass type from the ground weights; null = no blade here. */
  const pickType = (x, z) => {
    const w = groundMap.sample(x, z).map((weight, i) => weight * GRASS_TYPES[i].density);
    const total = w[0] + w[1] + w[2] + w[3];
    if (Math.random() > total) return null;               // e.g. bare soil: most blades rejected
    let roll = Math.random() * total;
    for (let i = 0; i < 4; i++) if ((roll -= w[i]) <= 0) return GRASS_TYPES[i];
    return GRASS_TYPES[0];
  };

  // Uniform point in the level's ring (sqrt → even spread over the area).
  const randomInRing = () => {
    const r = Math.sqrt(lerp(inner * inner, outer * outer, Math.random()));
    const a = Math.random() * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const gaussian = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.8;

  const clumps = Array.from({ length: Math.ceil(count / 35) }, randomInRing);
  const blades = [];
  let attempts = 0;

  while (blades.length < count && attempts < count * 6) {
    attempts++;
    let x;
    let z;
    if (Math.random() < 0.6) {
      const [cx, cz] = clumps[Math.floor(Math.random() * clumps.length)];
      x = cx + gaussian() * 0.22;
      z = cz + gaussian() * 0.22;
    } else {
      [x, z] = randomInRing();
    }

    const r = Math.hypot(x, z);
    const band = name === 'near' ? 1 - smoothstep(r, BLEND[0], BLEND[1]) : smoothstep(r, BLEND[0], BLEND[1]);
    // Burnt clearing around the fire: noisy radius + wide fade → an irregular, trampled edge.
    const ragged = r + perlin.noise(x * 1.3, 7.7, z * 1.3) * 0.55;
    const clearing = smoothstep(ragged, 0.9, 2.5) ** 1.5;
    const patch = perlin.noise(x * 0.35, 1.3, z * 0.35) * 0.5 + 0.5;       // gentle density/height field
    if (r < inner || r > outer) continue;
    const strays = 0.08 * smoothstep(r, 1.0, 1.4);                         // a few short survivors inside
    if (Math.random() > band * Math.max(clearing, strays) * lerp(0.7, 1, patch)) continue;
    if (ROCK_LAYOUT.some((rock) => Math.hypot(x - rock.x, z - rock.z) < rock.size * 1.0)) continue;
    const type = pickType(x, z);
    if (!type) continue;

    position.set(x, heightAt(x, z) - 0.015, z);
    euler.set((Math.random() - 0.5) * 0.45, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.45);
    rotation.setFromEuler(euler);

    // Height classes: short tufts, medium grass, and tall stems, per grass type.
    // Tall grass also follows its own low-frequency noise field → it grows in
    // clusters, and is kept out of the clearing so it never hides the fire or rocks.
    const tallField = smoothstep(perlin.noise(x * 0.22, 4.2, z * 0.22), -0.05, 0.4) * smoothstep(r, 2.4, 4.0);
    const roll = Math.random();
    const pTall = type.tall > 0 ? type.tall + 0.5 * tallField : 0;
    const pShort = type.short * (1 - tallField);
    const [shortH, mediumH, tallH] = type.heights;
    let height;
    let widthBoost = 1;
    if (roll < pTall) {
      height = lerp(tallH[0], tallH[1], Math.random());
      widthBoost = 1.25;
    } else if (roll < pTall + pShort) {
      height = lerp(shortH[0], shortH[1], Math.random());
    } else {
      height = lerp(mediumH[0], mediumH[1], Math.random());
    }
    height *= lerp(0.85, 1.1, patch) * lerp(0.35, 1, clearing);
    const width = lerp(0.012, 0.026, Math.random()) * widthScale * widthBoost * type.width;
    scale.set(width, height, width);

    const palette = type.palette;
    const color = palette[Math.floor(Math.random() * palette.length)].clone();
    color.offsetHSL((Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.08);
    color.multiplyScalar(lerp(0.7, 1.05, Math.random()));
    if (height > 0.5) color.offsetHSL(0.015, -0.08, 0.02);   // tall stems: slightly drier, seed-head tint
    color.multiplyScalar(lerp(1, 0.7, smoothstep(r, 4, 13))); // distance falls into the dark background

    blades.push({
      x, z,
      matrix: new THREE.Matrix4().compose(position, rotation, scale),
      color,
      bend: Math.min(1, Math.random() ** 1.5 * type.droop),
    });
  }
  return blades;
}
