import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { MOON_DIRECTION } from './environment/sky.js';

/**
 * Night lighting:
 *   hemisphere  faint navy sky / near-black ground fill
 *   moon        cool directional light with soft shadows
 *   fire        warm point light, physically based falloff (decay 2),
 *               flickering with the flame's own flicker signal
 *   coals       small warm fill low to the ground (no shadows)
 */
/**
 * Objects on this layer are seen ONLY by the shadow cameras, never by the main
 * camera: cheap stand-ins that cast shadows for heavy models (see rocks.js).
 */
export const SHADOW_ONLY_LAYER = 1;

export function createLighting(scene, quality) {
  const perlin = new ImprovedNoise();

  const hemi = new THREE.HemisphereLight('#1e3158', '#0a0806', 0.35);

  const moon = new THREE.DirectionalLight('#9bb2ff', 0.8);
  // The light comes from the moon's side of the sky, higher than the visible
  // disc so the terrain and grass actually catch it.
  moon.position.set(MOON_DIRECTION.x * 20, 14, MOON_DIRECTION.z * 20);
  moon.castShadow = true;
  moon.shadow.mapSize.setScalar(quality.moonShadowSize);
  Object.assign(moon.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 50 });
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.03;
  moon.shadow.radius = 4;
  // The moon and the shadow casters (rocks, logs) never move: render this
  // shadow map once instead of every frame. Only the firelight's updates.
  moon.shadow.autoUpdate = false;
  moon.shadow.needsUpdate = true;

  const fire = new THREE.PointLight('#ff8a35', 14, 16, 2);
  fire.position.set(0, 0.7, 0);
  fire.castShadow = quality.fireShadows;
  fire.shadow.mapSize.setScalar(512);
  fire.shadow.bias = -0.003;
  fire.shadow.radius = 3;
  fire.shadow.camera.near = 0.1;
  fire.shadow.camera.far = 16;
  // A point-light shadow is 6 renders (cube faces). The light only wanders a few
  // centimetres, so refreshing it every other frame is invisible and halves the cost.
  fire.shadow.autoUpdate = false;
  let shadowFrame = 0;

  moon.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);
  fire.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);

  const coals = new THREE.PointLight('#ff4a10', 3, 4, 2);
  coals.position.set(0, 0.2, 0);

  scene.add(hemi, moon, moon.target, fire, coals);

  return {
    fire,
    /** Re-render the static moon shadow once (e.g. after models finish loading). */
    refreshShadows() { moon.shadow.needsUpdate = true; },
    /** firelight follows flicker, fire intensity and flame height. */
    update(time, flicker, settings, fireIntensity) {
      const strength = flicker * fireIntensity * (0.6 + 0.4 * settings.flameHeight);
      fire.intensity = 14 * settings.firelight * strength;
      coals.intensity = 3 * settings.firelight * strength;

      // The flame's centre of light wanders → shadows and highlights move.
      fire.position.set(
        0.07 * perlin.noise(time * 2.1, 0.5, 0) + settings.wind * 0.15,
        0.62 + 0.25 * settings.flameHeight + 0.06 * perlin.noise(time * 3.3, 1.5, 0),
        0.07 * perlin.noise(time * 1.7, 2.5, 0),
      );

      if (fire.castShadow && shadowFrame++ % 2 === 0) fire.shadow.needsUpdate = true;

      moon.intensity = 0.8 * settings.moonlight;
      hemi.intensity = 0.35 * settings.ambientLight;   // sky fill, independent of the moon
    },
  };
}
