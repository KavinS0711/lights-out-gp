// Trees. Those near the camera are real models: a trunk with boughs, fronds or leaf clusters cut out of a
// painted texture. Further away each tree is a picture of that same model, taken from eight sides with its
// surface directions, so it still catches the sun correctly. The two cross-fade around FADE metres.
import * as THREE from 'three';
import { FLAT } from './rain.js';

const FADE = [80, 98], REACH = 106, VIEWS = 8, KINDS = 4, CELL = [192, 320], ATLAS = 1024, BASE = 0.02, NEAR_MAX = 500;
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- Painted texture: spruce bough, palm frond, leaf cluster, bark ---------- */
let atlas;
function foliage() {
  if (atlas) return atlas;
  const c = document.createElement('canvas'); c.width = c.height = ATLAS;
  const x = c.getContext('2d', { willReadFrequently: true }), R = rng(4711), H = ATLAS / 2;
  const line = (x0, y0, x1, y1, w, color) => { x.strokeStyle = color; x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); };
  const hsl = (h, s, l) => `hsl(${h} ${s}% ${l}%)`;
  const part = (ox, oy, draw) => { x.save(); x.beginPath(); x.rect(ox, oy, H, H); x.clip(); x.translate(ox, oy); x.lineCap = 'round'; draw(); x.restore(); };
  // Half a spruce bough: the branch runs along the top edge, twigs hang out from it
  part(0, 0, () => {
    line(0, 5, H * 0.97, 5, 9, '#4a3828');
    const twig = (px, py, a, len, w) => {
      const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len; line(px, py, ex, ey, w, '#4d3f28');
      for (let d = 0; d < len + 5; d += 3.1) for (const s of [-1, 1]) {
        const q = d / len, na = a + s * (0.62 + R() * 0.35), n = 8 + R() * 7, sx = px + Math.cos(a) * d, sy = py + Math.sin(a) * d;
        line(sx, sy, sx + Math.cos(na) * n, sy + Math.sin(na) * n, 1.9, hsl(84 + R() * 28, 24 + R() * 14, 13 + R() * 11 + q * 10));
      }
    };
    for (let px = 6; px < H * 0.98; px += 25) {
      const u = px / H, len = H * 0.93 * Math.min(1, 0.55 + u * 1.6) * (1 - u) ** 0.72 * (0.62 + R() * 0.46) + 14, a = 1.05 - u * 0.5 + (R() - 0.5) * 0.3;
      for (let d = 40; d < len * 0.85; d += 34 + R() * 18) { const s = R() < 0.5 ? -1 : 1; twig(px + Math.cos(a) * d, 5 + Math.sin(a) * d, a + s * 0.6, Math.min(54, (len - d) * 0.6), 2); }
      twig(px, 5, a, len, 3);
    }
  });
  // Half a palm frond: stem along the top edge, long leaflets
  part(H, 0, () => {
    for (let pass = 0; pass < 2; pass++) for (let px = 14; px < H * 0.99; px += 9.5) {
      const u = px / H, len = H * 0.92 * Math.sin(Math.min(1, 0.16 + u * 1.25) * Math.PI * 0.62) ** 0.8 * (1 - u ** 5) * (0.85 + R() * 0.2) + 10, a = 1.05 - u * 0.55 + (R() - 0.5) * 0.16;
      const ex = px + Math.cos(a) * len, ey = 4 + Math.sin(a) * len, w = 6 + R() * 3;
      x.fillStyle = hsl(78 + R() * 22, 30 + R() * 16, 21 + R() * 15); x.beginPath(); x.moveTo(px - w * 0.6, 3); x.quadraticCurveTo((px + ex) / 2 + w, ey / 2 - w * 0.4, ex, ey); x.quadraticCurveTo((px + ex) / 2 - w, ey / 2 + w * 0.7, px - w * 0.6, 3); x.fill();
    }
    line(0, 5, H, 4, 9, '#8d8650');
  });
  // A spray of broad leaves
  part(0, H, () => {
    for (let i = 0; i < 13; i++) { const a = i / 13 * 6.283 + R() * 0.4; line(H / 2, H / 2, H / 2 + Math.cos(a) * H * 0.4, H / 2 + Math.sin(a) * H * 0.4, 3, '#5a4832'); }
    for (let i = 0; i < 900; i++) {
      const a = R() * 6.283, d = Math.sqrt(R()) * H * (0.38 + 0.09 * Math.sin(a * 5 + 1)), l = 13 + R() * 11, k = i / 900;
      x.save(); x.translate(H / 2 + Math.cos(a) * d, H / 2 + Math.sin(a) * d); x.rotate(a + (R() - 0.5) * 1.8);
      x.fillStyle = hsl(80 + R() * 30, 30 + R() * 18, 13 + k * 13 + R() * 9); x.beginPath(); x.moveTo(-l * 0.5, 0); x.quadraticCurveTo(0, -l * 0.42, l * 0.55, 0); x.quadraticCurveTo(0, l * 0.42, -l * 0.5, 0); x.fill(); x.restore();
    }
  });
  // Bark: ridged on the left, palm rings on the right
  part(H, H, () => {
    x.fillStyle = '#54483c'; x.fillRect(0, 0, H / 2, H); x.fillStyle = '#7d6c56'; x.fillRect(H / 2, 0, H / 2, H);
    for (let i = 0; i < 900; i++) { const px = R() * H / 2, py = R() * H; line(px, py, px + (R() - 0.5) * 8, py + 14 + R() * 40, 1 + R() * 4, hsl(26 + R() * 10, 10 + R() * 12, 12 + R() * 28)); }
    for (let y = 0; y < H; y += 11) { x.fillStyle = hsl(32, 18, 20 + R() * 8); x.fillRect(H / 2, y, H / 2, 4); for (let i = 0; i < 22; i++) line(H / 2 + R() * H / 2, y + 4, H / 2 + R() * H / 2, y + 10, 2, hsl(34, 16, 34 + R() * 22)); }
  });
  const img = x.getImageData(0, 0, ATLAS, ATLAS), d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = 58; d[i + 1] = 72; d[i + 2] = 36; } // empty parts keep a leafy colour, so edges do not go dark
  const t = atlas = new THREE.DataTexture(new Uint8Array(d.buffer), ATLAS, ATLAS);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/* ---------- Models ---------- */
