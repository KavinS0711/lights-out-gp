// Keyboard steering: the newest key wins, nothing sticks, and a drifting gamepad cannot take over.
import assert from 'node:assert/strict';

const on = {}; let pads = [];
globalThis.addEventListener = (n, f) => { on[n] = f; };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { Input } = await import('../src/input.js');
const input = new Input(() => {}); input.active = true;
const press = (code, key = '') => on.keydown({ code, key, preventDefault() {} }), lift = (code) => on.keyup({ code }), steer = () => input.read(1).steer; // 1 second, so earlier taps have run out

press('KeyA', 'a'); assert.equal(steer(), 1);
press('KeyD', 'd'); assert.equal(steer(), -1, 'D pressed while A is still down should steer right');
press('KeyA', 'a'); assert.equal(steer(), -1, 'key repeat should not count as a new press');
lift('KeyD'); assert.equal(steer(), 1, 'letting go of D should return to A');
lift('KeyA'); assert.equal(steer(), 0);
press('KeyD', 'D'); on.blur(); assert.equal(steer(), 0, 'keys should not stick when the window loses focus');
press('KeyQ', 'a'); assert.equal(steer(), 1, 'the letter A should work on other keyboard layouts'); lift('KeyQ');
pads = [{ connected: true, mapping: 'standard', axes: [0.3], buttons: [] }];
assert(steer() < 0, 'the stick should steer on its own'); press('KeyA', 'a'); assert.equal(steer(), 1, 'the keys should beat a drifting stick');
lift('KeyA'); pads = []; input.read(1);
press('KeyD', 'd'); lift('KeyD'); assert.equal(input.read(0.05).steer, -1, 'a tap shorter than one frame should still count'); input.read(0.05); assert.equal(input.read(0.05).steer, 0, 'and then end');

// Tapping and holding must really move the car, on every assist setting and at low frame rates too
const { CIRCUITS } = await import('../src/circuits.js'), { Track } = await import('../src/track.js'), { Race } = await import('../src/sim.js');
const track = new Track(CIRCUITS[0]), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function drive(assists, code, hold, fps) {
  const race = new Race(track, { mode: 'trial', team: 0, tyre: 'M', assists }), p = race.player, dt = 1 / fps; input.down.clear(); input.held(); press('KeyW', 'w');
  for (let i = 0; i < 40 * fps && p.v < 45; i++) race.update(dt, input.read(dt));
  assert(p.v >= 45); const lat = p.lat, h = p.h - track.pose(p.s).h; press(code, code[3].toLowerCase());
  if (hold < dt) lift(code); // pressed and released between two frames
  for (let t = 0; t < 1; t += dt) { if (t >= hold) lift(code); race.update(dt, input.read(dt)); }
  lift('KeyW'); return { moved: p.lat - lat, turned: wrap(p.h - track.pose(p.s).h - h) * 57.3 };
}
let least = 9;
for (const assists of ['Full', 'Line', 'Off']) for (const fps of [30, 60, 144]) for (const hold of [0.001, 0.12, 0.6]) {
  const a = drive(assists, 'KeyA', hold, fps), d = drive(assists, 'KeyD', hold, fps), label = `${assists}, ${fps} fps, ${hold} s`;
  assert(a.moved > 0.7, `A should go left (${label}): ${a.moved.toFixed(2)} m`); assert(d.moved < -0.7, `D should go right (${label}): ${d.moved.toFixed(2)} m`); least = Math.min(least, a.moved, -d.moved);
}
console.log(`The lightest tap moves the car ${least.toFixed(1)} m within a second.`);
console.log('Input checks passed.');
