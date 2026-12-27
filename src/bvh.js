// Sorts triangles into a tree of boxes, so a ray can skip almost everything it does not touch.
const BINS = 12, LEAF = 4, SIMPLE = 40; // small groups are just cut down the middle, which is much quicker

/**
 * corners: 9 numbers per triangle. Returns
 *  order: triangle numbers in the order the tree wants them
 *  nodes: 8 numbers per box: min xyz, the box to jump to on a miss (-1 = done), max xyz, and first * 8 + count for
 *         a box that holds triangles, or 0 when its first child comes right after it.
 */
export function buildBVH(corners) {
  const n = corners.length / 9, order = Uint32Array.from({ length: n }, (_, i) => i), box = new Float32Array(n * 6), mid = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const a = corners[t * 9 + k], b = corners[t * 9 + 3 + k], c = corners[t * 9 + 6 + k];
    box[t * 6 + k] = Math.min(a, b, c); box[t * 6 + 3 + k] = Math.max(a, b, c); mid[t * 3 + k] = (box[t * 6 + k] + box[t * 6 + 3 + k]) / 2;
  }
  const nodes = [], area = (b) => { const x = b[3] - b[0], y = b[4] - b[1], z = b[5] - b[2]; return x < 0 ? 0 : x * y + y * z + z * x; };
  const empty = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const grow = (b, src, o) => { for (let k = 0; k < 3; k++) { if (src[o + k] < b[k]) b[k] = src[o + k]; if (src[o + 3 + k] > b[3 + k]) b[3 + k] = src[o + 3 + k]; } };

  const count = new Uint32Array(BINS), bins = new Float64Array(BINS * 6), left = new Float64Array(BINS);
  const make = (from, to) => {
    const at = nodes.length / 8, b = empty(), c = empty();
    for (let i = from; i < to; i++) { const t = order[i]; grow(b, box, t * 6); for (let k = 0; k < 3; k++) { const m = mid[t * 3 + k]; if (m < c[k]) c[k] = m; if (m > c[3 + k]) c[3 + k] = m; } }
    nodes.push(b[0], b[1], b[2], -1, b[3], b[4], b[5], 0);
    let cut = from;
    if (to - from > LEAF && to - from <= SIMPLE) {
      const s = [c[3] - c[0], c[4] - c[1], c[5] - c[2]], k = s[0] > s[1] ? (s[0] > s[2] ? 0 : 2) : s[1] > s[2] ? 1 : 2, half = (c[k] + c[3 + k]) / 2; let j = to;
      for (cut = from; cut < j;) { const t = order[cut]; if (mid[t * 3 + k] < half) cut++; else { order[cut] = order[--j]; order[j] = t; } }
    } else if (to - from > LEAF) {
      // Try cutting along each axis and keep the split that leaves the smallest boxes
      let best = Infinity, axis = 0, edge = 0;
      for (let k = 0; k < 3; k++) {
        const size = c[3 + k] - c[k]; if (size < 1e-6) continue;
        count.fill(0); for (let q = 0; q < BINS * 6; q++) bins[q] = q % 6 < 3 ? Infinity : -Infinity;
        for (let i = from; i < to; i++) { const t = order[i], q = Math.min(BINS - 1, Math.floor((mid[t * 3 + k] - c[k]) / size * BINS)); count[q]++; 
          const x = q * 6, y = t * 6; for (let a = 0; a < 3; a++) { if (box[y + a] < bins[x + a]) bins[x + a] = box[y + a]; if (box[y + 3 + a] > bins[x + 3 + a]) bins[x + 3 + a] = box[y + 3 + a]; } }
        let l = empty(), m = 0;
        for (let q = 0; q < BINS - 1; q++) { m += count[q]; grow(l, bins, q * 6); left[q] = m * area(l); }
        l = empty(); m = 0;
        for (let q = BINS - 1; q > 0; q--) { m += count[q]; grow(l, bins, q * 6); const cost = left[q - 1] + m * area(l); if (m && m < to - from && cost < best) { best = cost; axis = k; edge = q; } }
      }
      if (best < Infinity) {
        const size = c[3 + axis] - c[axis]; let j = to;
        for (cut = from; cut < j;) { const t = order[cut]; if (Math.min(BINS - 1, Math.floor((mid[t * 3 + axis] - c[axis]) / size * BINS)) < edge) cut++; else { order[cut] = order[--j]; order[j] = t; } }
      }
    }
    if (to - from > LEAF) {
      if (cut === from || cut === to) cut = (from + to) >> 1;
      make(from, cut); make(cut, to);
    } else nodes[at * 8 + 7] = from * 8 + (to - from);
    nodes[at * 8 + 3] = nodes.length / 8;
  };
  if (n) make(0, n);
  const total = nodes.length / 8; for (let i = 0; i < total; i++) if (nodes[i * 8 + 3] >= total) nodes[i * 8 + 3] = -1;
  return { nodes: Float32Array.from(nodes), order };
}

/** The same walk the shader does, for tests. Returns [distance, triangle number] or null. */
export function castRay({ nodes, order }, corners, o, d) {
  let n = 0, far = Infinity, hit = -1, visits = 0;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  while (n >= 0) {
    visits++; const p = n * 8; let near = 0, out = far;
    for (let k = 0; k < 3; k++) { const i = 1 / (d[k] || 1e-9), a = (nodes[p + k] - o[k]) * i, b = (nodes[p + 4 + k] - o[k]) * i; near = Math.max(near, Math.min(a, b)); out = Math.min(out, Math.max(a, b)); }
    if (near > out) { n = nodes[p + 3]; continue; }
    const leaf = nodes[p + 7]; if (!leaf) { n++; continue; }
    for (let j = 0; j < (leaf & 7); j++) {
      const t = order[(leaf >> 3) + j], v = [...corners.slice(t * 9, t * 9 + 3)], e = sub(corners.slice(t * 9 + 3, t * 9 + 6), v), f = sub(corners.slice(t * 9 + 6, t * 9 + 9), v);
      const h = cross(d, f), det = dot(e, h); if (Math.abs(det) < 1e-12) continue;
      const s = sub(o, v).map((q) => q / det), x = dot(s, h), c = cross(s, e), y = dot(d, c), r = dot(f, c);
      if (x >= 0 && y >= 0 && x + y <= 1 && r > 1e-6 && r < far) { far = r; hit = t; }
    }
    n = nodes[p + 3];
  }
  return { t: far, hit, visits };
}
