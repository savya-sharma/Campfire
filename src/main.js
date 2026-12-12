import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { QUALITY } from './quality.js';
import { uniforms as fireUniforms } from './fire/fireMaterial.js';
import { createCampfire } from './fire/campfire.js';
import { createTerrain } from './environment/terrain.js';
import { createGrass } from './environment/grass.js';
import { createGroundMap } from './environment/groundMap.js';
import { createRocks } from './environment/rocks.js';
import { createFireflies } from './environment/fireflies.js';
import { createSky, createEnvironmentMap, HORIZON } from './environment/sky.js';
import { createLighting } from './lighting.js';
import { createPostProcessing } from './postprocessing.js';
import { createAdaptiveResolution } from './adaptiveResolution.js';
import { createAdvancedGui } from './ui/gui.js';
import { createControlPanel } from './ui/controlPanel.js';
import { createControlsConfig } from './ui/controlsConfig.js';
import { createAudioManager } from './audio/audioManager.js';
import { createAudioStatus } from './ui/audioStatus.js';

// Settings that are not fire-shader uniforms (those live in fireMaterial.js).
const settings = {
  // fire
  flameHeight: 1,
  emberDensity: 1,
  particleSize: 0.45,
  smoke: 0.04,           // starts very low: a barely-there wisp (slider goes up to 150%)
  // environment
  environment: true,     // master switch: fireflies, grass motion, ambient sound
  wind: 0.15,
  grassDensity: 1,       // fraction of the quality budget
  grassHeight: 1,
  grassMotion: 1,
  fireflyAmount: 1,      // fraction of the quality budget
  fireflies: 1,          // firefly brightness
  // light
  ambientLight: 1,
  firelight: 1,
  moonlight: 1,
  glow: 1,               // fire glow (bloom)
  moonGlow: 1,           // moon corona + haze (sky shader, independent of bloom)
  exposure: 1,
  // camera & time
  autoOrbit: true,
  timeSpeed: 1,
  // fire shader lab
  sheets: 4,
  segments: 24,
  wireframe: false,
  normals: false,
  axes: false,
  grid: false,
  geometryInfo: false,
  groundMap: false,      // debug: paint the ground map on the terrain (hides the grass)
  // performance
  adaptiveResolution: true,
};

