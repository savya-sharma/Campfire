import * as THREE from 'three';
import { NOISE_GLSL } from '../glsl/noise.js';

/**
 * Ground map ("splat map") — which kind of ground/grass grows where.
 *
 * A fragment shader paints the whole 48 × 48 m terrain into a small texture,
 * once at start-up. Each channel is the weight of one ground type (they sum
 * to 1):
 *
 *   R  lush meadow      green grass over dark soil (the default)
 *   G  dry grass        large golden drifts of tall, straw-coloured grass
 *   B  bare soil        a trampled ring around the fire + a worn footpath
 *                       + small bald patches: almost no grass
 *   A  moss & clover    low, dense, dark-green ground cover
 *
 * The same map is used twice:
 *   terrain.js  samples the texture per pixel → ground colour + roughness
 *   grass.js    samples the CPU copy (read back once) → blade type, colour,
 *               height and density
 * so the grass always matches the ground it stands on.
 */
export const GROUND_SIZE = 48;          // must match the terrain plane

const mapShader = {
  uniforms: { uSize: { value: GROUND_SIZE } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);   // full-screen quad, no camera needed
    }`,
  fragmentShader: /* glsl */ `
    uniform float uSize;
    varying vec2 vUv;
    ${NOISE_GLSL}

    // Simplex fBm, 0..1 (centred around 0.5). 'seed' picks an independent field.
    float fbm(vec2 p, float seed) { return fractalNoise(vec3(p, seed), 2, 1, 4, 2.0, 0.5); }

    void main() {
      vec2 p = (vUv - 0.5) * uSize;            // texel → world x / z (metres)
      float d = length(p);

      // Domain warp: bend the lookup point with another noise, so borders
      // between ground types flow organically instead of looking like blobs.
      vec2 q = p + 3.0 * (vec2(fbm(p * 0.06, 1.0), fbm(p * 0.06, 7.0)) - 0.5);

      // Large drifts of dry grass, smaller patches of moss.
      float dry  = smoothstep(0.50, 0.62, fbm(q * 0.14, 13.0));
      float moss = smoothstep(0.50, 0.60, fbm(q * 0.26, 29.0)) * (1.0 - dry);

      // Bare soil: small bald patches…
      float bald = smoothstep(0.60, 0.70, fbm(q * 0.30, 41.0)) * 0.8;
      // …a trampled ring where people sit around the fire (ragged edge)…
      float edge = (fbm(p * 0.9, 53.0) - 0.5) * 1.2;
      float ring = smoothstep(1.2, 1.8, d) * (1.0 - smoothstep(2.3, 3.3, d + edge)) * 0.85;
      // …and a worn footpath winding away from the fire into the meadow.
      vec2 dir = normalize(vec2(-0.8, -0.6));
      float along = dot(p, dir);
      float across = dot(p, vec2(-dir.y, dir.x)) - sin(along * 0.32) * 0.9 - (fbm(p * 0.5, 61.0) - 0.5) * 0.6;
      float path = (1.0 - smoothstep(0.22, 0.65, abs(across)))
                 * smoothstep(1.5, 2.5, along) * (1.0 - smoothstep(15.0, 21.0, along));
      float bare = max(max(bald, ring), path);

      // Normalised weights: R lush, G dry, B bare, A moss (sum = 1).
      float wDry  = dry  * (1.0 - bare);
      float wMoss = moss * (1.0 - bare);
      float wLush = max(0.0, 1.0 - wDry - wMoss - bare);
      gl_FragColor = vec4(wLush, wDry, bare, wMoss);
    }`,
};

/**
 * Renders the ground map with the GPU and keeps a CPU copy for placement.
 * @returns {{ texture: THREE.Texture, size: number, sample(x: number, z: number): number[], dispose(): void }}
 */
export function createGroundMap(renderer, resolution = 256) {
  const target = new THREE.WebGLRenderTarget(resolution, resolution, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
  });

  // Draw the shader once into the render target.
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial(mapShader));
  const camera = new THREE.Camera();
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, camera);
  renderer.setRenderTarget(previous);

  // Read it back once (synchronous, 256 KB): the grass scatter uses it on the CPU.
  const pixels = new Uint8Array(resolution * resolution * 4);
  renderer.readRenderTargetPixels(target, 0, 0, resolution, resolution, pixels);
  quad.geometry.dispose();
  quad.material.dispose();

  /** Bilinear lookup → [lush, dry, bare, moss] at world (x, z). Same mapping as the shader. */
  function sample(x, z) {
    const u = (x / GROUND_SIZE + 0.5) * resolution - 0.5;
    const v = (z / GROUND_SIZE + 0.5) * resolution - 0.5;
    const x0 = THREE.MathUtils.clamp(Math.floor(u), 0, resolution - 2);
    const y0 = THREE.MathUtils.clamp(Math.floor(v), 0, resolution - 2);
    const fx = THREE.MathUtils.clamp(u - x0, 0, 1);
    const fy = THREE.MathUtils.clamp(v - y0, 0, 1);
    const out = [0, 0, 0, 0];
    for (let c = 0; c < 4; c++) {
      const at = (xx, yy) => pixels[((y0 + yy) * resolution + (x0 + xx)) * 4 + c];
      const top = at(0, 0) * (1 - fx) + at(1, 0) * fx;
      const bottom = at(0, 1) * (1 - fx) + at(1, 1) * fx;
      out[c] = (top * (1 - fy) + bottom * fy) / 255;
    }
    const sum = out[0] + out[1] + out[2] + out[3] || 1;
    return out.map((w) => w / sum);
  }

  return {
    texture: target.texture,
    size: GROUND_SIZE,
    sample,
    dispose: () => target.dispose(),
  };
}
