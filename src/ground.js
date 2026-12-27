// Rough ground surfaces: asphalt, grass, gravel and ribbed kerbs. Relief is drawn at load time as
// height fields, then turned into normal maps. Textures are made once and shared by all circuits.
import * as THREE from 'three';
import { map, normal, grey } from './surfaces.js';

const R = Math.random;
const field = (n) => ({ n, h: new Float32Array(n * n) });
const wrap = (v, n) => ((v % n) + n) % n;

// Scatter rounded stones that tile at the edges. Returns their height and each stone's own shade.
function stones(n, count, r0, r1) {
  const f = field(n); f.tone = new Float32Array(n * n).fill(0.35);
  for (let k = 0; k < count; k++) {
    const x = R() * n, y = R() * n, r = r0 + (r1 - r0) * R() ** 2, e = 0.7 + R() * 0.6, a = R() * 3, ca = Math.cos(a), sa = Math.sin(a), top = 0.6 + R() * 0.4, tone = R(), q = Math.ceil(r * 1.4);
    for (let j = -q; j <= q; j++) for (let i = -q; i <= q; i++) {
      const u = (i * ca + j * sa) / (r * e), v = (j * ca - i * sa) * e / r, d = u * u + v * v;
      if (d >= 1) continue;
      const o = wrap(Math.round(y + j), n) * n + wrap(Math.round(x + i), n), z = top * Math.sqrt(1 - d) * r / r1;
      if (z > f.h[o]) { f.h[o] = z; f.tone[o] = 0.5 + tone * 0.5; }
    }
  }
  return f;
}

function relief(f, k) {
  const { n, h } = f, at = (i, j) => h[wrap(j, n) * n + wrap(i, n)];
  return map(n, n, (i, j) => normal((at(i - 1, j) - at(i + 1, j)) * k, (at(i, j + 1) - at(i, j - 1)) * k));
}
// Red = shade, green = roughness
const detail = (f, lo, hi) => map(f.n, f.n, (i, j) => { const o = j * f.n + i; return [f.tone[o], lo + (hi - lo) * (1 - Math.min(1, f.h[o])), 0]; });

// Larger wear across a 16 m tile: bumps, cracks, tar-sealed joints and resurfaced patches.
function wear(n) {
  const f = field(n), tone = f.tone = new Float32Array(n * n).fill(0.9), P = Math.PI * 2 / n;
  const waves = Array.from({ length: 22 }, () => { const a = 1 + Math.floor(R() * 9), b = Math.floor(R() * 19) - 9; return [a * P, b * P, R() * 6.3, 1 / Math.hypot(a, b)]; });
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = 0; for (const [a, b, c, g] of waves) v += Math.sin(a * i + b * j + c) * g; f.h[j * n + i] = v * 1.6; tone[j * n + i] += v * 0.035; }
  for (let k = 0; k < 4; k++) { // patches
    const x = R() * n, y = R() * n, a = 60 + R() * 130, b = 90 + R() * 220, t = 0.9 + R() * 0.14;
    for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) { const o = wrap(Math.floor(y + j), n) * n + wrap(Math.floor(x + i), n), edge = Math.min(i, j, a - i, b - j) < 2; tone[o] *= edge ? 0.84 : t; f.h[o] += edge ? -0.5 : 0.35; }
  }
  for (let k = 0; k < 16; k++) { // cracks, some sealed with tar
    let x = R() * n, y = R() * n, a = R() * 6.3; const tar = R() < 0.4, wd = 1;
    for (let s = 0; s < 160 + R() * 320; s++) {
      a += (R() - 0.5) * 0.3 + (R() < 0.04 ? (R() - 0.5) * 1.6 : 0); x += Math.cos(a); y += Math.sin(a);
      for (let j = -wd; j <= wd; j++) for (let i = -wd; i <= wd; i++) { const o = wrap(Math.round(y + j), n) * n + wrap(Math.round(x + i), n); tone[o] = Math.min(tone[o], tar ? 0.76 : i || j ? 0.88 : 0.7); if (!i && !j) f.h[o] -= tar ? -0.25 : 0.55; }
    }
  }
  return f;
}

let T;
function textures() {
  if (T) return T;
  const chips = stones(512, 9500, 3, 9), pebbles = stones(512, 1500, 9, 24), big = wear(1024);
  const turf = field(512); turf.tone = new Float32Array(512 * 512).fill(0.45);
  for (let k = 0; k < 15000; k++) { // blades
    let x = R() * 512, y = R() * 512, a = R() * 6.3; const l = 7 + R() * 13, t = 0.35 + R() * 0.65, z = R();
    for (let s = 0; s < l; s++) { a += (R() - 0.5) * 0.25; x += Math.cos(a); y += Math.sin(a); const o = wrap(Math.round(y), 512) * 512 + wrap(Math.round(x), 512), v = z + s / l * 0.8; if (v > turf.h[o]) { turf.h[o] = v; turf.tone[o] = t; } }
  }
  return (T = {
    asphaltN: relief(chips, 2.6), asphaltD: detail(chips, 0.62, 1), wearN: relief(big, 0.75), wear: map(1024, 1024, (i, j) => grey(Math.min(1, big.tone[j * 1024 + i])), { srgb: true }),
    gravelN: relief(pebbles, 3), gravelD: detail(pebbles, 0.75, 1), turfN: relief(turf, 0.5), turfD: detail(turf, 0.8, 1),
    ribs: map(8, 64, (i, j) => normal(0, Math.cos(j / 64 * Math.PI * 2) * 0.55)),
  });
}

/** kind: 'asphalt' | 'gravel' | 'turf'. rubber: the linear red value of clean asphalt, so darker racing-line colours polish the surface. */
export function ground(material, kind, { tile, strength = 1, rubber = 0, uv = 8 } = {}) {
  const t = textures(), road = kind === 'asphalt'; material.userData.road = road;
  const own = (x, size) => { const c = x.clone(); c.repeat.set(uv / size, uv / size); c.needsUpdate = true; c.anisotropy = 16; return c; };
  material.normalMap = own(t[kind + 'N'], tile); material.normalScale.setScalar(strength);
  material.roughnessMap = own(t[kind + 'D'], tile); material.roughness = 1;
  if (road) material.map = own(t.wear, 16);
  const wearN = road ? own(t.wearN, 16) : null;
  material.onBeforeCompile = (s) => {
    if (road) s.uniforms.wearN = { value: wearN };
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + (road ? 'uniform sampler2D wearN;' : ''))
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rub = ${rubber ? `smoothstep(0.06, 0.4, 1.0 - vColor.r / ${rubber.toFixed(5)})` : '0.0'};
        diffuseColor.rgb *= mix(${road ? '0.42 + 0.92' : '0.45 + 0.85'} * texture2D(roughnessMap, vRoughnessMapUv).r, 0.95, rub * 0.35);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - rub * 0.28;')
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', `mapN.xy *= normalScale * (1.0 - rub * 0.4);
        ${road ? `mapN.xy += (texture2D(wearN, vNormalMapUv * ${(tile / 16).toFixed(5)}).xy * 2.0 - 1.0) * 0.9;` : ''}`));
  };
  material.customProgramCacheKey = () => kind + tile + rubber;
  return material;
}

export function ribbed(material) {
  const c = textures().ribs.clone(); c.repeat.set(1, 10); c.needsUpdate = true; c.anisotropy = 16;
  material.normalMap = c; return material;
}
