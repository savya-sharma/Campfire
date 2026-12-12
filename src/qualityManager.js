import { TIERS, resolveProfile } from './quality.js';

/**
 * Applies a quality profile (quality.js) to every system, live:
 *   adaptive resolution range, MSAA, bloom resolution, shadow maps,
 *   grass/firefly draw fractions, texture anisotropy.
 *
 * Mode 'auto': starts from the detected tier and lets adaptive resolution
 * step whole profiles gradually: down when the pixel ratio is already at the
 * profile's floor and frames are still slow; up (at most one profile above
 * the detected one) only after long, measurable headroom. A profile that was
 * just left for being too slow is not retried for a few minutes, so it never
 * oscillates. A named mode ('ultra' … 'low') pins the profile.
 */
const RETRY_TIER_MS = 180000;    // don't climb back into a tier that failed for 3 min

export function createQualityManager({ renderer, scene, adaptive, post, lighting, detectedTier, onChange }) {
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  let mode = 'auto';
  let tier = detectedTier;
  let profile = resolveProfile(tier);
  let failedTier = null;
  let failedUntil = 0;

  function apply({ keepRatio = false } = {}) {
    profile = resolveProfile(tier);
    adaptive.configure({ max: profile.maxRatio, min: profile.minRatio, keepRatio });
    post.setQuality(profile);
    lighting.setShadowQuality(profile);
    applyAnisotropy();
    adaptive.hold(2000);          // the change itself causes a hitch (re-allocations, recompiles)
    onChange?.(profile);
  }

  /** Anisotropic filtering on every mipmapped texture in the scene (rocks, terrain detail…). */
  function applyAnisotropy() {
    const value = Math.min(profile.anisotropy, maxAnisotropy);
    const seen = new Set();
    const visit = (texture) => {
      if (!texture?.isTexture || seen.has(texture) || texture.isRenderTargetTexture) return;
      seen.add(texture);
      if (texture.generateMipmaps === false || texture.anisotropy === value) return;
      texture.anisotropy = value;
      texture.needsUpdate = true;
    };
    scene.traverse((object) => {
      for (const material of [object.material].flat()) {
        if (!material) continue;
        Object.values(material).forEach(visit);
        if (material.uniforms) Object.values(material.uniforms).forEach((u) => visit(u?.value));
      }
    });
  }

  const index = (name) => TIERS.indexOf(name);

  return {
    get mode() { return mode; },
    get tier() { return tier; },
    get profile() { return profile; },

    /** 'auto' or a tier name. */
    setMode(next) {
      if (next === mode) return;
      mode = next;
      const wanted = mode === 'auto' ? detectedTier : mode;
      if (wanted !== tier) { tier = wanted; apply(); }
    },

    /** Re-apply filtering after new textures arrive (models finished loading). */
    refreshTextures: applyAnisotropy,

    /** Adaptive resolution: at the floor and still slow → one profile down. */
    stepDown() {
      if (mode !== 'auto' || index(tier) >= TIERS.length - 1) return;
      failedTier = tier;
      failedUntil = performance.now() + RETRY_TIER_MS;
      tier = TIERS[index(tier) + 1];
      apply({ keepRatio: true });
    },

    /** Adaptive resolution: long, measurable headroom → one profile up (bounded). */
    stepUp() {
      if (mode !== 'auto' || index(tier) === 0) return;
      const next = TIERS[index(tier) - 1];
      if (index(next) < index(detectedTier) - 1) return;                 // at most one above the detected tier
      if (next === failedTier && performance.now() < failedUntil) return;
      tier = next;
      apply();
    },

    apply,
  };
}