class Shape {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  v(p, n, u, v, c) { const l = Math.hypot(...n) || 1; this.p.push(...p); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.u.push(u, v); this.c.push(...c); return this.p.length / 3 - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, c, b, d); }
  // at(t) gives the centre line, r(t) the thickness; ring = palm bark
  trunk(at, r, sides, segs, ring, shade = 1) {
    const rows = [];
    for (let j = 0; j <= segs; j++) { const t = j / segs, [x, y, z] = at(t), w = r(t), row = []; for (let i = 0; i <= sides; i++) { const a = i / sides * 6.283, s = Math.sin(a), k = Math.cos(a), g = shade * lerp(0.6, 1, Math.min(1, t * 3)); row.push(this.v([x + s * w, y, z + k * w], [s, 0.1, k], (ring ? 0.755 : 0.505) + i / sides * 0.235, 0.505 + (1 - t) * 0.49, [g, g, g])); } rows.push(row); }
    for (let j = 0; j < segs; j++) for (let i = 0; i < sides; i++) this.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]);
  }
  /** Two half blades along a curved stem. at(t), side = level direction across it, fall = how far each half hangs. */
  blade(at, side, width, fall, segs, u0, color, normal) {
    for (const s of [-1, 1]) {
      let last;
      for (let j = 0; j <= segs; j++) {
        const t = j / segs, p = at(t), w = width, q = [p[0] + side[0] * s * w, p[1] - fall * w, p[2] + side[2] * s * w], u = u0 + 0.004 + t * 0.492;
        const row = [this.v(p, normal(p, s * 0.2), u, 0.004, color(t, 0)), this.v(q, normal(q, s), u, 0.495, color(t, 1))];
        if (last) this.quad(last[0], last[1], row[0], row[1]); last = row;
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry(), f = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    f('position', this.p, 3); f('normal', this.n, 3); f('uv', this.u, 2); f('color', this.c, 3); g.setIndex(this.i); return g;
  }
}

function spruce(seed, H, wide, levels, ragged) {
  const R = rng(seed), S = new Shape(), y0 = 0.7 + ragged * 1.5;
  S.trunk((t) => [0, t * H * 0.96, 0], (t) => 0.27 * (1 - t) + 0.02, 6, 3, false);
  // Shaded inner needles all round the trunk, so you see neither bare wood nor straight through the tree
  for (let i = 0; i < 46; i++) {
    const t = (i + R() * 0.8) / 46, a = i * 2.39996, s = Math.sin(a), k = Math.cos(a), y = lerp(H - 1.1, y0 + 0.9, t), q0 = wide * (0.1 + 0.3 * t), g = lerp(0.72, 0.42, t) * (0.85 + R() * 0.3);
    S.blade((q) => [s * (0.08 + q0 * q), y + 0.45 - q * (0.9 + t * 0.6), k * (0.08 + q0 * q)], [k, 0, -s], 0.3 + 0.55 * t, 0.12, 1, 0, () => [g, g, g * 0.95], () => [s, 0.45, k]);
  }
  S.trunk((t) => [0, y0 + 0.5 + t * (H - y0 - 1.6), 0], (t) => wide * 0.16 * (1 - t) ** 0.9 + 0.02, 6, 2, false, 0.13);
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1), y = lerp(y0, H - 0.65, t ** 0.94), n = Math.round(lerp(10, 5, t)), off = R() * 6.28, tone = 0.84 + R() * 0.28;
    for (let i = 0; i < n; i++) {
      if (R() < ragged * 0.25) continue;
      const a = off + (i + (R() - 0.5) * 0.5) / n * 6.283, r = (wide * (1 - t) ** 0.82 + 0.32) * (0.66 + R() * 0.52), up = lerp(-0.28, 0.75, t ** 1.4) + (R() - 0.5) * 0.34, s = Math.sin(a), k = Math.cos(a), yy = y + (R() - 0.5) * 0.7, hang = 0.55 + R() * 0.75;
      S.blade((q) => [s * r * q, yy + r * (up * q - 0.32 * q + 0.3 * q * q), k * r * q], [k, 0, -s], r * 0.34 + 0.16, hang, 2, 0,
        (q, e) => { const g = tone * lerp(0.3, 1.12, Math.min(1, q * 0.9 + e * 0.22)) * (e ? 0.86 : 1); return [g, g, g * 0.96]; },
        (p, e) => [s + k * e * 0.4, 0.62, k - s * e * 0.4]);
    }
  }
  for (let i = 0; i < 3; i++) { const a = i * 2.1, s = Math.sin(a), k = Math.cos(a); S.blade((q) => [s * 0.16 * q, H - 1.1 + 1.35 * q, k * 0.16 * q], [k, 0, -s], 0.3, 0.5, 1, 0, () => [1.1, 1.1, 1], () => [s, 0.7, k]); }
  return S.geometry();
}

