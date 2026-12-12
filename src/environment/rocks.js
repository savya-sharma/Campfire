import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { surfaceHeightAt } from './terrain.js';
import { SHADOW_ONLY_LAYER } from '../lighting.js';

/**
 * The two rocks beside the fire: real models from public/rocks/.
 *   "Rock Stone 07 .::RAWscan::." by Andrea Spognetta (Spogna), CC BY-NC 4.0
 *   "A Simple Rock" by Ozonek, CC BY 4.0
 * (credited in index.html as the licences require).
 *
 * grass.js reads ROCK_LAYOUT too, so no grass grows through them.
 * `size` sets the footprint: width = size × the model's `width` factor.
 */
export const ROCK_LAYOUT = [
  { x: 1.3, z: 0.5, size: 0.3, rotY: 0.4, model: 'scan' },
  { x: -1.0, z: 0.95, size: 0.21, rotY: 2.2, model: 'simple' },
];

const BASE = `${import.meta.env.BASE_URL}rocks/`;
const MAX_TEXTURE = 1024;   // textures are shrunk to this before they reach the GPU

const MODELS = {
  scan: {
    // An optimized copy is used automatically if present, else the original scan.
    urls: [`${BASE}rock2/rock2-web.glb`, `${BASE}rock2/scene.gltf`],
    width: 2.3,
    prepare: prepareScan,
  },
  simple: {
    urls: [`${BASE}a_simple_rock/scene.gltf`],
    width: 2.4,
    prepare: prepareSimple,
  },
};

/**
 * Returns the group right away; the models stream in and are added when ready.
 * `onLoad(contacts)` runs once both are placed, with each rock's ground-contact
 * ellipse (main.js passes them to the terrain for contact shadows and
 * refreshes the static moon shadow).
 *
 * `lite` (low-end devices): the photogrammetry scan is a ~54 MB download whose
 * 8K textures need ~0.5 GB of memory to decode before they are shrunk, enough
 * to crash a low-memory phone browser. There, its spot gets the light model
 * (1K textures, 500 triangles) instead, so the composition stays the same.
 */
export function createRocks({ onLoad, lite = false } = {}) {
  const group = new THREE.Group();
  const loader = new GLTFLoader();
  // three.js dropped spec-gloss materials; prepareSimple() rebuilds that material
  // itself, so tell the loader the extension is handled (no "unknown extension" warning).
  loader.register(() => ({ name: 'KHR_materials_pbrSpecularGlossiness' }));

  Promise.all(ROCK_LAYOUT.map(async (rock) => {
    const spec = MODELS[lite ? 'simple' : rock.model];
    const gltf = await loadFirst(loader, spec.urls);
    if (!gltf) return null;
    await spec.prepare(gltf.scene);
    gltf.scene.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    const { holder, contact } = place(gltf.scene, rock, spec);
    group.add(holder);
    // Heavy models (the 640k-triangle scan) would be re-drawn into every
    // shadow map face each frame. A low-poly convex hull casts their shadow instead.
    if (countTriangles(holder) > HEAVY_TRIANGLES) group.add(createShadowProxy(holder));
    return contact;
  }))
    .catch((error) => { console.error('Rocks failed to load', error); return []; })
    .then((contacts) => onLoad?.(contacts.filter(Boolean)));

  return group;
}

const HEAVY_TRIANGLES = 20000;

function countTriangles(root) {
  let triangles = 0;
  root.traverse((o) => {
    if (o.isMesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
  });
  return triangles;
}

/**
 * Shadow stand-in: the convex hull of ~2k sampled vertices (a few hundred
 * triangles). It lives on SHADOW_ONLY_LAYER, so only the shadow cameras draw
 * it; the real model keeps receiving shadows but no longer casts them.
 */
function createShadowProxy(holder) {
  holder.updateMatrixWorld(true);
  const points = [];
  const v = new THREE.Vector3();
  holder.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 400));
    for (let i = 0; i < pos.count; i += step) points.push(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).clone());
  });
  const proxy = new THREE.Mesh(new ConvexGeometry(points), new THREE.MeshBasicMaterial());
  proxy.castShadow = true;
  proxy.layers.set(SHADOW_ONLY_LAYER);
  return proxy;
}

