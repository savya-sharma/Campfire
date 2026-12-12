import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { heightAt } from './terrain.js';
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
    sink: 0.12,        // fraction of its height buried in the ground
    prepare: prepareScan,
  },
  simple: {
    urls: [`${BASE}a_simple_rock/scene.gltf`],
    width: 2.4,
    sink: 0.1,
    prepare: prepareSimple,
  },
};

/**
 * Returns the group right away; the models stream in and are added when ready.
 * `onLoad` runs once both are placed (main.js refreshes the static moon shadow).
 */
export function createRocks({ onLoad } = {}) {
  const group = new THREE.Group();
  const loader = new GLTFLoader();
  // three.js dropped spec-gloss materials; prepareSimple() rebuilds that material
  // itself, so tell the loader the extension is handled (no "unknown extension" warning).
  loader.register(() => ({ name: 'KHR_materials_pbrSpecularGlossiness' }));

  Promise.all(ROCK_LAYOUT.map(async (rock) => {
    const spec = MODELS[rock.model];
    const gltf = await loadFirst(loader, spec.urls);
    if (!gltf) return;
    await spec.prepare(gltf.scene);
    gltf.scene.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    const holder = place(gltf.scene, rock, spec);
    group.add(holder);
    // Heavy models (the 640k-triangle scan) would be re-drawn into every
    // shadow map face each frame. A low-poly convex hull casts their shadow instead.
    if (countTriangles(holder) > HEAVY_TRIANGLES) group.add(createShadowProxy(holder));
  })).then(() => onLoad?.());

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
 * Normalise any model and set it on the terrain:
 *   centre its footprint, put its base at y = 0, scale it to the layout size,
 *   then rest it on the LOWEST ground under its footprint and bury it a little,
 *   so it never floats on uneven sand.
 */
function place(model, rock, spec) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -box.min.y, -center.z);

  const scale = (rock.size * spec.width) / Math.max(size.x, size.z);
  const holder = new THREE.Group();
  holder.add(model);
  holder.scale.setScalar(scale);
  holder.rotation.y = rock.rotY;

  const radius = (Math.max(size.x, size.z) * scale) / 2;
  let ground = heightAt(rock.x, rock.z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ground = Math.min(ground, heightAt(rock.x + Math.cos(a) * radius * 0.8, rock.z + Math.sin(a) * radius * 0.8));
  }
  holder.position.set(rock.x, ground - size.y * scale * spec.sink, rock.z);
  return holder;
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
