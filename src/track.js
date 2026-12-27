// Track geometry and racing-line maths. No rendering here, so it runs headless in tests.
// Conventions: heading h points along (sin h, cos h) in (x, z). "Left" is positive:
// left = (cos h, -sin h), and positive curvature turns left.
export const HW = 7;            // half track width (m)
export const KERB = 1.3;        // kerb width beyond the white line
export const G = 9.81;
export const AERO = 0.003;      // downforce coefficient
export const MU = 1.75;
export const WET_REF = 0.7;     // grip the rain speed table is worked out for
export const DRAG = 0.00118;
export const POWER = 900;       // engine power per unit mass

const mod = (a, n) => ((a % n) + n) % n;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

function buildPolyline(def) {
  const P = def.pts.map(([x, z, r, y]) => ({ x: x * def.scale, z: z * def.scale, r: r * def.scale, y }));
  const n = P.length;
  const a = P[0], b = P[1], f = def.startFrac;
  const out = [{ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, y: a.y }];
  for (let j = 1; j <= n; j++) {
    const p = P[j % n], q = P[(j - 1) % n], w = P[(j + 1) % n];
    const l1 = Math.hypot(q.x - p.x, q.z - p.z), l2 = Math.hypot(w.x - p.x, w.z - p.z);
    const u = { x: (q.x - p.x) / l1, z: (q.z - p.z) / l1 }, v = { x: (w.x - p.x) / l2, z: (w.z - p.z) / l2 };
    const ang = Math.acos(clamp(u.x * v.x + u.z * v.z, -1, 1)); // interior angle
    const t = p.r / Math.tan(ang / 2);
    if (t > l1 * 0.62 || t > l2 * 0.62) throw new Error(`${def.id}: corner ${j} radius too large`);
    const bl = Math.hypot(u.x + v.x, u.z + v.z), d = p.r / Math.sin(ang / 2);
    const c = { x: p.x + (u.x + v.x) / bl * d, z: p.z + (u.z + v.z) / bl * d };
    const a0 = Math.atan2(p.z + u.z * t - c.z, p.x + u.x * t - c.x);
    let da = Math.atan2(p.z + v.z * t - c.z, p.x + v.x * t - c.x) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const steps = Math.max(4, Math.ceil(Math.abs(da) * p.r / 2));
    for (let i = 0; i <= steps; i++) {
      const g = a0 + da * i / steps;
      out.push({ x: c.x + Math.cos(g) * p.r, z: c.z + Math.sin(g) * p.r, y: p.y });
    }
  }
  return out;
}

function resample(pts, ds) {
  const n = pts.length, cum = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const L = cum[n], N = Math.round(L / ds), out = [];
  for (let i = 0, j = 0; i < N; i++) {
    const s = i * L / N;
    while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), a = pts[j], b = pts[(j + 1) % n];
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t });
  }
  return { pts: out, L };
}

function blur(arr, passes) {
  let a = Float64Array.from(arr), n = a.length;
  for (let p = 0; p < passes; p++) {
    const b = new Float64Array(n);
    for (let i = 0; i < n; i++) b[i] = (a[(i + n - 1) % n] + 2 * a[i] + a[(i + 1) % n]) / 4;
    a = b;
  }
  return a;
}