/** Try each URL in turn (e.g. optimized copy first, original second). */
async function loadFirst(loader, urls) {
  for (const url of urls) {
    try {
      return await loader.loadAsync(url);
    } catch {
      // not there / not a model: try the next one
    }
  }
  console.warn(`[rocks] could not load ${urls.at(-1)}`);
  return null;
}

/**
 * Normalise any model and set it INTO the terrain:
 *   centre its footprint, scale it to the layout size, rotate it, then lower it
 *   against the RENDERED ground surface under every vertex (not its bounding
 *   box: a rotated child's box is larger than the rock and left it floating).
 *
 * Grounding rule: split the rock into 16 slices around its centre. In each
 * slice find the OUTER band (vertices within 85 % of that slice's widest
 * reach) and its lowest point. Real rocks are rounded underneath: if only
 * their lowest point touched the sand you would see under the bulge and the
 * rock would look like it hovers. Burying the outer band means the sand meets
 * the rock at its full width, like a stone that has settled in. The rock goes
 * down until 70 % of the slices are `BURY` below the sand (an odd lip should
 * not drag the whole rock under), and the total sink is capped.
 *
 * Returns the holder and the contact ellipse where rock meets ground.
 */
const SECTORS = 16;
const BURY = 0.02;             // m: the base edge sits this far under the sand
const OUTER_BAND = 0.85;       // fraction of a slice's widest reach that counts as its edge
const MAX_SINK = 0.3;          // never bury more than this fraction of the height

function place(model, rock, spec) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);   // precise: real vertices
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -box.min.y, -center.z);

  const scale = (rock.size * spec.width) / Math.max(size.x, size.z);
  const holder = new THREE.Group();
  holder.add(model);
  holder.scale.setScalar(scale);
  holder.rotation.y = rock.rotY;
  holder.position.set(rock.x, 0, rock.z);
  holder.updateMatrixWorld(true);

  // World-space vertices (sampled), with their height above the ground below them.
  const points = sampleVertices(holder, 40000).map((p) => ({
    x: p.x, z: p.z, d: p.y - surfaceHeightAt(p.x, p.z),
    angle: Math.atan2(p.z - rock.z, p.x - rock.x),
    radius: Math.hypot(p.x - rock.x, p.z - rock.z),
  }));

  const sector = (a) => Math.min(SECTORS - 1, Math.floor(((a + Math.PI) / (Math.PI * 2)) * SECTORS));
  const reach = new Array(SECTORS).fill(0);
  for (const p of points) reach[sector(p.angle)] = Math.max(reach[sector(p.angle)], p.radius);
  const edgeLow = new Array(SECTORS).fill(Infinity);
  for (const p of points) {
    const s = sector(p.angle);
    if (p.radius >= reach[s] * OUTER_BAND) edgeLow[s] = Math.min(edgeLow[s], p.d);
  }
  const filled = edgeLow.filter(Number.isFinite).sort((a, b) => a - b);
  const reference = filled[Math.floor((filled.length - 1) * 0.7)];
  let minimum = Infinity;
  for (const p of points) minimum = Math.min(minimum, p.d);
  const height = size.y * scale;
  // Lower by (reference + BURY), but keep the deepest point within MAX_SINK.
  const drop = Math.min(reference + BURY, minimum + height * MAX_SINK);
  holder.position.y = -drop;
  holder.updateMatrixWorld(true);

  return { holder, contact: contactEllipse(points.map((p) => ({ ...p, d: p.d - drop })), rock, sector) };
}

