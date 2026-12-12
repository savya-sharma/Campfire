/**
 * One place for performance budgets. Phones / small screens get fewer grass
 * blades, smaller shadow maps, no firelight shadows and no MSAA.
 *
 * pixelRatio is the STARTING / maximum resolution; adaptive resolution
 * (adaptiveResolution.js) lowers it toward minPixelRatio when frames run slow.
 */
const isMobile = window.matchMedia('(pointer: coarse)').matches
  || Math.min(window.innerWidth, window.innerHeight) < 700;

const dpr = window.devicePixelRatio || 1;

export const QUALITY = isMobile
  ? {
    mobile: true,
    pixelRatio: Math.min(dpr, 1.5),
    minPixelRatio: Math.min(dpr, 0.75),
    grass: { near: 55000, far: 12000 },   // ~330k + 48k triangles
    fireflies: 80,
    terrainSegments: 140,
    moonShadowSize: 1024,
    fireShadows: false,
    msaa: 0,
  }
  : {
    mobile: false,
    pixelRatio: Math.min(dpr, 2),
    minPixelRatio: Math.min(dpr, 1),
    grass: { near: 130000, far: 35000 },  // ~780k + 140k triangles
    fireflies: 150,
    terrainSegments: 220,
    moonShadowSize: 2048,
    fireShadows: true,
    // High-DPI screens already supersample: 2× MSAA is enough there, and
    // 4× on a half-float target at 2× resolution costs a lot of bandwidth.
    msaa: dpr >= 1.5 ? 2 : 4,
  };
