// What throws particles: spray, smoke, dust, stones and sparks. Also skid marks and the guide line on the road.
import * as THREE from 'three';
import { FLAT, sceneDepth } from './rain.js';
import { Particles } from './particles.js';
import { puddleAt } from './puddles.js';

const SKIDS = 900, clamp01 = (x) => Math.max(0, Math.min(1, x)), R = Math.random;
const GRAVEL = [0.72, 0.6, 0.42], EARTH = [0.4, 0.34, 0.2], MUD = [0.3, 0.25, 0.17], TURF = [0.16, 0.24, 0.08];

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.particles = new Particles(scene, FLAT, sceneDepth);

    const s = this.skid = new THREE.BufferGeometry();
    s.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SKIDS * 12), 3));
    const idx = []; for (let i = 0; i < SKIDS; i++) { const a = i * 4; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    s.setIndex(idx);
    this.skidMesh = new THREE.Mesh(s, new THREE.MeshBasicMaterial({ color: 0x0b0b0c, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }));
    this.skidMesh.frustumCulled = false; this.skidMesh.renderOrder = 2; scene.add(this.skidMesh);
    this.sk = 0; this.lastWheel = {};

    // Guide line: arrows ahead of the player, green to red
    this.n = 56;
    const l = this.line = new THREE.BufferGeometry();
    l.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.n * 9), 3));
    l.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.n * 9), 3));
    this.lineMesh = new THREE.Mesh(l, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
    this.lineMesh.frustumCulled = false; this.lineMesh.renderOrder = 3; scene.add(this.lineMesh);
    for (const m of [this.skidMesh, this.lineMesh]) m.layers.set(FLAT);
    this.wet = false;
  }

  reset() { this.particles.clear(); this.skid.attributes.position.array.fill(0); this.skid.attributes.position.needsUpdate = true; this.lastWheel = {}; }

  setWorld(world) { this.wet = !!world.theme.wet; this.particles.setWorld(world); }

  wheel(c, w) { // world position of wheel w
    const x = w % 2 ? -0.8 : 0.8, z = w < 2 ? 1.75 : -1.65, s = Math.sin(c.h), k = Math.cos(c.h);
    return [c.x + k * x + s * z, c.y - Math.tan(c.pitch) * -z, c.z - s * x + k * z];
  }

  car(c, dt) {
    const v = Math.abs(c.v);
    for (let w = 0; w < 4; w++) {
      const [x, y, z] = this.wheel(c, w), key = c.id * 4 + w, slide = !this.wet && c.slip > 0.14 && v > 8 && c.surface !== 'grass' && c.surface !== 'gravel';
      if (slide) {
        const L = this.lastWheel[key];
        if (L) {
          const dx = x - L[0], dz = z - L[2], d = Math.hypot(dx, dz);
          if (d > 0.5) {
            if (d < 6) {
              const nx = dz / d * 0.15, nz = -dx / d * 0.15, a = this.skid.attributes.position.array, o = this.sk * 12;
              a.set([L[0] - nx, L[1] + 0.022, L[2] - nz, L[0] + nx, L[1] + 0.022, L[2] + nz, x - nx, y + 0.022, z - nz, x + nx, y + 0.022, z + nz], o);
              this.skid.attributes.position.needsUpdate = true; this.sk = (this.sk + 1) % SKIDS;
            }
            this.lastWheel[key] = [x, y, z];
          }
        } else this.lastWheel[key] = [x, y, z];
        if (R() < dt * 40) this.particles.emit('smoke', x, y + 0.15, z, c.vx * 0.22 + R() - 0.5, 0.5 + R(), c.vz * 0.22 + R() - 0.5, y, { alpha: Math.min(1, c.slip * 2.2) }, R() * dt);
      } else delete this.lastWheel[key];
      if (!this.wet && c.surface !== 'grass' && c.surface !== 'gravel') this.rubber(c, w, x, y, z, v, dt);
      if ((c.surface === 'grass' || c.surface === 'gravel') && v > 5) this.dirt(c, x, y, z, v, dt);
    }
  }

  /** Shreds of rubber torn off a hard-working tyre, and the loose bits it kicks up when it runs wide of the racing line. */
  rubber(c, w, x, y, z, v, dt) {
    if (v < 12) return;
    const turn = c.latAcc || 0, front = w < 2, outer = (w % 2 ? -1 : 1) * turn < 0; // cornering leans on the outside tyres
    const work = clamp01((Math.abs(turn) - 14) / 26) * (outer ? 1 : 0.3) + clamp01((-(c.longAcc || 0) - 18) / 30) * (front ? 0.8 : 0.4) + clamp01(c.slip * 3);
    const wide = clamp01((Math.abs(c.off || 0) - 2.2) / 2) * clamp01(v / 50); // c.off: metres from the racing line
    const s = Math.sin(c.h), k = Math.cos(c.h);
    for (let n = Math.floor((work * 26 + wide * 14) * dt + R()); n > 0; n--) {
      const ago = R() * dt, keep = 0.35 + R() * 0.4, side = (R() - 0.5) * 3 - Math.sign(turn) * work * 1.5, o = (R() - 0.5) * 0.34;
      this.particles.emit('rubber', x - s * 0.3 + k * o - c.vx * ago, y + 0.05 + R() * 0.2, z - k * 0.3 - s * o - c.vz * ago, c.vx * keep + k * side, 0.8 + R() * 3.6 * clamp01(v / 45), c.vz * keep - s * side, y, { size: 0.6 + R() * 0.9 }, ago);
    }
  }

  /** Off the road: dust and stones when dry, mud and torn grass when wet. */
  dirt(c, x, y, z, v, dt) {
    const g = c.surface === 'gravel', P = this.particles, f = Math.min(1, v / 40), side = () => (R() - 0.5) * 4;
    if (R() < dt * 34) P.emit('dust', x, y + 0.15, z, c.vx * 0.3 + side() * 0.4, 0.6 + R() * 1.6, c.vz * 0.3 + side() * 0.4, y, { color: this.wet ? MUD : g ? GRAVEL : EARTH, alpha: this.wet ? 0.55 : 1, size: this.wet ? 0.7 : 1 }, R() * dt);
    for (let n = Math.floor(dt * (g ? 90 : 45) * f + R()); n > 0; n--) P.emit('chip', x, y + 0.08, z, c.vx * (0.2 + R() * 0.5) + side(), 1 + R() * 4.5 * f, c.vz * (0.2 + R() * 0.5) + side(), y, { color: g ? GRAVEL : R() < 0.5 ? TURF : MUD }, R() * dt);
  }

  /** Water thrown up by one car. near: 1 close to the camera, falling to 0 far away. */
  spray(c, dt, near) {
    const v = Math.abs(c.v); if (v < 4 || c.surface === 'gravel' || c.surface === 'grass') return;
    const P = this.particles, s = Math.sin(c.h), k = Math.cos(c.h), fast = clamp01((v - 4) / 62), count = (rate) => Math.floor(rate * dt + R());
    // From the car's own directions (out to its left, forward) to the world's
    const at = (kind, x, y, z, left, up, fwd, ground, o) => {
      const ago = R() * dt;
      P.emit(kind, x - c.vx * ago, y, z - c.vz * ago, c.vx * fwd + k * left, up, c.vz * fwd - s * left, ground, o, ago);
    };
    let deepest = 0;
    for (let w = 0; w < 4; w++) {
      const [x, y, z] = this.wheel(c, w), rear = w > 1, out = w % 2 ? -1 : 1, pool = puddleAt(x, z), water = 0.4 + 0.6 * pool; deepest = Math.max(deepest, pool);
      const bx = x - s * 0.3, bz = z - k * 0.3; // water leaves the back of the tyre
      // Rooster tail: drops flung up and back off the tread
      for (let n = count((rear ? 190 : 80) * fast * water * near); n > 0; n--)
        at('drop', bx + k * (R() - 0.5) * 0.36, y + 0.08 + R() * 0.3, bz - s * (R() - 0.5) * 0.36, (R() - 0.5) * 2.4 + out * 0.5, (1 + R() * 5.2) * (0.35 + 0.65 * fast), 0.2 + R() * 0.45, y);
      // Sheets of water pushed out sideways, big ones in puddles
      for (let n = count((40 + 330 * pool) * fast * near); n > 0; n--)
        at('drop', x + k * out * 0.2, y + 0.04, z - s * out * 0.2, out * (1.5 + R() * (2.5 + 4.5 * pool)), 0.6 + R() * (1.1 + 2.6 * pool), 0.35 + R() * 0.35, y, { size: 1 + pool * 0.6 });
      for (let n = count((rear ? 17 : 5) * fast * (0.55 + 0.9 * pool) * (0.35 + 0.65 * near)); n > 0; n--)
        at('mist', bx, y + 0.22, bz, (R() - 0.5) * 2 + out * (0.5 + pool * 1.8), (0.8 + R() * 2) * (0.4 + 0.6 * fast), 0.18 + R() * 0.22, y, { alpha: (0.35 + 0.65 * fast) * (0.8 + 0.5 * pool) });
    }
    // The floor and rear wing lift a tall plume that hangs in the air behind the car
    for (let n = count(15 * fast * fast * (0.35 + 0.65 * near)); n > 0; n--) {
      const [x, y, z] = [c.x - s * 2.5, c.y + Math.tan(c.pitch) * -2.5, c.z - k * 2.5];
      at('plume', x + k * (R() - 0.5), y + 0.35, z - s * (R() - 0.5), (R() - 0.5) * 2.2, 2 + R() * 3.4 * fast, 0.25 + R() * 0.2, y, { alpha: 0.75 + deepest * 0.4 });
    }
  }

  /** Raindrops bursting on the road ahead of the camera, and on the bodywork of a car. */
  rainfall(track, p, dt) {
    const P = this.particles, q = {}, v = Math.max(0, p.v);
    for (let n = Math.floor(dt * 260 + R()); n > 0; n--) {
      const s = p.s - 5 + v * 0.12 + R() * 22, lat = p.lat + (R() - 0.5) * 16; track.pose(s, lat, q);
      for (let i = 0; i < 3; i++) P.emit('splash', q.x, q.y + 0.02, q.z, (R() - 0.5) * 1.5, 0.8 + R() * 1.1, (R() - 0.5) * 1.5, q.y);
    }
    const s = Math.sin(p.h), k = Math.cos(p.h);
    for (let n = Math.floor(dt * 70 + R()); n > 0; n--) {
      const f = R() * 4.4 - 2.2, l = (R() - 0.5) * 0.9 * (f > 0.6 ? 0.45 : 1), top = f > 0.6 ? 0.55 : 0.72;
      P.emit('splash', p.x + s * f + k * l, p.y + top, p.z + k * f - s * l, p.vx * 0.9 + (R() - 0.5) * 1.6, 0.6 + R(), p.vz * 0.9 + (R() - 0.5) * 1.6, p.y);
    }
  }

  sparks(c, n) {
    for (let i = 0; i < n; i++) this.particles.emit('spark', c.x + R() - 0.5, c.y + 0.1, c.z + R() - 0.5, c.vx * (0.4 + R() * 0.45) + (R() - 0.5) * 7, R() * 4.5, c.vz * (0.4 + R() * 0.45) + (R() - 0.5) * 7, c.y);
  }

  guide(track, c, on) {
    this.lineMesh.visible = on;
    if (!on) return;
    const pos = this.line.attributes.position.array, col = this.line.attributes.color.array, q = {};
    const step = 5, first = Math.ceil((c.dist + 4) / step);
    let limit = c.v;
    for (let i = 0; i < this.n; i++) {
      const s = (first + i) * step, lat = track.lerp(track.line, s), o = i * 9, w = 0.42;
      const slope = (track.lerp(track.line, s + 2) - lat) / 2;
      track.pose(s, lat, q);
      const h = q.h + Math.atan(slope), sn = Math.sin(h), cs = Math.cos(h), y = q.y + 0.03;
      pos.set([q.x + sn * 1.3, y, q.z + cs * 1.3, q.x + cs * w - sn, y, q.z - sn * w - cs, q.x - cs * w - sn, y, q.z + sn * w - cs], o);
      const over = (limit - c.limitAt(s) * 0.97) / 7;
      const t = Math.max(0, Math.min(1, over)), r = Math.min(1, t * 2), g = t < 0.5 ? 0.9 : 0.9 * (2 - 2 * t);
      const f = Math.min(1, (this.n - i) / 14);
      for (let k = 0; k < 3; k++) col.set([r * f, g * f, 0.12 * f], o + k * 3);
    }
    this.line.attributes.position.needsUpdate = this.line.attributes.color.needsUpdate = true;
  }

  update(dt, soft) { this.particles.update(dt, soft); }
}
