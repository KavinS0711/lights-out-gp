// The ray tracer's tree must give the same answer as checking every triangle, only much faster.
import assert from 'node:assert/strict';
import { buildBVH, castRay } from '../src/bvh.js';

let seed = 5; const R = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const N = 3000, corners = new Float32Array(N * 9);
for (let t = 0; t < N; t++) { const c = [R() * 100, R() * 10, R() * 100]; for (let i = 0; i < 9; i++) corners[t * 9 + i] = c[i % 3] + (R() - 0.5) * 3; }
const tree = buildBVH(corners);
assert.deepEqual([...tree.order].sort((a, b) => a - b), Array.from({ length: N }, (_, i) => i), 'every triangle should be in the tree once');

// Checking every triangle: one single-triangle tree at a time
const single = (o, d) => { let t = Infinity; for (let i = 0; i < N; i++) { const r = castRay({ nodes: Float32Array.of(-1e4, -1e4, -1e4, -1, 1e4, 1e4, 1e4, 1), order: [i] }, corners, o, d); t = Math.min(t, r.t); } return t; };
let visits = 0, hits = 0; const RAYS = 150;
for (let i = 0; i < RAYS; i++) {
  const o = [R() * 100, R() * 10, R() * 100], v = [R() - 0.5, (R() - 0.5) * 0.3, R() - 0.5], l = Math.hypot(...v), d = v.map((q) => q / l), a = castRay(tree, corners, o, d), b = single(o, d);
  assert(a.t === b || Math.abs(a.t - b) < 1e-4, `ray ${i}: tree says ${a.t}, checking everything says ${b}`); visits += a.visits; hits += a.t < Infinity;
}
assert(hits > RAYS / 3 && visits / RAYS < N / 10);
console.log(`Ray tracing checks passed. ${RAYS} rays, ${(visits / RAYS).toFixed(0)} boxes each instead of ${N} triangles.`);
