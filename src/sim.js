// Race simulation: player physics, AI drivers, collisions, tyres, pit stops, rules.
import { HW, KERB, G, AERO, MU, DRAG, POWER, WET_REF, mod, clamp, smooth } from './track.js';
import { puddleAt } from './puddles.js';
import { TEAMS, COMPOUNDS } from './circuits.js';

export const CAR_L = 5.3, CAR_W = 1.95;
const GEAR_TOP = [21, 32, 43, 54, 65, 76, 87, 120];
const PIT_SPEED = 22.2;
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const DIFFICULTY = { Rookie: 0.875, Pro: 0.93, Ace: 0.975 };

export class Car {
  constructor(track, o) {
    Object.assign(this, {
      track, x: 0, y: 0, z: 0, h: 0, pitch: 0, vx: 0, vz: 0, v: 0, s: 0, lat: 0, dist: 0,
      steer: 0, yaw: 0, throttle: 0, brake: 0, gear: 1, rpm: 0.3, slip: 0, latAcc: 0, longAcc: 0,
      tyre: 'M', wear: 0, damage: 0, ers: 1, ersOn: false, drsOk: false, drsOpen: false, tow: 0,
      off: 0, latVel: 0, manual: false, pit: null, pitReq: false, stops: 0,
      finished: false, time: 0, penalty: 0, lapStart: 0, laps: 0, best: Infinity, last: 0, marks: [],
      surface: 'road', contact: 0, warnings: 0, offTime: 0, lapValid: true, drsZone: -1, pace: 0.95, react: 0, wet: false, water: 0, aqua: 0, mood: Math.random() * 100,
    }, o);
  }

  get grip() {
    return (this.wet ? COMPOUNDS[this.tyre].wet : COMPOUNDS[this.tyre].grip) * (1 - 0.06 * this.wear - 0.22 * Math.max(0, this.wear - 0.7) / 0.3) * (1 - 0.2 * this.damage);
  }

  /** Fastest safe speed at s with the grip this car has now. */
  limitAt(s) { const T = this.track; return this.wet ? T.lerp(T.vWet, s) * Math.sqrt(this.grip / WET_REF) : T.lerp(T.vBrake, s) * Math.sqrt(this.grip); }

  place(dist, lat, v = 0) {
    this.dist = dist; this.s = mod(dist, this.track.L); this.lat = lat; this.v = v;
    this.off = lat - this.track.lerp(this.track.line, this.s);
    const p = this.track.pose(this.s, lat);
    Object.assign(this, { x: p.x, y: p.y, z: p.z, h: p.h, pitch: p.pitch });
    this.toWorldVel();
    this.yaw = 0; this.steer = 0; this.latVel = 0;
  }

  toWorldVel() { this.vx = Math.sin(this.h) * this.v; this.vz = Math.cos(this.h) * this.v; }

  setManual(on) {
    if (on === this.manual) return;
    this.manual = on;
    if (on) { this.toWorldVel(); this.yaw = 0; } else {
      this.v = Math.max(0, this.v);
      this.off = this.lat - this.track.lerp(this.track.line, this.s);
      this.latVel = 0;
    }
  }

  engine(v) {
    const p = POWER + (this.ersOn ? 170 : 0);
    return Math.min(13.5, p / Math.max(v, 12));
  }

  dragAt(v) { return DRAG * v * v * (1 - (this.drsOpen ? 0.2 : 0) - 0.22 * this.tow); }

  gears(dt) {
    const v = Math.abs(this.v);
    let g = this.gear;
    if (g < 8 && v > GEAR_TOP[g - 1]) g++;
    else if (g > 1 && v < GEAR_TOP[g - 2] * 0.88) g--;
    if (g !== this.gear) { this.shifted = g > this.gear ? 1 : -1; this.gear = g; }
    const top = GEAR_TOP[g - 1] * (g === 8 ? 0.84 : 1), lo = g === 1 ? 0 : 0.35;
    const want = clamp(lo + (v / top) * (1 - lo), 0.22 + this.throttle * 0.12, 1);
    this.rpm += (want - this.rpm) * Math.min(1, dt * 18);
  }
}