// ------------------------------------------------------------ renderer
// The scene renders into the composer's own targets (with depth + MSAA), so the
// canvas itself needs no depth/stencil buffer: less memory and bandwidth.
const renderer = new THREE.WebGLRenderer({
  canvas: document.getElementById('webgl'),
  antialias: false,
  depth: false,
  stencil: false,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(QUALITY.pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = HORIZON;
scene.fog = new THREE.FogExp2(HORIZON, 0.05);           // atmospheric depth
scene.environment = createEnvironmentMap(renderer);      // faint navy fill + reflections
scene.environmentIntensity = 0.6;

// ------------------------------------------------------------ camera
const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(4.4, 2.5, 5.5);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.7, 0);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 3;
controls.maxDistance = 10;
controls.minPolarAngle = 0.6;      // never straight down…
controls.maxPolarAngle = 1.45;     // …and never under the ground
controls.autoRotateSpeed = 0.25;

// ------------------------------------------------------------ world
const sky = createSky();
// Ground map: a shader paints which ground/grass type grows where (lush,  dry,
// bare soil, moss). The terrain samples it per pixel, the grass per blade.
const groundMap = createGroundMap(renderer);
const terrain = createTerrain(QUALITY.terrainSegments, groundMap);  
const grass = createGrass(QUALITY.grass, groundMap);
// Rock models stream in; once placed, the static moon shadow is re-rendered to include them.
const rocks = createRocks({ onLoad: () => lighting.refreshShadows() });
const fireflies = createFireflies(QUALITY.fireflies);
const campfire = createCampfire(settings);
const lighting = createLighting(scene, QUALITY);
scene.add(sky.group, terrain.mesh, grass.group, rocks, campfire.group, fireflies.points);

// ------------------------------------------------------------ helpers  (fire shader lab)
const axes = new THREE.AxesHelper(1.5);
const grid = new THREE.GridHelper(8, 16, '#4a3f38', '#241e1a');
grid.position.y = 0.01;
scene.add(axes, grid, campfire.normalsHelper);

// ------------------------------------------------------------ post-processing
const post = createPostProcessing(renderer, scene, camera, QUALITY);

// ------------------------------------------------------------ adaptive resolution
// Lowers the render resolution when frames run slow, restores it when there is headroom.
const adaptive = createAdaptiveResolution({
  max: QUALITY.pixelRatio,
  min: QUALITY.minPixelRatio,
  apply: (ratio) => {
    renderer.setPixelRatio(ratio);
    post.setPixelRatio(ratio);
    resize();
  },
});

// ------------------------------------------------------------ info panel
const geoInfo = document.getElementById('geo-info');
function showAttributes() {
  const g = campfire.fire.geometry;
  const lines = Object.entries(g.attributes).map(([name, a]) => `${name.padEnd(9)} ${a.itemSize}  × ${a.count}`);
  lines.push(`index     ${g.index.count} (${g.index.count / 3} triangles)`);
  document.getElementById('attributes').textContent = lines.join('\n');
}

// ------------------------------------------------------------ GUI
/** Applies settings that change state, not per-frame animation. */
function applySettings() {
  campfire.wire.visible = settings.wireframe;
  campfire.normalsHelper.visible = settings.normals;
  axes.visible = settings.axes;
  grid.visible = settings.grid;
  geoInfo.hidden = !settings.geometryInfo;
  post.bloom.strength = 0.6 * settings.glow;
  sky.setMoonGlow(settings.moonGlow);
  renderer.toneMappingExposure = settings.exposure;
  controls.autoRotate = settings.autoOrbit;
  scene.environmentIntensity = 0.6 * settings.ambientLight;

  terrain.uniforms.uShowMap.value = settings.groundMap ? 1 : 0;
  grass.group.visible = !settings.groundMap;
  grass.setDensity(settings.grassDensity);
  grass.uniforms.uHeight.value = settings.grassHeight;
  fireflies.setAmount(settings.fireflyAmount);
  fireflies.uniforms.uBrightness.value = settings.fireflies;
  fireflies.points.visible = settings.environment && settings.fireflies > 0 && settings.fireflyAmount > 0;
  audio.setEnvironment(settings.environment);

  if (adaptive.enabled !== settings.adaptiveResolution) {
    adaptive.enabled = settings.adaptiveResolution;
    if (!adaptive.enabled) adaptive.reset();     // switched off → back to full resolution
  }
}

// ------------------------------------------------------------ audio (starts on first user gesture)
const audio = createAudioManager({ camera, scene });
const audioStatus = createAudioStatus(audio);

// Advanced drawer (lil-gui): camera/time + the fire shader lab.
const advanced = createAdvancedGui(settings, {
  onGeometry: () => { campfire.rebuild(settings); applySettings(); showAttributes(); },
  onChange: applySettings,
});

// Main control panel: every control is defined in controlsConfig.js.
const panel = createControlPanel({
  sections: createControlsConfig({
    settings,
    audio,
    actions: {
      apply: applySettings,
      embers: () => campfire.setEmberDensity(settings.emberDensity),
    },
  }),
  onReset: () => advanced.reset(),
  onToggleAdvanced: () => advanced.toggle(),
});
audio.onStatus(() => panel.refresh());

// Clean up UI + audio when the page goes away (and on Vite hot reloads).
const disposeUi = () => { panel.dispose(); audioStatus.dispose(); audio.dispose(); };
window.addEventListener('pagehide', disposeUi);
import.meta.hot?.dispose(disposeUi);
showAttributes();
applySettings();

// Stop the slow orbit while the user is dragging; it resumes when released.
controls.addEventListener('start', () => { controls.autoRotate = false; });
controls.addEventListener('end', () => { controls.autoRotate = settings.autoOrbit; });

// ------------------------------------------------------------ resize
function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.fov = camera.aspect < 1 ? 58 : 38;   // portrait screens: widen so both rocks stay in frame
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.setSize(window.innerWidth, window.innerHeight);
  campfire.smoke.uniforms.uScale.value = window.innerHeight * renderer.getPixelRatio() * 0.5;
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------ loop (delta time)
let time = 0;
let last = performance.now();

function tick(now) {
  adaptive.update(now - last, now);
  const dt = Math.min((now - last) / 1000, 0.1);   // clamp: no jump after a background tab
  last = now;
  time += dt * settings.timeSpeed;

  campfire.update(time, settings);
  lighting.update(time, campfire.state.flicker, settings, fireUniforms.uIntensity.value / 1.1);
  grass.uniforms.uTime.value = time;
  grass.uniforms.uWind.value = settings.wind;
  const grassMotion = settings.environment ? settings.grassMotion : 0;
  grass.uniforms.uMotion.value = grassMotion;
  sky.update(time);
  fireflies.uniforms.uTime.value = time;

  // The soundscape follows what you see: fire size/flicker, wind, grass motion.
  audio.update(time, {
    intensity: (fireUniforms.uIntensity.value / 1.1) * (0.6 + 0.4 * settings.flameHeight),
    flicker: campfire.state.flicker,
    wind: settings.wind,
    grassMotion,
  });

  controls.update(dt);
  post.render();
  requestAnimationFrame(tick);
}

// Compile every scene shader before the first frame (in parallel where the
// browser supports it) instead of stalling on the first rendered frames.
renderer.compileAsync(scene, camera)
  .catch(() => {})
  .finally(() => {
    last = performance.now();
    requestAnimationFrame(tick);
  });
