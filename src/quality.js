// Keeps the game smooth. When frames run slow it first gives up things that are hard to notice, and only then
// a little sharpness. It judges by the typical frame, so one hiccup changes nothing, and it climbs back later.
export const LEVELS = [
  { rays: true, aa: 4, gi: 1, scale: 1 }, // rays: ray traced reflections
  { aa: 4, gi: 1, scale: 1 },
  { aa: 2, gi: 1, scale: 1 },
  { aa: 2, gi: 2, scale: 1 },   // gi: refresh bounced light every so many frames
  { aa: 2, gi: 2, scale: 0.88 },
  { aa: 2, gi: 2, scale: 0.78 },
  { aa: 2, gi: 2, scale: 0.67 },
];
const SLOW = 0.0205, FRAMES = 60, SETTLE = 1.5, FIRST_TRY = 12, LAST_TRY = 180; // seconds

export class Quality {
  constructor(level, apply) { this.level = Math.max(0, Math.min(LEVELS.length - 1, level | 0)); this.apply = apply; this.wait = FIRST_TRY; this.rest(); }

  /** Ignore the next moments: a race is loading or something just changed. */
  rest() { this.skip = SETTLE; this.times = []; this.good = 0; }

  set(level) { this.level = level; this.rest(); this.apply(LEVELS[level], level); }

  frame(dt) {
    if (dt > 0.25) { this.rest(); return; } // the tab was hidden
    if (this.skip > 0) { this.skip -= dt; return; }
    this.times.push(dt); this.good += dt;
    if (this.times.length < FRAMES) return;
    const typical = this.times.sort((a, b) => a - b)[FRAMES >> 1]; this.times = [];
    if (typical > SLOW) {
      if (this.trying) this.wait = Math.min(LAST_TRY, this.wait * 2.5); // that step up was too much, so leave it longer
      this.trying = false; this.good = 0;
      if (this.level < LEVELS.length - 1) this.set(this.level + 1);
    } else {
      if (this.good > 6) this.trying = false;
      if (this.level > 0 && this.good > this.wait) { this.set(this.level - 1); this.trying = true; }
    }
  }
}
