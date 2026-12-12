import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VertexNormalsHelper } from 'three/addons/helpers/VertexNormalsHelper.js';
import Stats from 'three/addons/libs/stats.module.js';

import { buildFireGeometry } from './fireGeometry.js';
import { createFireUniforms, createFireMaterials, VIEW_MODES } from './fireMaterial.js';
import { createEmbers, createEmberUniforms } from './embers.js';
import { createGui } from './gui.js';
import { DEFAULTS, PRESETS } from './params.js';

// =================================================================== setup
const canvas = document.getElementById('webgl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const pixelRatio = Math.min(window.devicePixelRatio, 2);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor('#07060a');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.05, 100);
camera.position.set(2.6, 1.8, 3.6);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.9, 0);
controls.enableDamping = true;

const stats = new Stats();
stats.dom.style.cssText = 'position:fixed;bottom:12px;left:12px;';
document.body.appendChild(stats.dom);

const params = structuredClone(DEFAULTS);

// =================================================================== fire
const fireUniforms = createFireUniforms();
const materials = createFireMaterials(fireUniforms);

let geometry = buildFireGeometry(params);
const fire = new THREE.Mesh(geometry, materials.fire);
fire.frustumCulled = false; // the vertex shader moves vertices outside the bbox
scene.add(fire);

// Wireframe + vertex dots share the geometry AND the uniforms → they follow
// exactly the same vertex-shader displacement.
const wire = new THREE.Mesh(geometry, materials.wire);
wire.frustumCulled = false;
const vertexDots = new THREE.Points(geometry, materials.points);
vertexDots.frustumCulled = false;
scene.add(wire, vertexDots);

// =================================================================== embers
const emberUniforms = createEmberUniforms(pixelRatio);
const embers = createEmbers(emberUniforms);
embers.rebuild(params.emberCount, 0.3);
scene.add(embers.points);

