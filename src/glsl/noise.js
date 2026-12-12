/**
 * Noise library. Every noise returns a value in [0, 1].
 *   0 value    random value per grid point, smoothly blended (blocky)
 *   1 perlin   random gradient per grid point (smoother)
 *   2 simplex  gradient noise on a triangular grid (no grid artefacts)
 *   3 worley   distance to the nearest random point (cells / blobs)
 *
 * fractalNoise() stacks octaves: 0 none · 1 fBm · 2 turbulence · 3 ridged
 */
export const NOISE_GLSL = /* glsl */ `
#ifndef PI
#define PI 3.14159265359
#endif

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float valueNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), u.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), u.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), u.x), u.y),
    u.z);
}

float gradDot(vec3 i, vec3 f, vec3 o) {
  vec3 g = normalize(hash33(i + o) * 2.0 - 1.0 + 1e-5);
  return dot(g, f - o);
}

float perlinNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n = mix(
    mix(mix(gradDot(i, f, vec3(0, 0, 0)), gradDot(i, f, vec3(1, 0, 0)), u.x),
        mix(gradDot(i, f, vec3(0, 1, 0)), gradDot(i, f, vec3(1, 1, 0)), u.x), u.y),
    mix(mix(gradDot(i, f, vec3(0, 0, 1)), gradDot(i, f, vec3(1, 0, 1)), u.x),
        mix(gradDot(i, f, vec3(0, 1, 1)), gradDot(i, f, vec3(1, 1, 1)), u.x), u.y),
    u.z);
  return clamp(0.5 + 0.7 * n, 0.0, 1.0);
}

// Simplex 3D — Ashima Arts / Stefan Gustavson (MIT). Returns [-1, 1].
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float simplex3(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g  = step(x0.yzx, x0.xyz);
  vec3 l  = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
             i.z + vec4(0.0, i1.z, i2.z, 1.0))
           + i.y + vec4(0.0, i1.y, i2.y, 1.0))
           + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  vec3 ns = 0.142857142857 * D.wyz - D.xzx;
  vec4 j  = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float worleyNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d = 1.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(x, y, z);
    vec3 r = o + hash33(i + o) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - clamp(sqrt(d), 0.0, 1.0);
}

float baseNoise(vec3 p, int type) {
  if (type == 0) return valueNoise(p);
  if (type == 1) return perlinNoise(p);
  if (type == 2) return 0.5 + 0.5 * simplex3(p);
  return worleyNoise(p);
}

float fractalNoise(vec3 p, int type, int fractal, int octaves, float lacunarity, float gain) {
  if (fractal == 0) return baseNoise(p, type);

  float sum = 0.0, amp = 0.5, total = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    float n = baseNoise(p, type);
    if (fractal == 2) n = abs(n * 2.0 - 1.0);                         // turbulence
    if (fractal == 3) n = pow(1.0 - abs(n * 2.0 - 1.0), 2.0);         // ridged
    sum += n * amp;
    total += amp;
    amp *= gain;
    p = p * lacunarity + 1.7;
  }
  return sum / total;
}
`;
