/**
 * Rendering-quality configuration: ONE place for every performance budget.
 *
 * Four profiles (ultra → low). A profile never touches the composition, the
 * fire, the embers or the main subject's materials: it only scales the parts
 * whose cost grows with pixels or instance counts (render resolution, MSAA,
 * bloom buffer size, shadow maps, grass/firefly density, texture filtering).
 *
 *   maxDpr / minDpr   render pixel-ratio range (adaptive resolution moves inside it)
 *   msaa              multisample count of the scene target
 *   moonShadow        static moon shadow-map size (rendered once, so cheap)
 *   fireShadow        firelight cube-shadow size, 0 = off
 *   grass, fireflies  fraction of the built budget that is drawn
 *   bloomScale        bloom chain resolution relative to the render buffer
 *   anisotropy        texture anisotropic filtering (clamped to the GPU max)
 *   terrainSegments   terrain mesh resolution (start-up only)
 *
 * The camera framing lives in responsiveCamera.js; it is deliberately
 * independent of these profiles (a small screen is not a weak device).
 */
export const PROFILES = {
  ultra: {
    label: 'Ultra', maxDpr: 2, minDpr: 1.25, msaa: 4, moonShadow: 2048, fireShadow: 512,
    grass: 1, fireflies: 1, bloomScale: 0.6, anisotropy: 16, terrainSegments: 220,
  },
  high: {
    label: 'High', maxDpr: 2, minDpr: 1, msaa: 4, moonShadow: 2048, fireShadow: 512,
    grass: 1, fireflies: 1, bloomScale: 0.5, anisotropy: 8, terrainSegments: 220,
  },
  medium: {
    label: 'Medium', maxDpr: 1.5, minDpr: 1, msaa: 4, moonShadow: 1024, fireShadow: 256,
    grass: 0.6, fireflies: 0.75, bloomScale: 0.5, anisotropy: 4, terrainSegments: 180,
  },
  low: {
    label: 'Low', maxDpr: 1.25, minDpr: 0.75, msaa: 2, moonShadow: 1024, fireShadow: 0,
    grass: 0.42, fireflies: 0.55, bloomScale: 0.4, anisotropy: 2, terrainSegments: 140,
  },
};

/** Ordered best → worst (the adaptive system steps along this list). */
export const TIERS = ['ultra', 'high', 'medium', 'low'];

/**
 * What is allocated once at start-up. Profiles draw a fraction of it, so a
 * profile change never rebuilds geometry. The ember/spark counts are not here
 * on purpose: they are the subject and cost almost nothing.
 */
export const BUDGET = {
  grass: { near: 130000, far: 35000 },   // ≈ 780k + 140k triangles at 100 %
  fireflies: 150,
};

const dpr = () => window.devicePixelRatio || 1;

/**
 * Concrete render settings for a profile on this screen.
 * High-DPI screens already supersample, so MSAA is capped at 2× once the
 * render pixel ratio reaches 1.75 (4× there costs bandwidth for no visible gain).
 */
export function resolveProfile(tier) {
  const p = PROFILES[tier];
  const maxRatio = Math.min(dpr(), p.maxDpr);
  return {
    ...p,
    tier,
    maxRatio,
    minRatio: Math.min(maxRatio, Math.min(dpr(), p.minDpr)),
    samples: maxRatio >= 1.75 ? Math.min(p.msaa, 2) : p.msaa,
  };
}

/**
 * Initial profile from what the device actually reports, not from its
 * screen size: GPU name, CPU cores, memory and input type.
 * Returns a tier name; the adaptive system corrects a wrong guess at run time.
 */
export function detectTier(renderer) {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 8;              // Chromium only; undefined elsewhere
  const touch = window.matchMedia('(pointer: coarse)').matches;

  if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'low';

  // Desktop / laptop GPUs.
  if (/nvidia|geforce|quadro|rtx|gtx|radeon rx|radeon pro|apple m\d/.test(gpu)) return 'high';
  if (/intel.*(arc|iris xe)|radeon/.test(gpu) && !touch) return 'medium';
  if (/intel/.test(gpu) && !touch) return cores >= 8 ? 'medium' : 'low';

  // Phones and tablets.
  if (/adreno.*(7[3-9]\d|[89]\d\d)|mali-g7[1-9]\d|immortalis|xclipse/.test(gpu)) return memory >= 6 ? 'high' : 'medium';
  if (/adreno.*[56]\d\d|mali-g[5-7]\d|powervr/.test(gpu)) return 'low';
  // iOS/iPadOS report only "Apple GPU": recent ones are capable, older ones are not.
  if (/apple/.test(gpu)) return 'medium';

  return touch || cores <= 4 || memory <= 4 ? 'low' : 'medium';
}