export class Race {
  /** opts: { mode:'race'|'trial', laps, difficulty, team, tyre, grid, assists:'Full'|'Line'|'Off' } */
  constructor(track, opts) {
    this.track = track;
    this.opts = opts;
    this.trial = opts.mode === 'trial'; this.wet = !!opts.wet;
    this.laps = this.trial ? Infinity : opts.laps;
    this.time = 0; this.clock = 0;
    this.lights = 0; this.state = 'grid'; this.go = 6 + Math.random() * 1.6;
    this.events = [];
    this.cars = [];
    const pace = DIFFICULTY[opts.difficulty];
    if (!this.trial) TEAMS.forEach((t, ti) => t.drivers.forEach((d, di) => {
      const me = ti === opts.team && di === 0;
      this.cars.push(new Car(track, {
        wet: this.wet, id: this.cars.length, team: ti, second: di === 1, name: me ? 'You' : d, player: me, manual: me,
        code: me ? 'YOU' : d.split(' ').pop().slice(0, 3).toUpperCase(),
        pace: pace * (1 + (Math.random() - 0.5) * 0.028), react: 0.12 + Math.random() * 0.25,
        tyre: me ? opts.tyre : this.wet ? (Math.random() < 0.7 ? 'I' : 'W') : Math.random() < 0.35 ? 'S' : Math.random() < 0.8 ? 'M' : 'H',
      }));
    }));
    else this.cars.push(new Car(track, { wet: this.wet, id: 0, team: opts.team, name: 'You', code: 'YOU', player: true, manual: true, tyre: this.wet ? opts.tyre : 'S' }));
    this.player = this.cars.find((c) => c.player);
    if (this.trial) {
      this.player.place(-260, track.lerp(track.line, -260), 62);
      this.state = 'race';
    } else {
      const rest = this.cars.filter((c) => !c.player).sort((a, b) => b.pace - a.pace);
      rest.splice(clamp(opts.grid - 1, 0, 9), 0, this.player);
      rest.forEach((c, i) => { c.place(-9 - i * 8.5, i % 2 ? -3.1 : 3.1); c.gridPos = i + 1; c.manual = c.player; });
    }
    this.rank();
  }

  emit(type, data) { this.events.push({ type, ...data }); }
  get racing() { return this.state !== 'grid'; }

  step(dt, input) {
    this.clock += dt;
    if (this.state === 'grid') {
      const l = clamp(Math.floor(this.clock - 1), 0, 5);
      if (l !== this.lights) { this.lights = l; this.emit('light', { n: l }); }
      if (this.clock >= this.go) { this.state = 'race'; this.lights = 0; this.emit('go'); }
      const p = this.player;
      p.throttle = input.throttle;
      p.steer += clamp(input.steer - p.steer, -7 * dt, 7 * dt); // the front wheels turn while you wait
      p.rpm += ((input.throttle ? 0.75 + Math.random() * 0.1 : 0.22) - p.rpm) * Math.min(1, dt * 8);
      return;
    }
    this.time += dt;
    for (const c of this.cars) {
      const before = c.dist;
      this.tow(c);
      if (c.pit) this.pitDrive(c, dt);
      else if (c.manual) this.drive(c, input, dt);
      else this.autoDrive(c, dt);
      this.wearTyres(c, dt);
      this.checkPitEntry(c, before);
      this.timing(c, before);
      c.gears(dt);
      c.contact = Math.max(0, c.contact - dt);
    }
    this.collide(dt);
    this.rank();
  }

  signedGap(a, b) { return this.track.rel(b.dist - a.dist); } // > 0 when b is ahead of a

  tow(c) {
    let t = 0;
    for (const o of this.cars) if (o !== c && !o.pit) {
      const d = this.signedGap(c, o);
      if (d > 4 && d < 45 && Math.abs(o.lat - c.lat) < 2.6) t = Math.max(t, 1 - (d - 4) / 41);
    }
    c.tow += (t - c.tow) * 0.05;
  }

  wearTyres(c) {
    if (this.trial) return;
    const ref = Math.max(5, this.laps) * this.track.L * COMPOUNDS[c.tyre].life;
    const stress = c.manual ? 0.85 + 0.3 * Math.min(1.5, Math.abs(c.latAcc) / 30) + c.slip * 2 : 1;
    c.wear = Math.min(1, c.wear + Math.abs(c.v) * this._dt * stress / ref);
  }

