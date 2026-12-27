// The car body has to settle, lean the right way and never shake itself apart.
import assert from 'node:assert/strict';
import { CIRCUITS } from '../src/circuits.js';
import { Track, HW } from '../src/track.js';
import { Suspension, kerbs } from '../src/suspension.js';

const T = new Track(CIRCUITS[0]);
const run = (state, seconds, dt = 1 / 60) => {
  const m = new Suspension(), c = { s: 50, lat: 0, v: 0, latAcc: 0, longAcc: 0, ...state }; let top = 0;
  for (let t = 0; t < seconds; t += dt) { c.s += c.v * dt; m.step(c, T, dt); if (t > 0.5) top = Math.max(top, Math.abs(m.y), ...m.wheels.map((w) => Math.abs(w.y))); }
  return { m, top };
};
const parked = run({}, 2).m; assert(Math.abs(parked.y) < 1e-3 && Math.abs(parked.pitch) < 1e-3);
assert(run({ v: 60, longAcc: -45 }, 1).m.pitch > 0.004, 'nose should dip under braking');
assert(run({ v: 60, longAcc: 15 }, 1).m.pitch < 0, 'nose should lift under power');
assert(run({ v: 60, latAcc: 40 }, 1).m.roll > 0.01, 'body should lean out of a left turn');
assert(run({ v: 85 }, 1).m.y < -0.012, 'downforce should press the car down');
const [from, len, side] = kerbs(T).reduce((a, b) => (b[1] > a[1] ? b : a));
const road = run({ v: 40, s: from * T.ds }, len * T.ds / 40).top, kerb = run({ v: 40, s: from * T.ds, lat: side * HW }, len * T.ds / 40).top;
assert(kerb > road * 1.3, `kerbs should bump the car (${kerb.toFixed(4)} m against ${road.toFixed(4)} m)`);
for (const dt of [1 / 144, 1 / 60, 1 / 20]) { const { top } = run({ v: 80, lat: HW + 4, latAcc: 45, longAcc: -48 }, 4, dt); assert(top < 0.25, `unstable at dt ${dt}: ${top}`); }
console.log(`Suspension checks passed. Travel: ${(road * 1000).toFixed(0)} mm on the road, ${(kerb * 1000).toFixed(0)} mm on a kerb.`);
