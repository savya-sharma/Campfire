import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Render → bloom → output (tone mapping + sRGB).
 * The scene renders into a half-float target, so the flame core, sparks and
 * moon can go above 1.0; only those HDR parts bloom into a soft glow.
 *
 * Performance: bloom is a wide blur, so its internal chain runs at half the
 * drawing-buffer resolution (≈ ¼ of the pixels): visually the same glow,
 * a fraction of the fill-rate cost (it was the single most expensive pass).
 */
const BLOOM_SCALE = 0.5;

export function createPostProcessing(renderer, scene, camera, quality) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: quality.msaa,   // MSAA inside the composer (lost otherwise)
  });

  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);

  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.6, 0.45, 1.0);
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (width, height) => bloomSetSize(
    Math.max(1, Math.round(width * BLOOM_SCALE)),
    Math.max(1, Math.round(height * BLOOM_SCALE)),
  );

  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  return {
    composer,
    bloom,
    setSize(width, height) { composer.setSize(width, height); },
    /** Used by adaptive resolution; resizes every pass target. */
    setPixelRatio(ratio) { composer.setPixelRatio(ratio); },
    render() { composer.render(); },
  };
}