  /* ---------- Player car ---------- */
  drive(c, input, dt) {
    const T = this.track;
    let { throttle, brake, steer } = input;
    const aLat = Math.abs(c.lat), side = Math.sign(c.lat) || 1;
    const i = Math.floor(c.s / T.ds) % T.N;
    const trap = (side > 0 ? T.trapL : T.trapR)[i];
    c.surface = aLat > HW + KERB + 0.3 ? (trap && aLat > HW + 3 ? 'gravel' : 'grass') : aLat > HW - 0.6 ? 'kerb' : 'road';
    const loose = c.surface === 'grass' || c.surface === 'gravel';

    if (this.opts.assists === 'Full' && c.v > 12 && !loose) {
      const lim = c.limitAt(c.s + c.v * 0.08) * (c.wet ? 0.965 : 1);
      if (c.v > lim) { brake = Math.max(brake, clamp((c.v - lim) * 0.35, 0, 1)); throttle = 0; }
    }

    const v = Math.abs(c.v);
    // Standing water: above about 130 km/h the tyres start to float on top of it.
    c.water = c.wet && !loose ? puddleAt(c.x, c.z) : 0;
    c.aqua += (c.water * smooth((v - 36) / 36) * COMPOUNDS[c.tyre].aqua - c.aqua) * Math.min(1, dt * 14);
    if (c.aqua > 0.1 && !this.warnedWater) { this.warnedWater = true; this.emit('water'); }
    const mu = MU * c.grip * (loose ? 0.5 : 1) * (1 - c.aqua), aMax = mu * (G + AERO * v * v);

    // ERS and DRS
    c.ersOn = !!input.ers && c.ers > 0.01 && throttle > 0.5 && v > 15;
    if (c.ersOn) c.ers = Math.max(0, c.ers - dt / 14);
    else c.ers = Math.min(1, c.ers + dt * (brake > 0.2 && v > 15 ? 1 / 11 : 1 / 90));
    this.drsLogic(c, input.drs, brake);

    let sn = Math.sin(c.h), cs = Math.cos(c.h);
    let vf = c.vx * sn + c.vz * cs, vl = c.vx * cs - c.vz * sn;
    let acc = 0;
    if (brake > 0.02 && vf > 0.4) acc -= Math.min(aMax * 0.97, 48) * brake;
    else if (brake > 0.02 && throttle < 0.1) acc -= vf > -9 ? 7 * brake : 0; // reverse
    if (throttle > 0.02 && !(brake > 0.3)) acc += Math.min(c.engine(Math.max(0, vf)) * throttle, aMax * 0.85);
    const use = clamp(Math.abs(acc) / aMax, 0, 1);
    // Too much throttle on a wet road spins the rear wheels, and the tail steps out. Full assists catch most of it.
    const spin = c.wet && !loose && acc > 0 ? clamp(c.engine(Math.max(0, vf)) * throttle / (aMax * 0.62) - 1, 0, 0.8) * (this.opts.assists === 'Full' ? 0.4 : 1) : 0;
    const latAvail = aMax * Math.sqrt(1 - (0.72 * use) ** 2) * (1 - 0.4 * spin);
    if (c.water) acc -= vf * 0.03 * c.water;
    acc -= Math.sign(vf) * (c.dragAt(vf) + 0.25 + (throttle < 0.05 && brake < 0.05 ? 2.2 : 0));
    if (loose) acc -= vf * (c.surface === 'gravel' ? 0.5 : 0.22);

    // Steering: full lock asks for slightly more than the tyres can give.
    const rate = steer * c.steer < 0 ? 16 : steer === 0 ? 7.5 : 6.5; // switching sides first snaps the wheel back to the middle
    const analog = input.analog ? 14 : rate;
    c.hands = steer === 0 ? (c.hands || 0) + dt : 0; // seconds since you last steered
    c.steer += clamp(steer - c.steer, -analog * dt, analog * dt);
    const kMax = Math.min(0.09, 1.07 * latAvail / Math.max(vf * vf, 1));
    let want = vf * kMax * c.steer;
    const beta = v > 4 ? Math.atan2(vl, Math.abs(vf)) : 0;
    want += beta * 2.4 + c.steer * spin * 0.45 * Math.min(1, v / 12);
    if (this.opts.assists === 'Full' && !loose && steer === 0 && v > 15) {
      const p = T.pose(c.s + v * 0.12);
      let dh = p.h - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      if (Math.abs(dh) < 0.35) want += dh * 1.3 * smooth((c.hands - 0.5) / 0.8); // wait a moment, or it would undo a quick tap
    }
    c.yaw += (want - c.yaw) * Math.min(1, dt * 14);
    c.h += c.yaw * dt;

    sn = Math.sin(c.h); cs = Math.cos(c.h);
    vf = c.vx * sn + c.vz * cs; vl = c.vx * cs - c.vz * sn;
    const grab = Math.min(Math.abs(vl), latAvail * dt);
    vl -= Math.sign(vl) * grab;
    c.latAcc = c.yaw * vf;
    const before = vf;
    vf += acc * dt;
    if (before > 0 && vf < 0 && throttle < 0.05 && brake < 0.05) vf = 0;
    if (Math.abs(vf) < 0.05 && !throttle && !brake) vf = 0;
    vf -= Math.sign(vf) * Math.abs(c.latAcc) * 0.045 * dt;
    c.slip = clamp(Math.abs(beta) * 3 + (use > 0.93 && brake > 0.9 && v > 12 ? 0.15 : 0) + spin * 0.3, 0, 1);
    c.vx = sn * vf + cs * vl; c.vz = cs * vf - sn * vl;
    c.v = vf; c.throttle = throttle; c.brake = brake; c.longAcc = acc;
    c.x += c.vx * dt; c.z += c.vz * dt;
    this.relocate(c);

    // Barriers
    const sd = Math.sign(c.lat) || 1, lim = T.limit(c.s, sd);
    if (Math.abs(c.lat) > lim) {
      const p = T.pose(c.s);
      const nx = Math.cos(p.h) * sd, nz = -Math.sin(p.h) * sd; // pointing at the wall
      const over = Math.abs(c.lat) - lim;
      c.x -= nx * over; c.z -= nz * over;
      const hit = c.vx * nx + c.vz * nz;
      if (hit > 0) {
        c.vx -= nx * hit * 1.25; c.vz -= nz * hit * 1.25;
        const f = 1 - clamp(hit * 0.018 + dt * 0.5, 0, 0.6);
        c.vx *= f; c.vz *= f;
        let dh = p.h - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        if (Math.abs(dh) < 1.6) c.h += dh * Math.min(0.4, hit * 0.03 + 0.02);
        if (hit > 5) { this.hurt(c, (hit - 5) / 55); this.emit('crash', { power: hit, car: c }); }
      }
      c.v = c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h);
      this.relocate(c);
    }
    this.limits(c, dt);
  }

  relocate(c) {
    const T = this.track, q = T.project(c.x, c.z, c.s);
    c.dist += T.rel(q.s - c.s);
    c.s = q.s; c.lat = q.lat;
    const p = T.pose(c.s);
    c.y = p.y; c.pitch = p.pitch * Math.cos(p.h - c.h);
  }

  hurt(c, d) {
    if (this.trial) return;
    const was = c.damage;
    c.damage = Math.min(1, c.damage + d);
    if (was < 0.25 && c.damage >= 0.25) this.emit('damage', { car: c });
  }

  limits(c, dt) {
    if (Math.abs(c.lat) > HW + 1.15) {
      c.offTime += dt;
      if (c.offTime > 0.35 && !c.offFlag && c.v > 22 && c.contact <= 0) {
        c.offFlag = true;
        if (this.trial) { if (c.lapValid && c.dist > 0) { c.lapValid = false; this.emit('invalid'); } }
        else if (++c.warnings > 3) { c.penalty += 5; this.emit('penalty'); }
        else this.emit('warning', { n: c.warnings });
      }
    } else if (Math.abs(c.lat) < HW) { c.offTime = 0; c.offFlag = false; }
  }

  drsLogic(c, want, brake) {
    const T = this.track, z = T.inDrs(c.s);
    if (z !== c.drsZone) {
      c.drsZone = z;
      c.drsOk = z >= 0 && (this.trial || (c.dist > T.L && this.gapAhead(c) < 1));
      if (z < 0) c.drsOpen = false;
      if (c.player && c.drsOk) this.emit('drs');
    }
    if (c.drsOk && want) c.drsOpen = true;
    if (brake > 0.1 || !c.drsOk) c.drsOpen = false;
  }

  /* ---------- AI ---------- */
  autoDrive(c, dt) {
    const T = this.track;
    if (this.time < c.react) return;
    c.mood += dt * 0.23;
    const pace = (c.finished ? 0.72 : c.pace) * (c.wet ? 0.985 : 1) * (1 + 0.008 * Math.sin(c.mood * 1.7) + 0.006 * Math.sin(c.mood * 4.1));
    const kL = Math.abs(T.lerp(T.lineK, c.s));
    let vt = c.limitAt(c.s + c.v * 0.06) * pace * (1 - Math.min(0.12, Math.abs(c.off) * 0.9 * kL));
    if (c.finished) vt = Math.min(vt, 55);
    const line = T.lerp(T.line, c.s), lim = HW - 1.15;
    let target = 0; // desired offset from the racing line

    const look = 9 + c.v * 0.65;
    let block = null, bd = look;
    for (const o of this.cars) if (o !== c && !o.pit) {
      const d = this.signedGap(c, o);
      if (d > 0 && d < bd && Math.abs(o.lat - c.lat) < 2.7 && c.v > o.v - 3) { block = o; bd = d; }
    }
    if (block) {
      const o = block, free = (lat) => Math.abs(lat) <= lim && !this.cars.some((q) => {
        if (q === c || q === o || q.pit) return false;
        const d = this.signedGap(c, q); return d > -7 && d < bd + 5 && Math.abs(q.lat - lat) < 2.2;
      });
      const L = o.lat + 2.9, R = o.lat - 2.9, fl = free(L), fr = free(R);
      if (fl || fr) {
        const pick = fl && fr ? (Math.abs(L - c.lat) < Math.abs(R - c.lat) ? L : R) : fl ? L : R;
        target = pick - line;
      } else target = c.off;
      if (bd < 16 && Math.abs(o.lat - c.lat) < 2.15) vt = Math.min(vt, Math.max(0, o.v) + (bd - 7.5) * 1.3);
    }
    for (const o of this.cars) if (o !== c && !o.pit) {
      const d = this.signedGap(c, o);
      if (Math.abs(d) < 7) {
        const dn = c.lat - o.lat, sg = Math.sign(dn) || 1, min = o.lat + sg * 2.5 - line;
        if (sg > 0 ? target < min : target > min) target = min;
      }
    }
    target = clamp(line + target, -lim, lim) - line;
    const maxLat = 1.2 + Math.min(3.2, c.v * 0.09);
    const lv = clamp((target - c.off) * 1.6, -maxLat, maxLat);
    c.latVel += (lv - c.latVel) * Math.min(1, dt * 5);
    if (c.v > 1) c.off += c.latVel * dt;

    c.drsOpen = false;
    this.drsLogic(c, true, c.brake);
    c.ersOn = !c.finished && c.v > 55 && kL < 1 / 600 && c.ers > 0.3 && bd < look;
    c.ers = clamp(c.ers + (c.ersOn ? -dt / 14 : dt / 45), 0, 1);
    this.follow(c, vt, dt);
    this.poseAuto(c, clamp(T.lerp(T.line, c.s) + c.off, -lim, lim), dt);
  }

  follow(c, vt, dt) {
    if (c.v < vt) {
      const a = Math.min(c.engine(c.v), 12.5, c.wet ? MU * c.grip * (G + AERO * c.v * c.v) * 0.85 : 99) - c.dragAt(c.v), nv = Math.min(vt, c.v + a * dt);
      c.longAcc = a; c.throttle = 1; c.brake = 0; c.v = nv;
    } else {
      const a = Math.min(MU * (c.wet ? c.grip : 1) * (G + AERO * c.v * c.v), 48);
      const nv = Math.max(vt, c.v - a * dt);
      c.brake = c.v - nv > a * dt * 0.4 ? 1 : 0; c.throttle = c.brake ? 0 : 0.4;
      c.longAcc = (nv - c.v) / dt; c.v = Math.max(0, nv);
    }
  }

  poseAuto(c, lat, dt) {
    const T = this.track, k = T.lerp(T.k, c.s);
    const ds = c.v * dt / Math.max(0.4, 1 - c.lat * k);
    c.dist += ds; c.s = mod(c.s + ds, T.L);
    const slope = ds > 1e-4 ? clamp((lat - c.lat) / ds, -0.45, 0.45) : 0;
    c.lat = lat;
    const p = T.pose(c.s, lat);
    c.x = p.x; c.y = p.y; c.z = p.z; c.pitch = p.pitch;
    let dh = p.h + Math.atan(slope) - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const step = dh * Math.min(1, dt * 14);
    c.h += c.v > 0.3 ? step : 0;
    c.latAcc = c.v * c.v * T.lerp(T.lineK, c.s);
    c.steer = clamp(T.lerp(T.lineK, c.s) * 14, -1, 1);
    c.slip = 0; c.surface = 'road';
    c.toWorldVel();
  }

  /* ---------- Pit stops ---------- */
  checkPitEntry(c, before) {
    if (this.trial || c.pit || c.finished) return;
    const T = this.track, r1 = T.rel(c.dist), r0 = T.rel(before);
    if (!(r0 < T.pitIn && r1 >= T.pitIn && r1 - r0 < 20)) return;
    const left = this.laps - Math.floor(c.dist / T.L) - 1;
    if (!c.player) c.pitReq = this.laps >= 5 && c.wear > 0.62 && left >= 1 && left * T.L / (Math.max(5, this.laps) * T.L * COMPOUNDS[c.tyre].life) + c.wear > 0.95;
    if (!c.pitReq || left < 1) { c.pitReq = false; return; }
    c.pitReq = false;
    c.pit = { phase: 'in', lat0: c.lat, t: 0 };
    c.setManual(false);
    if (c.player) this.emit('pitin');
  }

  pitDrive(c, dt) {
    const T = this.track, P = c.pit, rel = T.rel(c.dist), box = T.boxRel(c.team, c.second);
    c.drsOpen = c.ersOn = false;
    let vt = PIT_SPEED;
    if (P.phase === 'in') vt = Math.min(vt, Math.sqrt(Math.max(0, 2 * (this.wet ? 6.5 : 14) * (box - rel))) + 0.15);
    if (P.phase === 'in' && box - rel < 0.12) { P.phase = 'stop'; P.t = 2.1 + Math.random() * 0.9; P.len = P.t; if (c.player) this.emit('pitstop'); }
    if (P.phase === 'stop') {
      vt = 0; c.v = 0; P.t -= dt;
      if (P.t <= 0) {
        const left = this.laps - Math.max(0, Math.floor(c.dist / T.L));
        c.tyre = c.player && c.nextTyre ? c.nextTyre : this.wet ? (Math.random() < 0.7 ? 'I' : 'W') : left / Math.max(5, this.laps) < 0.5 ? 'S' : left / Math.max(5, this.laps) < 0.8 ? 'M' : 'H';
        c.pitReq = false; c.wear = 0; c.damage = 0; c.stops++; c.tyreChanged = true;
        P.phase = 'out';
        if (c.player) this.emit('pitgo', { t: P.len });
      }
    }
    this.follow(c, vt, dt);
    const lane = T.pitSide * T.pitLatC, b = T.pitBlend(rel);
    const edge = P.phase === 'in' && rel < 0 ? P.lat0 : T.pitSide * (HW - 1.6);
    this.poseAuto(c, edge + (lane - edge) * b, dt);
    if (P.phase === 'out' && T.rel(c.dist) >= T.pitOut) {
      c.pit = null;
      c.off = c.lat - T.lerp(T.line, c.s); c.latVel = 0;
      if (c.player && !c.finished) { c.setManual(true); this.emit('pitout'); }
    }
  }

  /* ---------- Contact ---------- */
  collide(dt) {
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      if (a.pit || b.pit) continue;
      const d = this.signedGap(a, b), dn = b.lat - a.lat;
      const pd = CAR_L - Math.abs(d), pn = CAR_W - Math.abs(dn);
      if (pd <= 0 || pn <= 0) continue;
      a.contact = b.contact = 2;
      const rel = Math.abs(a.v - b.v);
      if (pn * 1.6 < pd) {
        const sg = Math.sign(dn) || 1;
        this.nudge(a, -sg * pn / 2); this.nudge(b, sg * pn / 2);
      } else {
        const rear = d > 0 ? a : b, front = d > 0 ? b : a;
        const close = rear.v - front.v;
        if (close > 0) {
          this.setSpeed(rear, front.v + close * 0.25 - 0.4); this.setSpeed(front, front.v + close * 0.45);
          if (close > 6) this.hurt(rear, close / 160);
        }
        this.shift(rear, -Math.min(pd, 0.3));
      }
      const p = a.player ? a : b.player ? b : null;
      if (p && this.clock - (this.lastBump || 0) > 0.35) {
        this.lastBump = this.clock; this.emit('bump', { power: 3 + rel, car: p });
      }
    }
  }

  nudge(c, dl) {
    if (!c.manual) { c.off += dl; return; }
    const h = this.track.pose(c.s).h, px = Math.cos(h), pz = -Math.sin(h);
    c.x += px * dl; c.z += pz * dl;
    const into = c.vx * px + c.vz * pz;
    if (into * dl < 0) { c.vx -= px * into * 0.6; c.vz -= pz * into * 0.6; }
    this.relocate(c);
  }

  shift(c, d) {
    if (!c.manual) { c.dist += d; c.s = mod(c.s + d, this.track.L); return; }
    const h = this.track.pose(c.s).h;
    c.x += Math.sin(h) * d; c.z += Math.cos(h) * d;
    this.relocate(c);
  }

  setSpeed(c, v) {
    v = Math.max(0, v);
    if (c.manual && Math.abs(c.v) > 0.5) { const f = v / Math.abs(c.v); c.vx *= f; c.vz *= f; c.v *= f; } else { c.v = v; if (c.manual) c.toWorldVel(); }
  }

  /* ---------- Timing ---------- */
  timing(c, before) {
    const L = this.track.L, M = 50;
    const m = Math.floor(c.dist / M);
    if (m >= 0) while (c.marks.length <= m) c.marks.push(this.time);
    const lap = Math.floor(c.dist / L);
    if (lap > c.laps - 1 && c.dist >= 0 && before < lap * L && lap === c.laps) {
      // Interpolate the exact moment the line was crossed.
      const t = this.time - this._dt * clamp((c.dist - lap * L) / Math.max(1e-6, c.dist - before), 0, 1);
      if (lap > 0 && !c.finished) {
        c.last = t - c.lapStart;
        const ok = !this.trial || c.lapValid, pb = ok && c.last < c.best;
        if (pb) c.best = c.last;
        const fastest = !this.trial && this.cars.every((o) => o === c || o.best > c.last);
        this.emit('lap', { car: c, lap, t: c.last, pb, valid: ok, fastest });
        if (lap >= this.laps || (this.flag && !this.trial)) this.finish(c, t);
        else if (c.player && lap === this.laps - 1) this.emit('lastlap');
      }
      c.lapStart = t; c.lapValid = true; c.laps = lap + 1;
    }
  }

  finish(c, t) {
    c.finished = true; c.time = t; c.lapsDone = Math.floor(c.dist / this.track.L);
    this.flag = true;
    if (c.player) { c.setManual(false); c.drsOpen = c.ersOn = false; this.state = 'done'; this.emit('finish'); }
  }

  rank() {
    this.order = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return b.lapsDone - a.lapsDone || a.time - b.time;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.dist - a.dist;
    });
    this.order.forEach((c, i) => { c.pos = i + 1; });
  }

  gapTo(c, o) { // seconds that c is behind o
    const m = Math.floor(c.dist / 50);
    return m >= 0 && o.marks.length > m ? Math.max(0, c.marks[m] - o.marks[m]) : Math.max(0, (o.dist - c.dist) / Math.max(20, c.v));
  }
  gapAhead(c) { const o = this.order[c.pos - 2]; return o ? this.gapTo(c, o) : Infinity; }

  update(dt, input) {
    const n = Math.max(1, Math.ceil(dt * 120));
    this._dt = dt / n;
    for (let i = 0; i < n; i++) this.step(dt / n, input);
  }

  respawn() {
    const c = this.player;
    if (!c.manual || !this.racing) return;
    c.place(c.dist, this.track.lerp(this.track.line, c.s) * 0.5, 14);
    c.contact = 2;
  }

  results() {
    const L = this.track.L, total = this.laps * L;
    const rows = this.cars.map((c) => {
      const down = c.finished ? this.laps - c.lapsDone : 0;
      const t = c.finished ? c.time : this.time + Math.max(0, total - c.dist) / (Math.max(1, c.dist) / this.time);
      return { car: c, down, t: t + c.penalty };
    }).sort((a, b) => a.down - b.down || a.t - b.t);
    return rows.map((r, i) => ({ ...r, pos: i + 1, points: POINTS[i], gap: r.t - rows[0].t }));
  }
}
export { smooth };
