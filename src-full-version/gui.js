import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { VIEW_MODES } from './fireMaterial.js';
import {
  PRESETS, SHAPES, UV_MODES, NOISE_SPACES, BASE_NOISES, FRACTALS,
} from './params.js';

/**
 * Builds the lil-gui panel.
 *   onChange()      any value changed → sync uniforms / helpers
 *   onGeometry()    a geometry value changed → rebuild the BufferGeometry
 *   onEmbers()      ember count changed → rebuild the particle buffers
 *   onPreset(name)  load a preset
 */
export function createGui(params, { onChange, onGeometry, onEmbers, onPreset }) {
  const gui = new GUI({ title: 'Fire Lab', width: 310 });
  gui.onChange(onChange);

  // ------------------------------------------------------------ presets
  const presetState = { preset: 'Campfire' };
  gui.add(presetState, 'preset', Object.keys(PRESETS)).name('★ Preset').onChange(onPreset);

  // ------------------------------------------------------------ debug
  const debug = gui.addFolder('Debug view & helpers');
  debug.add(params, 'view', VIEW_MODES).name('Shader view');
  debug.add(params, 'axes').name('AxesHelper');
  debug.add(params, 'grid').name('GridHelper');
  debug.add(params, 'ground').name('Ground plane');
  debug.add(params, 'wireframe').name('Wireframe (displaced)');
  debug.add(params, 'vertices').name('Vertex points');
  debug.add(params, 'pointSize', 1, 12, 1).name('Point size');
  debug.add(params, 'normals').name('VertexNormalsHelper');
  debug.add(params, 'bbox').name('BoxHelper');
  debug.add(params, 'lightHelper').name('PointLightHelper');
  debug.addColor(params, 'helperColor').name('Helper colour');

  // ------------------------------------------------------------ geometry
  const geo = gui.addFolder('BufferGeometry');
  geo.add(params, 'shape', SHAPES).name('Shape').onFinishChange(() => onGeometry({ shapeChanged: true }));
  const rebuild = () => onGeometry({});
  geo.add(params, 'sheets', 2, 12, 1).name('Sheets (star)').onFinishChange(rebuild);
  geo.add(params, 'segX', 1, 128, 1).name('Segments X').onFinishChange(rebuild);
  geo.add(params, 'segY', 1, 256, 1).name('Segments Y').onFinishChange(rebuild);
  geo.add(params, 'width', 0.2, 3, 0.01).name('Width').onFinishChange(rebuild);
  geo.add(params, 'height', 0.2, 4, 0.01).name('Height').onFinishChange(rebuild);
  geo.add(params, 'billboard').name('Billboard (face camera)');
  geo.close();

  // ------------------------------------------------------------ vertex
  const vert = gui.addFolder('Vertex shader');
  vert.add(params, 'taper', 0, 1, 0.01).name('Taper');
  vert.add(params, 'sway', 0, 0.6, 0.005).name('Sway');
  vert.add(params, 'swaySpeed', 0, 10, 0.1).name('Sway speed');
  vert.add(params, 'displace', 0, 0.5, 0.005).name('Noise displacement');
  vert.add(params, 'dispFreq', 0.1, 10, 0.1).name('Displacement freq');
  vert.add(params, 'jitter', 0, 0.3, 0.005).name('aRandom jitter');
  vert.close();

  // ------------------------------------------------------------ UV
  const uv = gui.addFolder('UV playground');
  uv.add(params, 'uvMode', UV_MODES).name('UV mode');
  uv.add(params, 'noiseSpace', NOISE_SPACES).name('Sample noise in');
  uv.add(params, 'uvScaleX', 0.1, 12, 0.1).name('Scale X');
  uv.add(params, 'uvScaleY', 0.1, 12, 0.1).name('Scale Y');
  uv.add(params, 'uvOffsetX', -5, 5, 0.01).name('Offset X');
  uv.add(params, 'uvOffsetY', -5, 5, 0.01).name('Offset Y');
  uv.add(params, 'scrollSpeed', -2, 6, 0.01).name('Scroll speed (up)');
  uv.add(params, 'twist', -8, 8, 0.01).name('Twist');
  uv.add(params, 'rippleAmp', 0, 0.3, 0.001).name('Ripple amplitude');
  uv.add(params, 'rippleFreq', 0, 40, 0.1).name('Ripple frequency');
  uv.add(params, 'rippleSpeed', 0, 20, 0.1).name('Ripple speed');

  // ------------------------------------------------------------ noise
  const noise = gui.addFolder('Noise');
  noise.add(params, 'baseNoise', BASE_NOISES).name('Base noise');
  noise.add(params, 'fractal', FRACTALS).name('Fractal');
  noise.add(params, 'octaves', 1, 8, 1).name('Octaves');
  noise.add(params, 'lacunarity', 1, 4, 0.01).name('Lacunarity (freq ×)');
  noise.add(params, 'gain', 0.1, 0.9, 0.01).name('Gain (amp ×)');
  noise.add(params, 'evolve', 0, 3, 0.01).name('Evolve speed');
  noise.add(params, 'warp', 0, 2, 0.01).name('Domain warp');
  noise.add(params, 'invert').name('Invert');

  // ------------------------------------------------------------ shape/colour
  const look = gui.addFolder('Flame shape & colour');
  look.add(params, 'useShape').name('Shape mask');
  look.add(params, 'baseWidth', 0.05, 0.5, 0.005).name('Base width');
  look.add(params, 'shapePower', 0.1, 4, 0.01).name('Narrowing power');
  look.add(params, 'shapeNoise', 0, 1.5, 0.01).name('Edge noise');
  look.add(params, 'falloff', 0, 4, 0.01).name('Vertical falloff');
  look.add(params, 'noiseAmount', 0, 1, 0.01).name('Noise amount');
  look.add(params, 'intensity', 0, 4, 0.01).name('Intensity');
  look.add(params, 'threshold', 0, 1, 0.005).name('Alpha threshold');
  look.add(params, 'softness', 0.001, 1, 0.005).name('Alpha softness');
  look.addColor(params, 'color0').name('Colour: smoke');
  look.addColor(params, 'color1').name('Colour: red');
  look.addColor(params, 'color2').name('Colour: orange');
  look.addColor(params, 'color3').name('Colour: core');
  look.add(params, 'brightness', 0, 4, 0.01).name('Brightness');
  look.add(params, 'blending', ['additive', 'normal']).name('Blending');
  look.close();

  // ------------------------------------------------------------ embers
  const emb = gui.addFolder('Embers (Points)');
  emb.add(params, 'embers').name('Show');
  emb.add(params, 'emberCount', 0, 5000, 10).name('Count').onFinishChange(onEmbers);
  emb.add(params, 'emberSpeed', 0, 4, 0.01).name('Speed');
  emb.add(params, 'emberHeight', 0.2, 6, 0.01).name('Rise height');
  emb.add(params, 'emberSpread', 0, 1.5, 0.01).name('Drift');
  emb.add(params, 'emberSize', 0.5, 20, 0.1).name('Size');
  emb.addColor(params, 'emberHot').name('Hot colour');
  emb.addColor(params, 'emberCold').name('Cool colour');
  emb.close();

  // ------------------------------------------------------------ scene
  const scene = gui.addFolder('Light & time');
  scene.add(params, 'light').name('Flickering light');
  scene.add(params, 'lightIntensity', 0, 20, 0.1).name('Light intensity');
  scene.add(params, 'timeScale', 0, 3, 0.01).name('Time scale');
  scene.add(params, 'paused').name('Pause');
  scene.close();

  return {
    gui,
    refresh() {
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    },
  };
}