export class Track {
  constructor(def) {
    this.def = def;
    let r = resample(buildPolyline(def), 3);
    const sx = blur(r.pts.map((p) => p.x), 12), sz = blur(r.pts.map((p) => p.z), 12);
    r = resample(r.pts.map((p, i) => ({ x: sx[i], z: sz[i], y: p.y })), 3);
    const N = this.N = r.pts.length;
    this.L = r.L;
    this.ds = r.L / N;
    this.x = Float64Array.from(r.pts, (p) => p.x);
    this.z = Float64Array.from(r.pts, (p) => p.z);
    this.y = blur(r.pts.map((p) => p.y), 260);
    this.h = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const a = (i + N - 1) % N, b = (i + 1) % N;
      let h = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
      if (i) while (h - this.h[i - 1] > Math.PI) h -= 2 * Math.PI;
      if (i) while (h - this.h[i - 1] < -Math.PI) h += 2 * Math.PI;
      this.h[i] = h;
    }
    const k = new Float64Array(N);
    for (let i = 0; i < N; i++) k[i] = (this.h[i + 1] - this.h[i]) / this.ds;
    this.k = blur(k, 3);
    this._pits();
    this._walls();
    this._line();
    this._profile();
    this._features();
  }

  _pits() {
    this.pitSide = this.def.pitSide;
    this.pitIn = -210; this.pitOut = 130; this.pitRamp = 50;
    this.pitLatC = HW + 8;
  }

  // Signed distance from the start line, in [-L/2, L/2).
  rel(s) { s = mod(s, this.L); return s >= this.L / 2 ? s - this.L : s; }
  boxRel(team, second) { return -90 + team * 26 + (second ? 8 : 0); }

  // 0 on the track edge, 1 fully in the pit lane.
  pitBlend(rel) {
    return Math.min(smooth((rel - this.pitIn) / this.pitRamp), smooth((this.pitOut - rel) / this.pitRamp));
  }

  _walls() {
    const N = this.N, base = HW + 12;
    const make = (sign) => {
      const w = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const k = this.k[i] * sign; // > 0 when this side is the inside of the corner
        w[i] = Math.max(HW + 2.5, k > 1e-4 ? Math.min(base, 0.8 / k) : base);
      }
      const m = new Float64Array(N);
      for (let i = 0; i < N; i++) { let v = 99; for (let j = -4; j <= 4; j++) v = Math.min(v, w[(i + j + N) % N]); m[i] = v; }
      return blur(m, 6);
    };
    this.wallL = make(1); this.wallR = make(-1);
    const w = this.pitSide > 0 ? this.wallL : this.wallR;
    for (let i = 0; i < N; i++) {
      const rel = this.rel(i * this.ds);
      const b = Math.min(smooth((rel - this.pitIn + 30) / 30), smooth((this.pitOut + 30 - rel) / 30));
      w[i] = w[i] * (1 - b) + (HW + 12.5) * b;
    }
  }

  // How far a manually driven car can go on one side; the pit lane is closed to it.
  limit(s, side) {
    const w = this.lerp(side > 0 ? this.wallL : this.wallR, s) - 1.05;
    if (side !== this.pitSide) return w;
    const rel = this.rel(s);
    const b = Math.min(smooth((rel - this.pitIn - 20) / 40), smooth((this.pitOut - 20 - rel) / 40));
    return w * (1 - b) + (HW + 2.2) * b;
  }

  _line() {
    const N = this.N, lim = HW - 1.6;
    let prev = null, prevStride = 0;
    for (const stride of [12, 6, 3, 1]) {
      const M = Math.floor(N / stride), n = new Float64Array(M);
      const idx = Array.from({ length: M }, (_, i) => Math.round(i * N / M) % N);
      if (prev) for (let i = 0; i < M; i++) {
        const f = i / M * prev.length, a = Math.floor(f), t = f - a;
        n[i] = prev[a % prev.length] * (1 - t) + prev[(a + 1) % prev.length] * t;
      }
      const nx = idx.map((i) => Math.cos(this.h[i])), nz = idx.map((i) => -Math.sin(this.h[i]));
      const X = idx.map((i, j) => this.x[i] + nx[j] * n[j]), Z = idx.map((i, j) => this.z[i] + nz[j] * n[j]);
      const it = stride === 1 ? 60 : 700;
      for (let q = 0; q < it; q++) for (let i = 0; i < M; i++) {
        const a = (i + M - 1) % M, b = (i + 1) % M, a2 = (i + M - 2) % M, b2 = (i + 2) % M;
        const tx = (4 * (X[a] + X[b]) - X[a2] - X[b2]) / 6, tz = (4 * (Z[a] + Z[b]) - Z[a2] - Z[b2]) / 6;
        const cx = this.x[idx[i]], cz = this.z[idx[i]];
        n[i] = clamp((tx - cx) * nx[i] + (tz - cz) * nz[i], -lim, lim);
        X[i] = cx + nx[i] * n[i]; Z[i] = cz + nz[i] * n[i];
      }
      prev = n; prevStride = stride;
    }
    this.line = blur(prev, 4);
    const X = new Float64Array(N), Z = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      X[i] = this.x[i] + Math.cos(this.h[i]) * this.line[i];
      Z[i] = this.z[i] - Math.sin(this.h[i]) * this.line[i];
    }
    const k = new Float64Array(N);
    this.lineDs = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i + N - 2) % N, b = (i + 2) % N;
      const h1 = Math.atan2(X[i] - X[a], Z[i] - Z[a]), h2 = Math.atan2(X[b] - X[i], Z[b] - Z[i]);
      let d = h2 - h1; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      k[i] = d / (Math.hypot(X[b] - X[a], Z[b] - Z[a]) / 2);
      this.lineDs[i] = Math.hypot(X[(i + 1) % N] - X[i], Z[(i + 1) % N] - Z[i]);
    }
    this.lineK = blur(k, 4);
  }

  /** Highest speed at each point that still lets a car with this much grip corner and brake in time. */
  _limits(mu) {
    const N = this.N, v = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const k = Math.abs(this.lineK[i]);
      v[i] = k <= mu * AERO + 1e-5 ? 105 : Math.min(105, Math.sqrt(mu * G / (k - mu * AERO)));
    }
    for (let i = 2 * N - 1; i >= 0; i--) {
      const a = i % N, b = (i + 1) % N;
      const br = Math.min(mu * (G + AERO * v[b] * v[b]), 46) * 0.86;
      v[a] = Math.min(v[a], Math.sqrt(v[b] * v[b] + 2 * br * this.lineDs[a]));
    }
    return v;
  }

  _profile() {
    const N = this.N, v = this._limits(MU * 0.96);
    this.vBrake = Float64Array.from(v); // corner and braking limits only
    this.vWet = this._limits(MU * 0.96 * WET_REF);
    for (let i = 0; i < 2 * N; i++) {
      const a = i % N, b = (i + 1) % N;
      const ac = Math.min(13, POWER / Math.max(v[a], 12)) - DRAG * v[a] * v[a];
      v[b] = Math.min(v[b], Math.sqrt(Math.max(1, v[a] * v[a] + 2 * ac * this.lineDs[a])));
    }
    this.v = v;
    let t = 0;
    for (let i = 0; i < N; i++) t += this.lineDs[i] / v[i];
    this.idealLap = t;
  }

  _features() {
    const N = this.N;
    this.corners = [];
    let start = 0;
    while (Math.abs(this.k[start]) > 1 / 170) start++;
    for (let q = 0, cur = null; q <= N; q++) {
      const i = (start + q) % N, k = this.k[i], sign = Math.abs(k) > 1 / 170 ? Math.sign(k) : 0;
      if (cur && sign !== cur.sign) { this.corners.push(cur); cur = null; }
      if (sign) { cur = cur || { from: start + q, sign, k: 0 }; cur.to = start + q; cur.k = Math.max(cur.k, Math.abs(k)); }
    }
    this.corners = this.corners.filter((c) => c.to - c.from > 4);

    this.trapL = new Uint8Array(N); this.trapR = new Uint8Array(N);
    for (const c of this.corners) if (c.k > 1 / 95) {
      const arr = c.sign > 0 ? this.trapR : this.trapL;
      for (let i = c.from - 4; i < c.to + 10; i++) {
        const j = mod(i, N), rel = this.rel(j * this.ds);
        if (rel < this.pitIn - 40 || rel > this.pitOut + 40) arr[j] = 1;
      }
    }

    // DRS zones: the two longest straights, ending where braking starts.
    const runs = [];
    for (let j = 0; j < this.corners.length; j++) {
      const a = this.corners[j].to, b = this.corners[(j + 1) % this.corners.length].from;
      runs.push({ a, len: mod(b - a, N) });
    }
    runs.sort((p, q) => q.len - p.len);
    this.drs = runs.slice(0, 2).filter((r) => r.len * this.ds > 220).map((r) => {
      let e = r.a + r.len;
      while (e > r.a && this.v[mod(e, N)] < this.v[mod(e - 1, N)]) e--;
      const from = r.a * this.ds + 60, to = e * this.ds;
      return { from: mod(from, this.L), len: to - from };
    }).filter((z) => z.len > 120);
  }

  inDrs(s) { return this.drs.findIndex((z) => mod(s - z.from, this.L) < z.len); }

  lerp(arr, s) {
    const f = mod(s, this.L) / this.ds, i = Math.floor(f), t = f - i, N = this.N;
    return arr[i % N] * (1 - t) + arr[(i + 1) % N] * t;
  }

  pose(s, lat = 0, out = {}) {
    const f = mod(s, this.L) / this.ds, i = Math.floor(f) % this.N, t = f - Math.floor(f), j = (i + 1) % this.N;
    const h = this.h[i] * (1 - t) + this.h[i + 1] * t;
    out.h = h;
    out.x = this.x[i] * (1 - t) + this.x[j] * t + Math.cos(h) * lat;
    out.z = this.z[i] * (1 - t) + this.z[j] * t - Math.sin(h) * lat;
    out.y = this.y[i] * (1 - t) + this.y[j] * t;
    out.pitch = Math.atan2(this.y[j] - this.y[i], this.ds);
    return out;
  }

  // Project a world position to (s, lat), searching near a known s.
  project(x, z, near) {
    const N = this.N, c = Math.round(mod(near, this.L) / this.ds);
    let best = 1e12, bi = 0;
    for (let q = -10; q <= 10; q++) {
      const i = mod(c + q, N), d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < best) { best = d; bi = i; }
    }
    let s = bi * this.ds;
    const p = {};
    for (let q = 0; q < 2; q++) {
      this.pose(s, 0, p);
      const k = this.k[bi], dx = x - p.x, dz = z - p.z;
      const lat = dx * Math.cos(p.h) - dz * Math.sin(p.h);
      s += (dx * Math.sin(p.h) + dz * Math.cos(p.h)) / Math.max(0.3, 1 - lat * k);
    }
    this.pose(s, 0, p);
    return { s: mod(s, this.L), lat: (x - p.x) * Math.cos(p.h) - (z - p.z) * Math.sin(p.h) };
  }
}

export { mod, clamp, smooth };
