// Keyboard steering: the newest key wins, nothing sticks, and a drifting gamepad cannot take over.
import assert from 'node:assert/strict';

const on = {}; let pads = [];
globalThis.addEventListener = (n, f) => { on[n] = f; };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { Input } = await import('../src/input.js');
const input = new Input(() => {}); input.active = true;
const press = (code, key = '') => on.keydown({ code, key, preventDefault() {} }), lift = (code) => on.keyup({ code }), steer = () => input.read().steer;

press('KeyA', 'a'); assert.equal(steer(), 1);
press('KeyD', 'd'); assert.equal(steer(), -1, 'D pressed while A is still down should steer right');
press('KeyA', 'a'); assert.equal(steer(), -1, 'key repeat should not count as a new press');
lift('KeyD'); assert.equal(steer(), 1, 'letting go of D should return to A');
lift('KeyA'); assert.equal(steer(), 0);
press('KeyD', 'D'); on.blur(); assert.equal(steer(), 0, 'keys should not stick when the window loses focus');
press('KeyQ', 'a'); assert.equal(steer(), 1, 'the letter A should work on other keyboard layouts'); lift('KeyQ');
pads = [{ connected: true, mapping: 'standard', axes: [0.3], buttons: [] }];
assert(steer() < 0, 'the stick should steer on its own'); press('KeyA', 'a'); assert.equal(steer(), 1, 'the keys should beat a drifting stick');
console.log('Input checks passed.');