function sampleVertices(root, max) {
  const meshes = [];
  let total = 0;
  root.traverse((o) => { if (o.isMesh) { meshes.push(o); total += o.geometry.attributes.position.count; } });
  const step = Math.max(1, Math.floor(total / max));
  const out = [];
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += step) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  }
  return out;
}

/**
 * Where the rock meets the sand: per slice, the outermost vertex near ground
 * level; an ellipse is fitted to those (principal axes of their spread).
 * Shape: { x, z, cos, sin, rx, rz } in metres.
 */
function contactEllipse(points, rock, sector) {
  const edge = new Array(SECTORS).fill(null);
  for (const p of points) {
    if (p.d > 0.03) continue;                       // only near / below the ground line
    const s = sector(p.angle);
    if (!edge[s] || p.radius > edge[s].radius) edge[s] = p;
  }
  const ring = edge.filter(Boolean);
  if (ring.length < 3) return null;
  const cx = ring.reduce((a, p) => a + p.x, 0) / ring.length;
  const cz = ring.reduce((a, p) => a + p.z, 0) / ring.length;
  let sxx = 0; let szz = 0; let sxz = 0;
  for (const p of ring) { sxx += (p.x - cx) ** 2; szz += (p.z - cz) ** 2; sxz += (p.x - cx) * (p.z - cz); }
  const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz);   // major axis direction
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  let rx = 0; let rz = 0;
  for (const p of ring) {
    const dx = p.x - cx; const dz = p.z - cz;
    rx = Math.max(rx, Math.abs(dx * cos + dz * sin));
    rz = Math.max(rz, Math.abs(-dx * sin + dz * cos));
  }
  // The fitted extents are a box's half-sizes; an ellipse with those radii
  // would cut the corners of a squarish footprint, so it is widened a little.
  return { x: cx, z: cz, cos, sin, rx: Math.max(rx * 1.12, 0.05), rz: Math.max(rz * 1.12, 0.05) };
}

/** Photogrammetry scan: fix the export's zero roughness and shrink its 8K textures. */
async function prepareScan(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    m.roughness = 1;      // the file says 0 (mirror-like); let the roughness texture decide
    m.metalness = 0;
    m.side = THREE.FrontSide;
    [m.map, m.roughnessMap, m.metalnessMap, m.aoMap].forEach((t) => shrinkTexture(t));
  });
}

/**
 * Low-poly rock: its material uses KHR_materials_pbrSpecularGlossiness, which
 * three.js no longer supports, so only the normal map arrives. Rebuild it:
 * diffuse → map, glossiness → roughness (inverted in the shader).
 */
async function prepareSimple(root) {
  const textures = new THREE.TextureLoader();
  const load = (file, srgb) => textures.loadAsync(`${BASE}a_simple_rock/textures/${file}`).then((t) => {
    t.flipY = false;                                  // glTF UV convention
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  const [diffuse, gloss] = await Promise.all([
    load('Material_diffuse.png', true),
    load('Material_specularGlossiness.png', false),
  ]);

  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    m.map = diffuse;
    m.roughnessMap = gloss;
    m.roughness = 1;
    m.metalness = 0;
    m.side = THREE.FrontSide;
    // Glossiness is the opposite of roughness (file's glossinessFactor = 0.39).
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'roughnessFactor *= texelRoughness.g;',
        'roughnessFactor *= 1.0 - texelRoughness.g * 0.39;',
      );
    };
    m.needsUpdate = true;
  });
}

/** Downscale a texture's image on a canvas before its first GPU upload. */
function shrinkTexture(texture) {
  const image = texture?.image;
  if (!image || texture.userData.shrunk) return;
  texture.userData.shrunk = true;              // shared textures (ORM) are shrunk once
  const longest = Math.max(image.width, image.height);
  if (longest <= MAX_TEXTURE) return;

  const k = MAX_TEXTURE / longest;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * k);
  canvas.height = Math.round(image.height * k);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close?.();                             // free the full-size ImageBitmap
  texture.image = canvas;
  texture.needsUpdate = true;
}
