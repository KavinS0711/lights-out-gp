// Physically based surfaces for the car. The texture maps are drawn at load time, so there are no image files.
import * as THREE from 'three';

export function map(size, height, fn, { srgb = false, repeat = [1, 1] } = {}) {
  const c = document.createElement('canvas'); c.width = size; c.height = height;
  const x = c.getContext('2d'), d = x.createImageData(size, height);
  for (let j = 0; j < height; j++) for (let i = 0; i < size; i++) {
    const p = fn(i, j), o = (j * size + i) * 4;
    d.data[o] = p[0] * 255; d.data[o + 1] = p[1] * 255; d.data[o + 2] = p[2] * 255; d.data[o + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(...repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const normal = (x, y) => { const l = 1 / Math.hypot(x, y, 1); return [x * l * 0.5 + 0.5, y * l * 0.5 + 0.5, l * 0.5 + 0.5]; };
export const grey = (v) => [v, v, v];

// Each vertex carries its own roughness, metalness and baked occlusion, so one mesh can mix finishes
// and hidden areas such as the floor under the sidepods do not mirror open sky.
function perVertex(m) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 finish; varying vec3 vFinish;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFinish;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vFinish.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vFinish.y;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectSpecular *= vFinish.z;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= vFinish.z;
        #endif`);
  };
  return m;
}

// [roughness, metalness] for each Blender material
export const FINISH = {
  body: [0.36, 0.55], accent: [0.4, 0.12], helmet: [0.3, 0.1], visor: [0.06, 0.85], carbon: [1, 1],
  dark: [0.95, 0], metal: [0.28, 0.95], light: [0.35, 0], rubber: [0.9, 0], rim: [0.34, 0.85],
};

export function makeSurfaces() {
  const R = Math.random;
  // Paint: tiny randomly tilted metal flakes under a smooth clear coat. UVs are in metres.
  // Every 2x2 block of tilts cancels out, so the pattern fades to flat with distance instead of blotching.
  const tilt = Float32Array.from({ length: 128 * 128 * 2 }, () => (R() - 0.5) * 1.5);
  const flakes = map(256, 256, (i, j) => { const o = ((j >> 1) * 128 + (i >> 1)) * 2, s = (i + j) % 2 ? 1 : -1; return normal(tilt[o] * s, tilt[o + 1] * s); }, { repeat: [9, 9] });
  const paint = perVertex(new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 1, metalness: 1, normalMap: flakes, normalScale: new THREE.Vector2(0.22, 0.22), clearcoat: 1, clearcoatRoughness: 0.035,
  }));

  // Carbon: 2x2 twill. Rounded tows run over two and under two, stepping one along on each row.
  const N = 256, T = 32, warp = (i, j) => (((Math.floor(i / T) + Math.floor(j / T)) % 4) + 4) % 4 < 2;
  const tow = (k) => ((k % T) + 0.5) / T * 2 - 1, weave = { repeat: [19, 19] };
  const carbon = perVertex(new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 1, metalness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.09,
    map: map(N, N, (i, j) => { const w = warp(i, j), e = 1 - Math.abs(tow(w ? i : j)) ** 6 * 0.6; return grey((w ? 1 : 0.45) * e * (0.93 + R() * 0.07)); }, { ...weave, srgb: true }),
    normalMap: map(N, N, (i, j) => (warp(i, j) ? normal(tow(i) * 0.55, 0) : normal(0, -tow(j) * 0.55)), weave), normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: map(N, N, (i, j) => grey(warp(i, j) ? 0.34 : 0.55), weave),
  }));

  // Rubber: v 0.2 to 0.8 is scrubbed tread with graining, the rest is smoother ribbed sidewall.
  const S = 256, H = 512, tread = (j) => { const v = Math.abs((j + 0.5) / H - 0.5); return Math.min(1, Math.max(0, (0.305 - v) / 0.02)); };
  const h = new Float32Array(S * H);
  for (let k = 0; k < 2600; k++) { // short torn ridges across the tread
    const x = R() * S, y = H * (0.2 + R() * 0.6), l = 6 + R() * 22, a = 0.15 + R() * 0.5;
    for (let q = -l; q < l; q++) for (let t = -1; t <= 1; t++) { const j = Math.round(y + q); if (j >= 0 && j < H) h[j * S + ((Math.round(x + t + Math.sin(q * 0.3) * 1.2) % S) + S) % S] += a * (1 - Math.abs(q) / l) * (t ? 0.5 : 1); }
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < S; i++) { const t = tread(j); h[j * S + i] = h[j * S + i] * t + R() * (0.12 + 0.3 * t) + (1 - t) * 0.35 * Math.sin(j * 0.9); }
  const at = (i, j) => h[Math.min(H - 1, Math.max(0, j)) * S + ((i % S) + S) % S];
  const rubber = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0,
    map: map(S, H, (i, j) => { const t = tread(j); return grey(0.72 + t * 0.2 - Math.min(0.3, at(i, j) * 0.16)); }, { srgb: true }),
    normalMap: map(S, H, (i, j) => normal((at(i - 1, j) - at(i + 1, j)) * 0.7, (at(i, j + 1) - at(i, j - 1)) * 0.7)), normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: map(S, H, (i, j) => grey(0.62 + 0.33 * tread(j))),
  });

  const parts = perVertex(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }));
  return { paint, carbon, rubber, parts };
}
