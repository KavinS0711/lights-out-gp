// Suspension. Every wheel is a mass on a stiff tyre spring, tied to the car body by its own spring and damper.
// The body can heave, pitch and roll. Bumps, kerbs, braking, cornering and downforce all push on that system,
// and what you see is where the springs end up. It is for looks only: grip is worked out in sim.js.
import { HW, KERB } from './track.js';

export const WHEELS = [[0.8, 1.75, 1], [-0.8, 1.75, 1], [0.76, -1.65, 0], [-0.76, -1.65, 0]]; // x, z, front
const BODY = 620, PITCH = 950, ROLL = 170, WHEEL = 26; // kg and kg m2
const SPRING = 62000, DAMP = 2700, BUMP = 1700, BAR = 210000, TYRE = 260000, TYRE_DAMP = 900; // N/m, N s/m and N m/rad
const CG = 0.3, G = 9.81, STEP = 1 / 500;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Where each circuit has kerbs, as [first node, length, side]. */
export function kerbs(track) {
  return (track.kerbs ||= track.corners.flatMap((c) => {
    const len = c.to - c.from, out = Math.round(len * 0.25), list = [[c.from - 3, len + 6, c.sign]];
    if (c.k > 1 / 130) list.push([c.to - out, out + 14, -c.sign], [c.from - 12, 14, -c.sign]);
    return list;
  }));
}
function kerbMap(track) {
  if (track.kerbMap) return track.kerbMap;
  const m = { 1: new Uint8Array(track.N), '-1': new Uint8Array(track.N) };
  for (const [from, len, side] of kerbs(track)) for (let q = 1; q < len; q++) m[side < 0 ? -1 : 1][(((from + q) % track.N) + track.N) % track.N] = 1;
  return (track.kerbMap = m);
}

// Smooth bumps along the road, different for the left and right wheels
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const noise = (x) => { const i = Math.floor(x), f = x - i; return hash(i) + (hash(i + 1) - hash(i)) * f * f * (3 - 2 * f) - 0.5; };

/** Height of the surface under a wheel, in metres above the ideal road. */
export function bump(track, s, lat) {
  const a = Math.abs(lat), side = lat > 0 ? 1 : -1, lane = side * 37;
  let h = noise(s / 5 + lane) * 0.007 + noise(s / 1.3 + lane) * 0.0025;
  if (a > HW - 0.1) {
    const i = ((Math.floor(s / track.ds) % track.N) + track.N) % track.N;
    if (a < HW + KERB && kerbMap(track)[side][i]) h += clamp((a - HW + 0.1) / 0.25, 0, 1) * (0.03 + 0.007 * Math.sin(s * 5.2));
    else h += clamp((a - HW) / 0.6, 0, 1) * (noise(s / 2.2 + lane) * 0.06 + noise(s / 0.7 + lane) * 0.022);
  }
  return h;
}

export class Suspension {
  constructor() {
    this.y = this.vy = this.pitch = this.vp = this.roll = this.vr = 0; // body, measured from its resting height
    this.wheels = WHEELS.map(([x, z]) => ({ x, z, y: 0, v: 0, road: 0, load: 1 })); // load: 1 when parked, 0 in the air
  }

  step(c, track, dt) {
    const v = Math.abs(c.v), n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n, turn = clamp(c.latAcc || 0, -48, 48), push = clamp(c.longAcc || 0, -50, 25);
    const down = Math.min(6200, v * v * 0.85), still = v < 0.3, rest = (BODY / 4 + WHEEL) * G;
    for (let k = 1; k <= n; k++) {
      const s = c.s - c.v * (dt - h * k);
      let fy = -down, fp = -push * BODY * CG, fr = turn * BODY * CG - BAR * this.roll;
      for (const w of this.wheels) {
        w.road = still ? w.road * 0.99 : bump(track, s + w.z, c.lat + w.x);
        const gap = w.y - (this.y + w.x * this.roll - w.z * this.pitch), rate = w.v - (this.vy + w.x * this.vr - w.z * this.vp);
        const spring = gap * SPRING + rate * (rate > 0 ? BUMP : DAMP), tyre = Math.max(-rest, (w.road - w.y) * TYRE - w.v * TYRE_DAMP); // a tyre can push, not pull
        w.v += (tyre - spring) / WHEEL * h; w.load += (1 + tyre / rest - w.load) * Math.min(1, h * 90);
        fy += spring; fr += spring * w.x; fp -= spring * w.z;
      }
      this.vy += fy / BODY * h; this.vp += fp / PITCH * h; this.vr += fr / ROLL * h;
      this.y += this.vy * h; this.pitch += this.vp * h; this.roll += this.vr * h;
      for (const w of this.wheels) w.y += w.v * h;
      if (this.y < -0.045) { this.y = -0.045; this.vy = Math.abs(this.vy) * 0.2; } // the floor touches the road
    }
  }
}
