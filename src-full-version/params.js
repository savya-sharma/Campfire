/**
 * Every tweakable value in the lab. Keys that match a uniform name
 * (`foo` → `uFoo`) are synced to the shaders automatically in main.js.
 */
export const DEFAULTS = {
  // geometry (rebuilds the BufferGeometry)
  shape: 'star',
  sheets: 4,
  segX: 24,
  segY: 48,
  width: 1.2,
  height: 2.0,
  billboard: false,

  // vertex shader
  taper: 0.35,
  sway: 0.12,
  swaySpeed: 2.0,
  displace: 0.08,
  dispFreq: 2.5,
  jitter: 0.0,

  // UV playground
  uvMode: 0,
  uvScaleX: 3,
  uvScaleY: 2,
  uvOffsetX: 0,
  uvOffsetY: 0,
  scrollSpeed: 1.2,
  twist: 0.0,
  rippleAmp: 0.03,
  rippleFreq: 10.0,
  rippleSpeed: 6.0,
  noiseSpace: 0,

  // noise
  baseNoise: 2,
  fractal: 1,
  octaves: 4,
  lacunarity: 2.0,
  gain: 0.5,
  evolve: 0.4,
  warp: 0.35,
  invert: false,

  // flame shape + colour
  useShape: true,
  baseWidth: 0.42,
  shapePower: 0.8,
  shapeNoise: 0.35,
  falloff: 1.1,
  noiseAmount: 0.85,
  intensity: 1.1,
  threshold: 0.12,
  softness: 0.35,
  color0: '#3a0500',
  color1: '#d42a00',
  color2: '#ff9a1f',
  color3: '#fff4c2',
  brightness: 1.0,
  blending: 'additive',

  // embers
  embers: true,
  emberCount: 300,
  emberSpeed: 1.0,
  emberHeight: 2.6,
  emberSpread: 0.35,
  emberSize: 6.0,
  emberHot: '#fff0a0',
  emberCold: '#ff3a00',

  // light
  light: true,
  lightIntensity: 6,

  // time
  timeScale: 1,
  paused: false,

  // debug / helpers
  view: 0,
  axes: true,
  grid: true,
  ground: true,
  wireframe: false,
  vertices: false,
  pointSize: 4,
  normals: false,
  bbox: false,
  lightHelper: false,
  helperColor: '#5ad1ff',
};

/** Each preset starts from DEFAULTS, then overrides a few keys. */
export const PRESETS = {
  Campfire: {},

  Torch: {
    shape: 'plane',
    billboard: true,
    width: 1.0,
    height: 1.8,
    uvScaleX: 4,
    uvScaleY: 3,
    scrollSpeed: 1.8,
    baseWidth: 0.32,
    falloff: 0.8,
    emberCount: 120,
    emberSpread: 0.2,
  },

  'Blue gas burner': {
    shape: 'cylinder',
    useShape: false,
    noiseSpace: 1,
    height: 1.0,
    taper: 0.6,
    sway: 0.02,
    displace: 0.02,
    fractal: 0,
    scrollSpeed: 3.0,
    uvScaleX: 6,
    uvScaleY: 4,
    warp: 0.1,
    falloff: 0.6,
    intensity: 1.6,
    color0: '#000a3a',
    color1: '#0a3cff',
    color2: '#3fa8ff',
    color3: '#e8f6ff',
    embers: false,
  },

  'Green spirit': {
    baseNoise: 1,
    fractal: 2,
    octaves: 5,
    uvMode: 1,
    twist: 2.5,
    rippleAmp: 0.06,
    color0: '#001a08',
    color1: '#0a8f3a',
    color2: '#4dff7a',
    color3: '#eaffd0',
    emberHot: '#d6ffb0',
    emberCold: '#00ff60',
  },

  'Worley plasma': {
    shape: 'cylinder',
    useShape: false,
    noiseSpace: 1,
    baseNoise: 3,
    fractal: 1,
    octaves: 3,
    uvScaleX: 2.5,
    uvScaleY: 2.5,
    falloff: 1.4,
    warp: 0.6,
    color0: '#12002a',
    color1: '#7a1cff',
    color2: '#ff4fd8',
    color3: '#fff0ff',
    emberHot: '#ffd0ff',
    emberCold: '#8a00ff',
  },

  'Ridged inferno': {
    sheets: 6,
    baseNoise: 2,
    fractal: 3,
    octaves: 5,
    warp: 0.8,
    intensity: 1.7,
    baseWidth: 0.5,
    height: 2.4,
    emberCount: 700,
    emberHeight: 3.4,
  },

  'UV lesson': {
    shape: 'plane',
    segX: 12,
    segY: 24,
    view: 2,
    wireframe: true,
    embers: false,
    light: false,
    sway: 0,
    displace: 0,
  },
};

export const SHAPES = ['plane', 'cross', 'star', 'cylinder'];
export const UV_MODES = { Cartesian: 0, Mirrored: 1, Polar: 2 };
export const NOISE_SPACES = { 'UV space': 0, 'Object space': 1 };
export const BASE_NOISES = { Value: 0, Perlin: 1, Simplex: 2, Worley: 3, 'Sine (not noise)': 4 };
export const FRACTALS = { None: 0, fBm: 1, Turbulence: 2, Ridged: 3 };
