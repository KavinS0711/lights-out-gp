// Headless checks: circuits are sane, a bot can lap as the player, and full races finish.
import assert from 'node:assert/strict';
import { CIRCUITS } from '../src/circuits.js';
import { Track, HW, clamp } from '../src/track.js';
import { Race } from '../src/sim.js';

// Drives the player's physics through ordinary inputs, following the racing line.
function bot(race, skill = 0.93) {
  const c = race.player, T = race.track;
  const p = T.pose(c.s + 6 + c.v * 0.28, 0);
  const lat = T.lerp(T.line, c.s + 6 + c.v * 0.28);
  const tx = p.x + Math.cos(p.h) * lat - c.x, tz = p.z - Math.sin(p.h) * lat - c.z;
  let dh = Math.atan2(tx, tz) - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const v = (c.wet ? c.limitAt(c.s + c.v * 0.1) * 0.97 : T.lerp(T.vBrake, c.s + c.v * 0.1)) * skill;
  return { steer: clamp(dh * 7, -1, 1), analog: true, throttle: c.v < v ? 1 : 0, brake: c.v > v + 1 ? clamp((c.v - v) / 5, 0, 1) : 0, drs: true, ers: true };
}

const only = process.argv[2], wet = process.argv[3] === 'wet'; // optional circuit id and weather, so they can be tested in parallel
const rain = { wet, ...(wet && { tyre: 'I' }) };
for (const def of CIRCUITS.filter((c) => !only || c.id === only)) {
  const T = new Track(def);
  let near = Infinity;
  for (let i = 0; i < T.N; i += 3) for (let j = i + 40; j < T.N; j += 3) {
    if (T.N - (j - i) < 40) continue;
    near = Math.min(near, Math.hypot(T.x[i] - T.x[j], T.z[i] - T.z[j]));
  }
  assert(near > 2 * HW + 20, `${def.id}: track runs too close to itself (${near.toFixed(0)} m)`);
  assert(T.drs.length >= 1);
  for (const [s, lat] of [[10, 3], [T.L * 0.37, -5], [T.L * 0.8, 6], [T.L - 0.5, 0]]) {
    const p = T.pose(s, lat), q = T.project(p.x, p.z, s + 8);
    assert(Math.abs(T.rel(q.s - s)) < 0.4 && Math.abs(q.lat - lat) < 0.2, `${def.id}: projection`);
  }
  console.log(`${def.name}: ${(T.L / 1000).toFixed(2)} km, ideal ${T.idealLap.toFixed(1)}s, ${T.corners.length} corners, vmin ${(Math.min(...T.v) * 3.6) | 0}, vmax ${(Math.max(...T.v) * 3.6) | 0} km/h, self-gap ${near.toFixed(0)} m, DRS ${T.drs.map((z) => z.len | 0)}`);

  const tt = new Race(T, { mode: 'trial', team: 0, assists: 'Line', difficulty: 'Pro', ...rain });
  let off = 0;
  for (let t = 0; t < 260 && tt.player.laps < 3; t += 1 / 60) { tt.update(1 / 60, bot(tt)); if (tt.player.offFlag) off++; }
  assert(tt.player.laps >= 3, `${def.id}: bot failed to lap (dist ${tt.player.dist})`);
  console.log(`   trial bot best ${tt.player.best.toFixed(2)}s, frames off track ${off}`);

  // A beginner on a keyboard: throttle held flat, steering only full left, full right or nothing.
  const kb = new Race(T, { mode: 'trial', team: 0, assists: 'Full', difficulty: 'Pro', ...rain });
  let kbOff = 0;
  for (let t = 0; t < 300 && kb.player.laps < 3; t += 1 / 60) {
    const b = bot(kb); kb.update(1 / 60, { steer: Math.abs(b.steer) > 0.25 ? Math.sign(b.steer) : 0, throttle: 1, brake: 0 });
    if (Math.abs(kb.player.lat) > HW + 1.15) kbOff++;
  }
  assert(kb.player.laps >= 3, `${def.id}: keyboard driver failed to lap`);
  console.log(`   keyboard with full assists best ${kb.player.best.toFixed(2)}s, frames off track ${kbOff}`);

  for (const [laps, difficulty] of [[3, 'Rookie'], [5, 'Pro'], [5, 'Ace']]) {
    const r = new Race(T, { mode: 'race', laps, team: 1, grid: 10, tyre: 'S', difficulty, assists: 'Full', ...rain });
    const count = {};
    let passes = 0, prev = r.order.map((c) => c.id).join();
    for (let t = 0; t < 1200 && r.cars.some((c) => !c.finished); t += 1 / 60) {
      if (r.player.laps === 2 && laps === 5 && !r.player.stops) { r.player.pitReq = true; r.player.nextTyre = wet ? 'W' : 'M'; }
      r.update(1 / 60, bot(r));
      const now = r.order.map((c) => c.id).join(); if (now !== prev) { passes++; prev = now; }
      for (const e of r.events.splice(0)) count[e.type] = (count[e.type] || 0) + 1;
      for (const c of r.cars) assert(Number.isFinite(c.x + c.v + c.h), 'NaN in car state');
    }
    assert(r.cars.every((c) => c.finished), `${def.id}: race never finished`);
    if (laps === 5) assert.equal(r.player.stops, 1, 'player pit stop');
    const res = r.results();
    console.log(`   ${laps} laps ${difficulty}: you P${res.find((x) => x.car.player).pos}, winner ${res[0].t.toFixed(1)}s, P10 +${res[9].gap.toFixed(1)}s, AI best ${Math.min(...r.cars.filter((c) => !c.player).map((c) => c.best)).toFixed(2)}, stops ${r.cars.map((c) => c.stops).join('')}, order changes ${passes}`, JSON.stringify(count));
  }
}
// Braking from 200 km/h: rain must stretch it, and slicks must be worst.
const stop = (tyre, isWet) => {
  const T = new Track(CIRCUITS[0]), q = new Race(T, { mode: 'trial', team: 0, assists: 'Off', difficulty: 'Pro', wet: isWet, tyre }), c = q.player;
  c.place(100, 0, 55.6); const from = c.dist;
  for (let i = 0; i < 1200 && c.v > 0.5; i++) q.update(1 / 60, { steer: 0, throttle: 0, brake: 1 });
  return c.dist - from;
};
const d = [stop('S', false), stop('I', true), stop('W', true), stop('S', true)];
console.log('Stopping from 200 km/h: dry ' + d[0].toFixed(0) + ' m, inter ' + d[1].toFixed(0) + ' m, wet tyre ' + d[2].toFixed(0) + ' m, slick in rain ' + d[3].toFixed(0) + ' m');
assert(d[1] > d[0] * 1.2 && d[3] > d[1] * 1.2);
console.log('All simulation checks passed.');
