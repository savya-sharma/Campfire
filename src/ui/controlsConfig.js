import { uniforms as fire } from '../fire/fireMaterial.js';

/**
 * The single list of panel controls and the scene parameter each one drives.
 * UI components read/write through get/set only; the actual scene work is
 * done by the callbacks main.js passes in (`actions`).
 *
 * Ranges are capped so no control can push the scene past its quality budget.
 */
export function createControlsConfig({ settings, audio, actions }) {
  // Helpers: bind a slider/toggle to a settings key, a fire uniform, or the audio mix.
  const setting = (key, after = actions.apply) => ({
    get: () => settings[key],
    set: (v) => { settings[key] = v; after(); },
  });
  const uniform = (u) => ({ get: () => u.value, set: (v) => { u.value = v; } });
  const mix = (key) => ({
    get: () => audio.settings[key],
    set: (v) => { audio.settings[key] = v; audio.apply(); },
  });

  const pct = (v) => `${Math.round(v * 100)}%`;
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);

  return [
    {
      id: 'fire', title: 'Fire', icon: 'flame', open: true,
      controls: [
        { type: 'slider', id: 'intensity', label: 'Intensity', min: 0.2, max: 2.5, step: 0.01, ...uniform(fire.uIntensity),
          tip: 'Flame brightness. The firelight and crackle rate follow it.' },
        { type: 'slider', id: 'flameHeight', label: 'Flame height', min: 0.5, max: 1.6, step: 0.01, ...setting('flameHeight') },
        { type: 'slider', id: 'turbulence', label: 'Turbulence', min: 0, max: 2.5, step: 0.01, ...uniform(fire.uTurbulence),
          tip: 'How strongly noise warps and displaces the flame.' },
        { type: 'slider', id: 'embers', label: 'Embers & sparks', min: 0, max: 3, step: 0.05, format: pct,
          ...setting('emberDensity', actions.embers) },
        { type: 'slider', id: 'particleSize', label: 'Particle size', min: 0.2, max: 4, step: 0.01, ...setting('particleSize') },
        { type: 'slider', id: 'smoke', label: 'Smoke', min: 0, max: 1.5, step: 0.01, format: pct, ...setting('smoke') },
      ],
    },
    {
      id: 'environment', title: 'Environment', icon: 'leaf',
      controls: [
        { type: 'toggle', id: 'environment', label: 'Environment life', ...setting('environment'),
          tip: 'Fireflies, moving grass and ambient sound together. Fire stays on.' },
        { type: 'slider', id: 'wind', label: 'Wind', min: -1.5, max: 1.5, step: 0.01, format: signed, ...setting('wind'),
          tip: 'Strength and direction. Bends flames, smoke, sparks and grass.' },
        { type: 'slider', id: 'grassDensity', label: 'Grass density', min: 0.1, max: 1, step: 0.01, format: pct, ...setting('grassDensity') },
        { type: 'slider', id: 'grassHeight', label: 'Grass height', min: 0.5, max: 1.6, step: 0.01, format: pct, ...setting('grassHeight') },
        { type: 'slider', id: 'grassMotion', label: 'Grass movement', min: 0, max: 2.5, step: 0.01, ...setting('grassMotion') },
        { type: 'slider', id: 'fireflyAmount', label: 'Fireflies', min: 0, max: 1, step: 0.01, format: pct, ...setting('fireflyAmount') },
        { type: 'slider', id: 'fireflies', label: 'Firefly glow', min: 0, max: 2, step: 0.01, ...setting('fireflies') },
      ],
    },
    {
      id: 'lighting', title: 'Lighting', icon: 'moon',
      controls: [
        { type: 'slider', id: 'ambientLight', label: 'Ambient', min: 0, max: 2.5, step: 0.01, ...setting('ambientLight'),
          tip: 'Soft navy sky fill and environment reflections.' },
        { type: 'slider', id: 'moonlight', label: 'Moonlight', min: 0, max: 2.5, step: 0.01, ...setting('moonlight') },
        { type: 'slider', id: 'firelight', label: 'Firelight', min: 0, max: 2.5, step: 0.01, ...setting('firelight'),
          tip: 'Warm light the fire casts on grass, rocks and ground.' },
        { type: 'slider', id: 'glow', label: 'Fire glow', min: 0, max: 2, step: 0.01, ...setting('glow'),
          tip: 'Bloom around the hottest parts of the flame, embers and sparks.' },
        { type: 'slider', id: 'moonGlow', label: 'Moon glow', min: 0, max: 2.5, step: 0.01, ...setting('moonGlow'),
          tip: 'Corona and haze around the moon.' },
        { type: 'slider', id: 'exposure', label: 'Exposure', min: 0.3, max: 2, step: 0.01, ...setting('exposure') },
      ],
    },
    {
      id: 'audio', title: 'Audio', icon: 'sound',
      controls: [
        { type: 'toggle', id: 'muted', label: 'Mute', ...mix('muted') },
        { type: 'slider', id: 'master', label: 'Master', min: 0, max: 1, step: 0.01, format: pct, ...mix('master') },
        { type: 'slider', id: 'fireVol', label: 'Fire', min: 0, max: 1.5, step: 0.01, format: pct, ...mix('fire') },
        { type: 'slider', id: 'windGrass', label: 'Wind & grass', min: 0, max: 1.5, step: 0.01, format: pct, ...mix('windGrass') },
        { type: 'slider', id: 'insects', label: 'Night insects', min: 0, max: 1.5, step: 0.01, format: pct, ...mix('insects') },
        { type: 'slider', id: 'ambience', label: 'Ambience', min: 0, max: 1.5, step: 0.01, format: pct, ...mix('ambient'),
          tip: 'Overall level of wind, grass and insects together.' },
        { type: 'toggle', id: 'ambientOn', label: 'Ambient sounds', ...mix('ambientOn') },
      ],
    },
  ];
}
