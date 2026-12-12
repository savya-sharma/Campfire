import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { uniforms as u, VIEWS, setView } from '../fire/fireMaterial.js';

/**
 * The "Advanced" drawer, opened with the settings button in the main panel
 * (controlPanel.js). It holds the technical controls:
 *   Camera & time     slow orbit, time speed
 *   Fire shader lab   the original experiment controls, bound straight to the
 *                     fire shader's uniforms
 *
 * `settings` holds the non-uniform values; main.js applies them in onChange.
 */
export function createAdvancedGui(settings, { onGeometry, onChange, qualityOptions, qualityStatus }) {
  const gui = new GUI({ title: 'Advanced' });
  gui.domElement.classList.add('glass', 'advanced');
  gui.onChange(onChange);
  gui.hide();

  // A uniform colour ↔ a hex string in the panel.
  const color = (folder, uniform, name) => folder
    .addColor({ hex: `#${uniform.value.getHexString()}` }, 'hex')
    .name(name)
    .onChange((hex) => uniform.value.set(hex));

  const view = gui.addFolder('Camera & time');
  view.add(settings, 'autoOrbit').name('Slow orbit');
  view.add(settings, 'timeSpeed', 0, 3, 0.01).name('Time speed (0 = pause)');

  // Quality: Auto follows the device and its frame rate; a named profile pins it.
  const perf = gui.addFolder('Performance');
  perf.add(settings, 'quality', qualityOptions).name('Quality');
  const status = { active: qualityStatus() };
  const statusCtrl = perf.add(status, 'active').name('Active').disable();
  perf.add(settings, 'adaptiveResolution').name('Adaptive resolution');

  const ground = gui.addFolder('Ground');
  ground.add(settings, 'groundMap').name('Show ground map');

  // ------------------------------------------------------------ fire shader lab
  const lab = gui.addFolder('Fire shader lab');

  const debug = lab.addFolder('Debug & helpers');
  debug.add(u.uView, 'value', VIEWS).name('Shader view').onChange(setView);
  debug.add(settings, 'wireframe').name('Wireframe');
  debug.add(settings, 'normals').name('Normals helper');
  debug.add(settings, 'axes').name('Axes helper');
  debug.add(settings, 'grid').name('Grid helper');
  debug.add(settings, 'geometryInfo').name('Geometry info panel');

  const geo = lab.addFolder('Geometry');
  geo.add(settings, 'sheets', 1, 8, 1).name('Sheets').onChange(onGeometry);
  geo.add(settings, 'segments', 1, 48, 1).name('Segments').onChange(onGeometry);

  const vertex = lab.addFolder('Vertex shader');
  vertex.add(u.uTaper, 'value', 0, 1, 0.01).name('Taper');
  vertex.add(u.uSway, 'value', 0, 0.5, 0.01).name('Sway');
  vertex.add(u.uDisplace, 'value', 0, 0.4, 0.01).name('Displacement');
  vertex.add(u.uJitter, 'value', 0, 0.3, 0.01).name('aRandom jitter');

  const uv = lab.addFolder('UV');
  uv.add(u.uUvMode, 'value', { Cartesian: 0, Mirrored: 1, Polar: 2 }).name('Mode');
  uv.add(u.uUvScale.value, 'x', 0.1, 10, 0.1).name('Scale X');
  uv.add(u.uUvScale.value, 'y', 0.1, 10, 0.1).name('Scale Y');
  uv.add(u.uScroll, 'value', -2, 5, 0.01).name('Scroll');
  uv.add(u.uTwist, 'value', -6, 6, 0.01).name('Twist');

  const noise = lab.addFolder('Noise');
  noise.add(u.uNoiseType, 'value', { Value: 0, Perlin: 1, Simplex: 2, Worley: 3 }).name('Type');
  noise.add(u.uFractal, 'value', { None: 0, fBm: 1, Turbulence: 2, Ridged: 3 }).name('Fractal');
  noise.add(u.uOctaves, 'value', 1, 8, 1).name('Octaves');
  noise.add(u.uLacunarity, 'value', 1, 4, 0.01).name('Lacunarity');
  noise.add(u.uGain, 'value', 0.1, 0.9, 0.01).name('Gain');
  noise.add(u.uEvolve, 'value', 0, 3, 0.01).name('Evolve');
  noise.add(u.uWarp, 'value', 0, 2, 0.01).name('Warp');

  const look = lab.addFolder('Flame look');
  look.add(u.uWidth, 'value', 0.05, 0.5, 0.01).name('Width');
  look.add(u.uFalloff, 'value', 0.1, 4, 0.01).name('Falloff');
  color(look, u.uColorDeep, 'Dark red');
  color(look, u.uColorLow, 'Orange');
  color(look, u.uColorMid, 'Yellow');
  color(look, u.uColorHigh, 'Hot core');

  [debug, geo, vertex, uv, noise, look].forEach((f) => f.close());

  return {
    gui,
    /** Show/hide the drawer; returns the new visibility. */
    toggle() {
      gui.show(gui._hidden);
      return !gui._hidden;
    },
    reset: () => gui.reset(),
    /** Show the profile / resolution actually in use. */
    refreshQuality() { status.active = qualityStatus(); statusCtrl.updateDisplay(); },
  };
}