function palm(seed, H, count, long, lean) {
  const R = rng(seed), S = new Shape(), at = (t) => [lean * t * t, H * t, lean * 0.3 * t * t], [tx, , tz] = at(1);
  S.trunk(at, (t) => 0.17 + 0.13 * (1 - t) ** 4 + 0.05 * Math.max(0, t - 0.86) / 0.14, 8, 6, true);
  const frond = (a, rise, len, droop, dead) => {
    const s = Math.sin(a), k = Math.cos(a), pts = [[tx, H - 0.05, tz]], segs = 5; let e = rise;
    for (let j = 1; j <= segs; j++) { const p = pts[j - 1], d = len / segs; pts.push([p[0] + s * Math.cos(e) * d, p[1] + Math.sin(e) * d, p[2] + k * Math.cos(e) * d]); e = Math.max(-1.45, e - droop / segs * (0.6 + j * 0.2)); }
    const tone = 0.8 + R() * 0.35;
    S.blade((q) => pts[Math.round(q * segs)], [k, 0, -s], len * 0.17, dead ? 0.7 : 0.42, segs, 0.5,
      (q, side) => { const g = tone * lerp(0.42, 1.08, Math.min(1, q * 1.8)) * (side ? 1.05 : 0.9); return dead ? [g * 1.5, g * 0.95, g * 0.75] : [g, g, g]; },
      (p, e) => [s * 0.55 + k * e * 0.35, 0.8, k * 0.55 - s * e * 0.35]);
  };
  for (let i = 0; i < count; i++) { const t = i / (count - 1); frond(i * 2.39996 + R() * 0.3, lerp(1.35, -0.35, t ** 0.8) + (R() - 0.5) * 0.15, long * (0.82 + R() * 0.3) * lerp(0.75, 1, Math.min(1, t * 3)), lerp(0.75, 1.35, R()), false); }
  for (let i = 0; i < 7; i++) frond(i * 0.9 + R() * 0.5, -0.95 - R() * 0.3, long * 0.6, 0.5, true);
  return S.geometry();
}

