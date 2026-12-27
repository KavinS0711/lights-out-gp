// Picture quality: ignore hiccups, step down when slow, and climb back when things improve.
import assert from 'node:assert/strict';
import { LEVELS, Quality } from '../src/quality.js';

const play = (q, seconds, ms) => { for (let t = 0, i = 0; t < seconds; i++) { const d = ms(q.level, i) / 1000; q.frame(d); t += d; } return q; };
const make = (level = 0) => { const q = new Quality(level, () => { q.changes++; }); q.changes = 0; return q; };

assert.equal(play(make(), 120, (l, i) => (i % 40 === 0 ? 120 : 16)).level, 0, 'hiccups should not lower the quality');
assert.equal(play(make(), 60, () => 40).level, LEVELS.length - 1, 'a slow machine should end on the lightest level');
assert.equal(play(make(LEVELS.length - 1), 90, () => 10).level, 0, 'a fast machine should climb back to full quality');
const edge = play(make(), 600, (l) => (l < 2 ? 25 : 16)); // level 2 is just right
assert(edge.changes < 20, `should settle rather than flip back and forth (${edge.changes} changes in 10 minutes)`);
assert(LEVELS.slice(0, 3).every((l) => l.scale === 1) && Math.min(...LEVELS.map((l) => l.scale)) >= 0.65, 'sharpness goes last, and never far');
console.log('Quality checks passed.');
