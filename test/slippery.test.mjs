// Rain must punish careless driving: dry-weather speeds, and flat throttle out of slow corners.
import assert from 'node:assert/strict';
import { CIRCUITS } from '../src/circuits.js';
import { Track, HW, clamp } from '../src/track.js';
import { Race } from '../src/sim.js';
for (const def of CIRCUITS) {
  const T = new Track(def), out = {};
  for (const [name, wet, assists, careless] of [['dry careful', false, 'Off', false], ['wet careful', true, 'Off', false], ['wet, dry speeds', true, 'Off', true], ['wet full assists', true, 'Full', false]]) {
    const r = new Race(T, { mode: 'trial', team: 0, assists, difficulty: 'Pro', wet, tyre: 'I' }), c = r.player; let off = 0, slide = 0, n = 0;
    for (let t = 0; t < 100; t += 1 / 60, n++) {
      const s = c.s + 6 + c.v * 0.28, p = T.pose(s, T.lerp(T.line, s)); let dh = Math.atan2(p.x - c.x, p.z - c.z) - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const v = (careless ? T.lerp(T.vBrake, c.s + c.v * 0.1) : c.limitAt(c.s + c.v * 0.1)) * 0.9;
      r.update(1 / 60, { steer: clamp(dh * 7, -1, 1), analog: true, throttle: c.v < v ? 1 : 0, brake: c.v > v + 1 ? clamp((c.v - v) / 5, 0, 1) : 0 });
      if (Math.abs(c.lat) > HW + 1.15) off++; if (c.slip > 0.1) slide++;
    }
    out[name] = { off: off / n, slide: slide / n };
  }
  console.log(def.name, Object.entries(out).map(([k, v]) => `${k}: off track ${(v.off * 100).toFixed(1)}%, sliding ${(v.slide * 100).toFixed(1)}%`).join(' | '));
  assert(out['wet, dry speeds'].off > 0.03 && out['wet careful'].off < 0.02 && out['wet careful'].slide > out['dry careful'].slide);
}
console.log('Slippery checks passed.');
