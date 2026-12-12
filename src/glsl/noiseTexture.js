import * as THREE from 'three';

/**
 * A small tileable value-noise texture: 4 independent noise fields, one per
 * RGBA channel, each with CELLS × CELLS lattice cells per tile.
 *
 * Why: per-pixel procedural noise (valueNoise = 8 hashes + interpolation) is
 * expensive on large surfaces like the terrain. One texture fetch is much
 * cheaper, and mipmaps filter the fine detail in the distance (no shimmering).
 *
 * GLSL usage: texture2D(tex, p / CELLS).r ≈ valueNoise(p) (lattice spacing 1),
 * repeating every CELLS units of p.
 */
export const NOISE_CELLS = 16;

export function createNoiseTexture(size = 256, cells = NOISE_CELLS) {
  const data = new Uint8Array(size * size * 4);
  const lattice = Array.from({ length: 4 }, () => Float32Array.from({ length: cells * cells }, Math.random));
  const fade = (t) => t * t * (3 - 2 * t);
  const at = (grid, x, y) => grid[((y % cells) * cells) + (x % cells)];   // wraps → seamless tile

  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells;
    const y0 = Math.floor(gy);
    const ty = fade(gy - y0);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const x0 = Math.floor(gx);
      const tx = fade(gx - x0);
      for (let c = 0; c < 4; c++) {
        const g = lattice[c];
        const top = at(g, x0, y0) * (1 - tx) + at(g, x0 + 1, y0) * tx;
        const bottom = at(g, x0, y0 + 1) * (1 - tx) + at(g, x0 + 1, y0 + 1) * tx;
        data[(y * size + x) * 4 + c] = Math.round((top * (1 - ty) + bottom * ty) * 255);
      }
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
