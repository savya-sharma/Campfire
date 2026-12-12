import * as THREE from 'three';

/**
 * Ember sparks: a THREE.Points cloud whose motion lives entirely in the
 * vertex shader. The CPU writes each particle's attributes once; the GPU
 * turns (attributes + time) into a position every frame.
 *
 *   position (vec3)  spawn point on a disc at the fire's base
 *   aSpeed   (float) how fast this ember completes its life cycle
 *   aOffset  (float) phase in the cycle, so embers don't all spawn together
 *   aSize    (float) individual size
 *   aSeed    (float) random seed for its own drift path
 */
export function createEmbers(uniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uEmberSpeed;
      uniform float uEmberHeight;
      uniform float uEmberSpread;
      uniform float uEmberSize;
      uniform float uPixelRatio;

      attribute float aSpeed;
      attribute float aOffset;
      attribute float aSize;
      attribute float aSeed;

      varying float vLife;

      void main() {
        // life: 0 = just spawned, 1 = burnt out. fract() makes it loop.
        float life = fract(uTime * aSpeed * uEmberSpeed + aOffset);
        vLife = life;

        vec3 p = position;
        p.y += life * uEmberHeight;
        p.x += sin(life * 6.0 + aSeed * 20.0 + uTime) * uEmberSpread * life;
        p.z += cos(life * 5.0 + aSeed * 13.0 + uTime * 0.7) * uEmberSpread * life;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        // Size attenuation: farther away = smaller.
        gl_PointSize = aSize * uEmberSize * uPixelRatio * (1.0 - life) * (10.0 / -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uEmberHot;
      uniform vec3 uEmberCold;
      varying float vLife;

      void main() {
        float d = length(gl_PointCoord - 0.5);
        float glow = smoothstep(0.5, 0.0, d);
        float fade = (1.0 - vLife) * smoothstep(0.0, 0.08, vLife);
        vec3 color = mix(uEmberHot, uEmberCold, vLife);
        gl_FragColor = vec4(color, glow * fade);
        #include <colorspace_fragment>
      }
    `,
  });

  const points = new THREE.Points(new THREE.BufferGeometry(), material);
  points.frustumCulled = false;

  function rebuild(count, radius) {
    const position = new Float32Array(count * 3);
    const speed = new Float32Array(count);
    const offset = new Float32Array(count);
    const size = new Float32Array(count);
    const seed = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius; // sqrt → uniform over the disc
      position[i * 3 + 0] = Math.cos(a) * r;
      position[i * 3 + 1] = Math.random() * 0.2;
      position[i * 3 + 2] = Math.sin(a) * r;
      speed[i] = 0.25 + Math.random() * 0.5;
      offset[i] = Math.random();
      size[i] = 0.5 + Math.random();
      seed[i] = Math.random();
    }

    points.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    g.setAttribute('aOffset', new THREE.BufferAttribute(offset, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    points.geometry = g;
  }

  return { points, rebuild };
}

export function createEmberUniforms(pixelRatio) {
  return {
    uTime: { value: 0 },
    uEmberSpeed: { value: 1.0 },
    uEmberHeight: { value: 2.6 },
    uEmberSpread: { value: 0.35 },
    uEmberSize: { value: 6.0 },
    uPixelRatio: { value: pixelRatio },
    uEmberHot: { value: new THREE.Color('#fff0a0') },
    uEmberCold: { value: new THREE.Color('#ff3a00') },
  };
}