function leafy(seed, H, wide, cards) {
  const R = rng(seed), S = new Shape(), cy = H * 0.6, tall = H * 0.38, blobs = [];
  S.trunk((t) => [0.25 * t * t, t * H * 0.6, 0], (t) => 0.27 * (1 - t) + 0.1, 7, 3, false);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + R(), y = (i / 8) * 1.7 - 0.8, r = Math.sqrt(Math.max(0.05, 1 - y * y)) * 0.62; blobs.push([Math.sin(a) * r * wide, cy + y * tall * 0.75, Math.cos(a) * r * wide, wide * (0.42 + R() * 0.16)]);
    if (i < 6) { const b = blobs[i]; S.trunk((t) => [b[0] * t, lerp(H * 0.3, b[1], t), b[2] * t], (t) => 0.11 * (1 - t) + 0.025, 4, 1, false, 0.8); }
  }
  for (let i = 0; i < cards; i++) {
    const b = blobs[i % blobs.length], a = R() * 6.283, y = R() * 1.85 - 0.85, r = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y))), d = [Math.sin(a) * r, y, Math.cos(a) * r], q = b[3] * (0.55 + R() * 0.4);
    const p = [b[0] + d[0] * q, b[1] + d[1] * q * 0.85, b[2] + d[2] * q], w = 0.72 + R() * 0.4;
    // A card facing roughly outwards, turned at random
    const f = new THREE.Vector3(d[0] + (R() - 0.5) * 1.1, d[1] + (R() - 0.5) * 1.1, d[2] + (R() - 0.5) * 1.1).normalize(), u = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).cross(f).normalize(), v = f.clone().cross(u);
    const out = [p[0], (p[1] - cy) * 1.2, p[2]], far = Math.min(1, Math.hypot(...out) / wide), g = (0.36 + 0.72 * far * far) * lerp(0.62, 1.12, Math.min(1, Math.max(0, (p[1] - cy) / tall * 0.5 + 0.5))) * (0.88 + R() * 0.24);
    const n = [out[0] / wide + d[0] * 0.7, out[1] / wide + d[1] * 0.7 + 0.35, out[2] / wide + d[2] * 0.7];
    const k = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i1, j1]) => S.v([p[0] + (u.x * i1 + v.x * j1) * w, p[1] + (u.y * i1 + v.y * j1) * w, p[2] + (u.z * i1 + v.z * j1) * w], n, 0.004 + (i1 + 1) * 0.246, 0.504 + (j1 + 1) * 0.246, [g, g, g]));
    S.quad(...k);
  }
  return S.geometry();
}

const SETS = { // four kinds per circuit, and how common each is
  arden: { mix: [0.36, 0.64, 0.82, 1], make: () => [spruce(11, 13.2, 2.7, 17, 0), spruce(23, 11.6, 2.5, 15, 0.35), spruce(37, 14.6, 2.2, 18, 0.15), leafy(5, 10.5, 3.3, 170)] },
  costa: { mix: [0.3, 0.55, 0.82, 1], make: () => [palm(3, 8.2, 26, 3.7, 0.9), palm(8, 6.4, 24, 3.9, -0.4), leafy(12, 8.4, 3.2, 160), leafy(19, 6.2, 2.9, 140)] },
  noor: { mix: [0.35, 0.6, 0.82, 1], make: () => [palm(3, 8.4, 30, 3.8, 0.5), palm(8, 6.2, 28, 4.0, -0.4), palm(14, 9.6, 28, 3.6, 1.1), palm(21, 4.2, 26, 3.7, 0.2)] },
};

