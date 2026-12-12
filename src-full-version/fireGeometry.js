import * as THREE from 'three';

/**
 * Builds the fire's BufferGeometry by hand, vertex by vertex, so every
 * attribute is visible and explainable.
 *
 * Built-in attributes (three.js feeds them to the shader automatically):
 *   position (vec3)  where the vertex sits in object space
 *   normal   (vec3)  which way the surface faces (used for displacement)
 *   uv       (vec2)  0..1 across the sheet: x = left→right, y = bottom→top
 *
 * Custom attributes (we declare them ourselves in the vertex shader):
 *   aRandom  (float) a random number per vertex → per-vertex jitter
 *   aSheet   (float) which sheet the vertex belongs to → de-syncs the noise
 *
 * Shapes:
 *   plane    one vertical sheet
 *   cross    two sheets at 90°
 *   star     N sheets fanned around the Y axis
 *   cylinder an open tube; uv.x wraps around it
 */
export function buildFireGeometry({ shape, sheets, segX, segY, width, height }) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const randoms = [];
  const sheetIds = [];
  const indices = [];

  const pushGrid = (sheetIndex, placeVertex) => {
    const base = positions.length / 3;

    for (let iy = 0; iy <= segY; iy++) {
      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX;
        const v = iy / segY;
        const { p, n } = placeVertex(u, v);
        positions.push(p.x, p.y, p.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(u, v);
        randoms.push(Math.random());
        sheetIds.push(sheetIndex);
      }
    }

    // Two triangles per grid cell:
    //   c --- d
    //   |  \  |
    //   a --- b
    const row = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = base + iy * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  };

  if (shape === 'cylinder') {
    const radius = width * 0.25;
    pushGrid(0, (u, v) => {
      const a = u * Math.PI * 2;
      const n = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      return { p: new THREE.Vector3(n.x * radius, v * height, n.z * radius), n };
    });
  } else {
    const count = shape === 'plane' ? 1 : shape === 'cross' ? 2 : sheets;
    for (let s = 0; s < count; s++) {
      const a = (s / count) * Math.PI; // fan the sheets over 180°
      const dir = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)); // sheet's "x" axis
      const n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));    // facing direction
      pushGrid(s, (u, v) => {
        const x = (u - 0.5) * width;
        return { p: new THREE.Vector3(dir.x * x, v * height, dir.z * x), n };
      });
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aRandom', new THREE.Float32BufferAttribute(randoms, 1));
  geometry.setAttribute('aSheet', new THREE.Float32BufferAttribute(sheetIds, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
