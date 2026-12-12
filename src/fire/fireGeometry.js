import * as THREE from 'three';

/**
 * Vertical sheets fanned around the Y axis (1 = plane, 2 = cross, 3+ = star),
 * built vertex by vertex.
 *
 *   position, normal, uv   built-in attributes
 *   aRandom                custom: a random number per vertex
 *   aSheet                 custom: which sheet the vertex belongs to
 */
export function createFireGeometry({ sheets, segments }) {
  const width = 1.2;
  const height = 2;
  const cols = segments;
  const rows = segments * 2;

  const positions = [];
  const normals = [];
  const uvs = [];
  const randoms = [];
  const sheetIds = [];
  const indices = [];

  for (let s = 0; s < sheets; s++) {
    const angle = (s / sheets) * Math.PI;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const first = positions.length / 3;

    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= cols; x++) {
        const u = x / cols;
        const v = y / rows;
        const px = (u - 0.5) * width;
        positions.push(px * cos, v * height, -px * sin);
        normals.push(sin, 0, cos);
        uvs.push(u, v);
        randoms.push(Math.random());
        sheetIds.push(s);
      }
    }

    // Two triangles per grid cell:  c---d
    //                               | \ |
    //                               a---b
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const a = first + y * (cols + 1) + x;
        const b = a + 1;
        const c = a + cols + 1;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aRandom', new THREE.Float32BufferAttribute(randoms, 1));
  geometry.setAttribute('aSheet', new THREE.Float32BufferAttribute(sheetIds, 1));
  geometry.setIndex(indices);
  return geometry;
}