// =================================================================== ground & light
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(4, 64),
  new THREE.MeshStandardMaterial({ color: '#1a1512', roughness: 0.9 }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// Logs at the base (plain three.js geometry, lit by the fire light).
const logs = new THREE.Group();
const logGeometry = new THREE.CylinderGeometry(0.06, 0.07, 0.9, 10);
const logMaterial = new THREE.MeshStandardMaterial({ color: '#2b1a10', roughness: 1 });
for (let i = 0; i < 3; i++) {
  const log = new THREE.Mesh(logGeometry, logMaterial);
  log.position.y = 0.06;
  log.rotation.set(0, (i / 3) * Math.PI, Math.PI / 2);
  logs.add(log);
}
scene.add(logs);

scene.add(new THREE.AmbientLight('#2a2a40', 0.4));
const fireLight = new THREE.PointLight('#ff8a2a', params.lightIntensity, 8, 1.5);
fireLight.position.set(0, 0.7, 0);
scene.add(fireLight);

// =================================================================== helpers
const axes = new THREE.AxesHelper(1.5);
const grid = new THREE.GridHelper(8, 16, '#4a3f38', '#241e1a');
grid.position.y = 0.002;
const lightHelper = new THREE.PointLightHelper(fireLight, 0.12);
const boxHelper = new THREE.BoxHelper(fire, '#ffe14a');
let normalsHelper = new VertexNormalsHelper(fire, 0.12, '#ff4fd8');
scene.add(axes, grid, lightHelper, boxHelper, normalsHelper);

// =================================================================== info panel
const geoSummary = document.getElementById('geo-summary');
const attrBody = document.querySelector('#attr-table tbody');
const viewLabel = document.getElementById('view-label');
const BUILT_IN = new Set(['position', 'normal', 'uv']);

function updateInfo() {
  const vertices = geometry.attributes.position.count;
  const triangles = geometry.index.count / 3;
  geoSummary.textContent = `${params.shape} · ${vertices.toLocaleString()} vertices · ${triangles.toLocaleString()} triangles`;
  attrBody.innerHTML = Object.entries(geometry.attributes)
    .map(([name, attr]) => {
      const cls = BUILT_IN.has(name) ? '' : ' class="custom"';
      return `<tr><td${cls}>${name}</td><td>${attr.itemSize}</td><td>${attr.count}</td></tr>`;
    })
    .join('') + `<tr><td>index</td><td>1</td><td>${geometry.index.count}</td></tr>`;
  const viewName = Object.keys(VIEW_MODES).find((k) => VIEW_MODES[k] === params.view);
  viewLabel.textContent = viewName;
}

// =================================================================== sync
const uniformName = (key) => `u${key[0].toUpperCase()}${key.slice(1)}`;

function syncUniforms(uniforms) {
  for (const [key, value] of Object.entries(params)) {
    const u = uniforms[uniformName(key)];
    if (!u) continue;
    if (u.value?.isColor) u.value.set(value);
    else u.value = value;
  }
}

function sync() {
  syncUniforms(fireUniforms);
  syncUniforms(emberUniforms);
  fireUniforms.uUvScale.value.set(params.uvScaleX, params.uvScaleY);
  fireUniforms.uUvOffset.value.set(params.uvOffsetX, params.uvOffsetY);

  // Debug views are opaque colours: draw them with normal blending + depth.
  const debugView = params.view !== 0;
  const blending = !debugView && params.blending === 'additive'
    ? THREE.AdditiveBlending
    : THREE.NormalBlending;
  const mat = materials.fire;
  if (mat.blending !== blending || mat.depthWrite !== debugView) {
    mat.blending = blending;
    mat.depthWrite = debugView;
    mat.needsUpdate = true;
  }

  fire.visible = true;
  wire.visible = params.wireframe;
  vertexDots.visible = params.vertices;
  embers.points.visible = params.embers;
  fireLight.visible = params.light;
  axes.visible = params.axes;
  grid.visible = params.grid;
  ground.visible = logs.visible = params.ground;
  normalsHelper.visible = params.normals;
  boxHelper.visible = params.bbox;
  lightHelper.visible = params.lightHelper && params.light;

  updateInfo();
}

function rebuildGeometry({ shapeChanged } = {}) {
  // A cylinder wraps uv.x around itself, so the side-to-side shape mask
  // makes no sense and UV-space noise would show a seam: switch both.
  if (shapeChanged) {
    const tube = params.shape === 'cylinder';
    params.useShape = !tube;
    params.noiseSpace = tube ? 1 : 0;
    ui.refresh();
  }

  const old = geometry;
  geometry = buildFireGeometry(params);
  fire.geometry = wire.geometry = vertexDots.geometry = geometry;
  old.dispose();

  scene.remove(normalsHelper);
  normalsHelper.dispose();
  normalsHelper = new VertexNormalsHelper(fire, 0.12, '#ff4fd8');
  scene.add(normalsHelper);
  boxHelper.update();
  sync();
}

function loadPreset(name) {
  const previous = { ...params };
  Object.assign(params, structuredClone(DEFAULTS), PRESETS[name]);
  ui.refresh();

  const geoKeys = ['shape', 'sheets', 'segX', 'segY', 'width', 'height'];
  if (geoKeys.some((k) => previous[k] !== params[k])) rebuildGeometry();
  if (previous.emberCount !== params.emberCount) embers.rebuild(params.emberCount, 0.3);
  sync();
}

const ui = createGui(params, {
  onChange: sync,
  onGeometry: rebuildGeometry,
  onEmbers: () => embers.rebuild(params.emberCount, 0.3),
  onPreset: loadPreset,
});

sync();

// Open a preset straight from the URL, e.g. ?preset=UV%20lesson
const urlPreset = new URLSearchParams(location.search).get('preset');
if (urlPreset && PRESETS[urlPreset]) {
  ui.gui.controllers.find((c) => c.property === 'preset')?.setValue(urlPreset);
}

// =================================================================== resize
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// =================================================================== loop
let time = 0;
let last = performance.now();

function tick() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!params.paused) time += dt * params.timeScale;

  fireUniforms.uTime.value = time;
  emberUniforms.uTime.value = time;

  // Light flicker: a few unrelated sines ≈ cheap 1D noise.
  const flicker = 0.8
    + 0.12 * Math.sin(time * 13.0)
    + 0.08 * Math.sin(time * 7.3 + 1.0)
    + 0.06 * Math.sin(time * 23.1 + 2.0);
  fireLight.intensity = params.lightIntensity * flicker;
  fireLight.color.set(params.color2);
  fireLight.position.x = 0.04 * Math.sin(time * 5.1);

  if (params.normals) normalsHelper.update();

  controls.update();
  renderer.render(scene, camera);
  stats.update();
  requestAnimationFrame(tick);
}
tick();