/* ---------- Shading shared by models and pictures ---------- */
const NOISE = 'fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))';
// Leaves let some sunlight through, so the side away from the sun glows a little instead of going black
const GLOW = `#include <lights_fragment_end>
  reflectedLight.indirectSpecular = vec3(0.); reflectedLight.directSpecular *= .35; // leaves are not mirrors
  #if NUM_DIR_LIGHTS > 0
    reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (.1 + .16 * saturate(.4 - dot(normal, directionalLights[0].direction)));
  #endif`;

export class Forest {
  /** spots: [x, y, z, scale, turn, tint, slopeX, slopeZ] */
  constructor(renderer, root, theme, id, spots, sunDir) {
    const set = SETS[id], R = rng(99), TILE = 180;
    this.root = root; this.models = set.make(); this.time = { value: 0 }; this.last = new THREE.Vector3(1e9, 0, 0);
    this.photograph(renderer);
    const tiles = new Map(), o = new THREE.Object3D();
    for (const s of spots) {
      const pick = R(), kind = set.mix.findIndex((m) => pick <= m), key = Math.floor(s[0] / TILE) + ',' + Math.floor(s[2] / TILE);
      if (!tiles.has(key)) tiles.set(key, []);
      o.position.set(s[0], s[1], s[2]); o.scale.setScalar(s[3]); o.rotation.y = s[4]; o.updateMatrix();
      tiles.get(key).push({ s, kind, m: o.matrix.clone(), warm: R() });
    }
    // Far: one flat card per tree, turned to the camera on the graphics chip
    const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), mat = this.farMaterial();
    this.tiles = [...tiles.values()].map((trees) => {
      const g = new THREE.InstancedBufferGeometry(), a = new Float32Array(trees.length * 4), b = new Float32Array(trees.length * 4), box = new THREE.Box3(), p = new THREE.Vector3();
      g.index = card.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, card.attributes[k]);
      trees.forEach((t, i) => { a.set(t.s.slice(0, 4), i * 4); b.set([t.s[4], t.kind, t.s[5], t.warm], i * 4); box.expandByPoint(p.set(t.s[0], t.s[1], t.s[2])); });
      g.setAttribute('treeA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('treeB', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = trees.length;
      box.max.y += 22; box.expandByScalar(6); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(g, mat); mesh.userData.noGI = true; mesh.matrixAutoUpdate = false; root.add(mesh);
      return { trees, centre: g.boundingSphere.center, radius: g.boundingSphere.radius };
    });
    // Near: full models, refilled as the camera moves
    const near = this.nearMaterial();
    this.near = this.models.map((g) => { const m = new THREE.InstancedMesh(g, near, NEAR_MAX); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.count = 0; m.frustumCulled = false; root.add(m); return m; });
    // Soft shade on the grass, drawn out away from the sun
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.45, 'rgba(0,0,0,.72)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const sm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: theme.wet ? 0.3 : 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    sm.onBeforeCompile = (s) => { s.vertexShader = 'varying float vD;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvD = length(instanceMatrix[3].xyz - cameraPosition);'); s.fragmentShader = 'varying float vD;\n' + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.a *= 1. - smoothstep(${FADE[0] - 25}., ${FADE[1]}., vD);`); };
    this.shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), sm, NEAR_MAX * 2); this.shade.count = 0; this.shade.frustumCulled = false; this.shade.renderOrder = 1; this.shade.layers.set(FLAT); root.add(this.shade);
    const flat = Math.hypot(sunDir.x, sunDir.z) || 1; this.away = [-sunDir.x / flat, -sunDir.z / flat, theme.wet || theme.night ? 0 : Math.min(1.3, flat / sunDir.y)];
  }

  // Take the eight pictures of each model: colours in one image, surface directions in another
  photograph(renderer) {
    const [w, h] = CELL, opt = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.pics = [0, 1].map(() => new THREE.WebGLRenderTarget(w * VIEWS, h * KINDS, opt)); this.cells = [];
    const cam = new THREE.OrthographicCamera(), scene = new THREE.Scene(), old = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    const mats = [0, 1].map((n) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexColors: true, uniforms: { map: { value: foliage() } },
      vertexShader: 'varying vec2 u; varying vec3 c, n; void main(){ u = uv; c = color; n = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D map; varying vec2 u; varying vec3 c, n; void main(){ vec4 t = texture2D(map, u); if (t.a < .42) discard; gl_FragColor = vec4(${n ? 'normalize(n) * .5 + .5' : 'sqrt(t.rgb * c)'}, 1.); }` }));
    const mesh = new THREE.Mesh(this.models[0], mats[0]); scene.add(mesh);
    this.models.forEach((g, kind) => {
      g.computeBoundingBox(); const b = g.boundingBox, half = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) * 1.04, high = Math.max(b.max.y * 1.05, half * 2 * h / w), wide = high * w / h;
      this.cells.push(new THREE.Vector2(wide, high)); mesh.geometry = g;
      Object.assign(cam, { left: -wide / 2, right: wide / 2, bottom: -high * BASE, top: high * (1 - BASE), near: 1, far: 80 }); cam.updateProjectionMatrix();
      this.pics.forEach((t, n) => {
        mesh.material = mats[n]; t.scissorTest = true; renderer.setClearColor(n ? 0x80a0e0 : new THREE.Color(0.2, 0.25, 0.13).convertLinearToSRGB(), 0);
        for (let v = 0; v < VIEWS; v++) {
          const a = v / VIEWS * Math.PI * 2; cam.position.set(Math.sin(a) * 40, 0, Math.cos(a) * 40); cam.lookAt(0, 0, 0);
          t.viewport.set(v * w, kind * h, w, h); t.scissor.copy(t.viewport);
          t.texture.generateMipmaps = kind === KINDS - 1 && v === VIEWS - 1; // once, after the last picture
          renderer.setRenderTarget(t); renderer.clear(); renderer.render(scene, cam);
        }
      });
    });
    renderer.setRenderTarget(null); renderer.setClearColor(old, alpha); mats.forEach((m) => m.dispose());
  }

  base() { return new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, envMapIntensity: 0.55, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide }); }

  nearMaterial() {
    const m = this.base(); m.map = foliage(); m.vertexColors = true;
    m.onBeforeCompile = (s) => {
      s.uniforms.treeTime = this.time;
      s.vertexShader = 'uniform float treeTime; varying float vD;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 root = instanceMatrix[3].xyz; vD = length(root - cameraPosition);
        float bend = transformed.y * transformed.y * .0011, gust = sin(treeTime * 1.1 + root.x * .06 + root.z * .04) * .6 + .5;
        transformed.xz += bend * gust * vec2(.8, .5) + .035 * min(length(position.xz), 2.) * sin(treeTime * vec2(2.7, 3.3) + position.yx * 1.7 + root.xz);`);
      s.fragmentShader = 'varying float vD;\n' + s.fragmentShader
        .replace('#include <map_fragment>', `if (${NOISE} < smoothstep(${FADE[0]}., ${FADE[1]}., vD)) discard;
          #include <map_fragment>
          { vec2 a = dFdx(vMapUv) * ${ATLAS}., b = dFdy(vMapUv) * ${ATLAS}.; diffuseColor.a *= 1. + max(0., .5 * log2(max(dot(a, a), dot(b, b)))) * .22; } // keep leaves from thinning out in the distance`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_end>', GLOW);
    };
    m.customProgramCacheKey = () => 'tree-near';
    return m;
  }

  farMaterial() {
    const m = this.base(), u = { treePic: { value: this.pics[0].texture }, treeDir: { value: this.pics[1].texture }, treeCell: { value: this.cells } };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = `attribute vec4 treeA, treeB; uniform vec2 treeCell[${KINDS}]; varying vec2 tU; varying vec3 tR, tF, tC; varying float vD;\n` + s.vertexShader.replace('#include <begin_vertex>', `
        vec3 tF0 = cameraPosition - treeA.xyz; vD = length(tF0); tF = normalize(vec3(tF0.x, 0., tF0.z)); tR = vec3(tF.z, 0., -tF.x);
        float side = floor(mod((atan(tF.x, tF.z) - treeB.x) / ${(Math.PI * 2 / VIEWS).toFixed(6)} + .5, ${VIEWS}.));
        vec2 cell = treeCell[int(treeB.y + .5)] * treeA.w * step(${FADE[0]}., vD);
        vec3 transformed = treeA.xyz + tR * position.x * cell.x + vec3(0., (position.y - ${BASE}) * cell.y, 0.);
        tU = (vec2(side, treeB.y) + clamp(uv, .012, .988)) / vec2(${VIEWS}., ${KINDS}.); tC = treeB.z * mix(vec3(.94, 1., .96), vec3(1.12, 1.02, .86), treeB.w);`);
      s.fragmentShader = `uniform sampler2D treePic, treeDir; varying vec2 tU; varying vec3 tR, tF, tC; varying float vD;\n` + s.fragmentShader
        .replace('#include <map_fragment>', `if (${NOISE} >= smoothstep(${FADE[0]}., ${FADE[1]}., vD)) discard;
          vec4 pic = texture2D(treePic, tU); { vec2 a = dFdx(tU) * ${CELL[0] * VIEWS}., b = dFdy(tU) * ${CELL[1] * KINDS}.; pic.a *= 1. + max(0., .5 * log2(max(dot(a, a), dot(b, b)))) * .16; }
          diffuseColor = vec4(pic.rgb * pic.rgb * tC, pic.a);`)
        .replace('#include <normal_fragment_begin>', 'vec3 tN = texture2D(treeDir, tU).xyz * 2. - 1.; vec3 normal = normalize((viewMatrix * vec4(tR * tN.x + vec3(0., tN.y, 0.) + tF * tN.z, 0.)).xyz); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_end>', GLOW);
    };
    m.customProgramCacheKey = () => 'tree-far';
    return m;
  }

  update(cam, time) {
    this.time.value = time % 1000;
    if (this.last.distanceToSquared(cam) < 9) return;
    this.last.copy(cam); this.near.forEach((m) => { m.count = 0; }); let n = 0;
    const col = this._c ||= new THREE.Color(), o = this._o ||= new THREE.Object3D(), up = this._u ||= new THREE.Vector3(), Y = this._y ||= new THREE.Vector3(0, 1, 0), turn = this._q ||= new THREE.Quaternion(), [ax, az, long] = this.away;
    for (const t of this.tiles) if (t.centre.distanceTo(cam) < t.radius + REACH) for (const { s, kind, m, warm } of t.trees) {
      if ((s[0] - cam.x) ** 2 + (s[1] - cam.y) ** 2 + (s[2] - cam.z) ** 2 > REACH * REACH) continue;
      const mesh = this.near[kind]; if (mesh.count >= NEAR_MAX) continue;
      mesh.setMatrixAt(mesh.count, m); mesh.setColorAt(mesh.count++, col.setRGB(lerp(0.94, 1.12, warm) * s[5], lerp(1, 1.02, warm) * s[5], lerp(0.96, 0.86, warm) * s[5]));
      const size = this.cells[kind], w = size.x * s[3] * 0.92, l = w + size.y * s[3] * 0.45 * long, off = (l - w) * 0.5; // follows the slope of the ground
      o.position.set(s[0] + ax * off, s[1] + 0.42 + (s[6] * ax + s[7] * az) * off, s[2] + az * off); up.set(-s[6], 1, -s[7]).normalize();
      o.quaternion.setFromUnitVectors(Y, up).multiply(turn.setFromAxisAngle(Y, Math.atan2(ax, az))); o.scale.set(w, 1, l); o.updateMatrix(); this.shade.setMatrixAt(n++, o.matrix);
    }
    this.shade.count = n; this.shade.instanceMatrix.needsUpdate = true;
    for (const m of this.near) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  }

  dispose() { this.pics.forEach((t) => t.dispose()); }
}
