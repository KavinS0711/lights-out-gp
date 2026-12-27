// Brakes heat up in a big stop, cool down on the straight, and stay cold while cruising.
import assert from 'node:assert/strict';
import { brakeHeat } from '../src/brakes.js';

const run = (heat, seconds, v, a, wet = false) => { for (let t = 0; t < seconds; t += 1 / 60) { heat = brakeHeat(heat, v, a, wet, 1 / 60); v = Math.max(0, v + (a < -7 ? a : 0) / 60); } return heat; };
const stop = run(0, 1.4, 88, -45), cooled = run(stop, 8, 75, 5);
assert(stop > 0.6 && stop <= 1, `a big stop should glow (${stop.toFixed(2)})`);
assert(cooled < 0.1, `discs should cool on a straight (${cooled.toFixed(2)})`);
assert(run(0, 20, 70, -3) === 0, 'cruising should not heat the brakes');
assert(run(stop, 2, 75, 5, true) < run(stop, 2, 75, 5), 'rain should cool them faster');
console.log(`Brake checks passed. One big stop reaches ${stop.toFixed(2)}, and 8 s later ${cooled.toFixed(2)}.`);
