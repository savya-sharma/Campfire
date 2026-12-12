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
 * Performance: bloom is a wide blur, so its internal chain runs at a fraction
 * of the drawing-buffer resolution (0.5 → ≈ ¼ of the pixels): visually the
 * same glow, a fraction of the fill-rate cost. The scale and the MSAA sample
 * count come from the quality profile and can change at run time.
 * Every size is derived from the live drawing buffer: nothing assumes a
 * desktop resolution.
 */
export function createPostProcessing(renderer, scene, camera, { samples = 0, bloomScale = 0.5 } = {}) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples,   // MSAA inside the composer (lost otherwise)
  });

  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);

  let scale = bloomScale;
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.6, 0.45, 1.0);
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (width, height) => bloomSetSize(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale)),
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
    /** Quality profile: MSAA samples of the scene targets and the bloom resolution. */
    setQuality({ samples: nextSamples, bloomScale: nextScale }) {
      for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
        if (rt.samples !== nextSamples) { rt.samples = nextSamples; rt.dispose(); }   // re-allocated on next use
      }
      if (nextScale !== scale) {
        scale = nextScale;
        composer.setSize(window.innerWidth, window.innerHeight);   // re-runs the bloom size override
      }
    },
    render() { composer.render(); },
  };
}
