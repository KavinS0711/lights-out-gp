// The car is modelled in Blender (blender/build_car.py) and exported to assets/car.glb.
// Each part keeps its Blender material name; here those names become team colours.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import glb from './assets/car.glb';
import { FINISH, makeSurfaces } from './surfaces.js';
import { FLAT } from './rain.js';
import { receiveGI, carGlow } from './gi.js';
import { TEAMS, COMPOUNDS } from './circuits.js';
import { traced } from './raytrace.js';
import { brakeGlow, brakeHeat, brakeMaterial } from './brakes.js';
import { flexible, newFlex, SAG } from './tyreflex.js';
import { Suspension, WHEELS } from './suspension.js';

const COLORS = { carbon: 0x202328, dark: 0x050506, metal: 0x8b9096, visor: 0x0a0c12, light: 0xff1414, rubber: 0x161616, rim: 0x4a4e55 };
const PAINTED = ['body', 'accent', 'helmet', 'visor'];
const only = (parts, ...mats) => parts.filter((p) => mats.includes(p.mat));
const except = (parts, ...mats) => parts.filter((p) => !mats.includes(p.mat));
let shared;

const HINGE = 0.15; // where the suspension arms meet the body, metres from the middle

// Take the suspension arms and brake drums off the body, one set per wheel, so they can swing with it.
function splitArms(parts) {
  const body = [], arms = WHEELS.map(() => []);
  for (const { mat, geo } of parts) {
    if (mat !== 'carbon' && mat !== 'metal') { body.push({ mat, geo }); continue; }
    const p = geo.attributes.position, ix = geo.index.array, up = Array.from({ length: p.count }, (_, i) => i), at = new Map();
    const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let i = 0; i < p.count; i++) { // corners in the same place belong together
      const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 5000)).join(); if (at.has(k)) up[root(i)] = root(at.get(k)); else at.set(k, i);
    }
    for (let t = 0; t < ix.length; t += 3) { up[root(ix[t])] = root(ix[t + 1]); up[root(ix[t + 1])] = root(ix[t + 2]); }
    const boxes = new Map();
    for (let i = 0; i < p.count; i++) { const r = root(i); if (!boxes.has(r)) boxes.set(r, new THREE.Box3()); boxes.get(r).expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i)); }
    const home = new Map([...boxes].map(([r, b]) => [r, WHEELS.findIndex(([x, z]) => (x > 0 ? b.min.x > 0.04 && b.max.x > 0.5 && b.max.x < 0.8 : b.max.x < -0.04 && b.min.x < -0.5 && b.min.x > -0.8) && b.min.z > z - 0.45 && b.max.z < z + 0.45 && b.min.y > 0.14 && b.max.y < 0.6)]));
    const pick = (w) => {
      const keep = []; for (let t = 0; t < ix.length; t += 3) if (home.get(root(ix[t])) === w) keep.push(ix[t], ix[t + 1], ix[t + 2]);
      if (!keep.length) return null;
      const used = [...new Set(keep)], to = new Map(used.map((v, i) => [v, i])), g = new THREE.BufferGeometry();
      for (const n in geo.attributes) { const a = geo.attributes[n], k = a.itemSize, o = new Float32Array(used.length * k); used.forEach((v, i) => { for (let j = 0; j < k; j++) o[i * k + j] = a.getComponent(v, j); }); g.setAttribute(n, new THREE.BufferAttribute(o, k)); }
      g.setIndex(keep.map((v) => to.get(v))); return g;
    };
    const rest = pick(-1); if (rest) body.push({ mat, geo: rest });
    WHEELS.forEach(([x], w) => { const g = pick(w); if (g) arms[w].push({ mat, geo: g.translate(-Math.sign(x) * HINGE, -0.36, 0) }); });
  }
  if (arms.some((a) => !a.length)) throw new Error('No suspension arms found in car.glb');
  return { body, arms };
}

// Cheap stand-in that casts the whole car's shadow in one draw call: low-detail body plus four cylinders.
function shadowShape(parts) {
  const strip = (g) => { const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); o.setIndex(g.index); return o; };
  const tyres = WHEELS.map(([x, z, front]) => new THREE.CylinderGeometry(0.36, 0.36, front ? 0.32 : 0.42, 18).rotateZ(Math.PI / 2).translate(x, 0.36, z));
  return mergeGeometries([...parts.map((p) => p.geo), ...tyres].map(strip));
}

// Soft darkening where the car blocks daylight from the road: strongest at the tyres, lighter under the floor.
function contactShade() {
  const W = 128, H = 320, w = 2.8, l = 6.8, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), d = x.createImageData(W, H);
  const box = (px, pz, cx, cz, hx, hz, soft) => { const q = Math.hypot(Math.max(0, Math.abs(px - cx) - hx), Math.max(0, Math.abs(pz - cz) - hz)); return Math.max(0, 1 - q / soft) ** 2; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const px = ((i + 0.5) / W - 0.5) * w, pz = (0.5 - (j + 0.5) / H) * l;
    let light = 1 - 0.6 * box(px, pz, 0, -0.35, 0.55, 1.5, 0.5);
    light *= 1 - 0.3 * box(px, pz, 0, 2.55, 0.7, 0.15, 0.35);
    for (const [cx, cz, front] of WHEELS) light *= 1 - 0.85 * box(px, pz, cx, cz, front ? 0.13 : 0.18, 0.09, 0.3);
    d.data[(j * W + i) * 4 + 3] = 255 * (1 - light);
  }
  x.putImageData(d, 0, 0);
  const geo = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).rotateY(Math.PI);
  return { geo, mat: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }) };
}

export async function loadCars() {
  const gltf = await new GLTFLoader().parseAsync(glb.slice().buffer, '');
  const src = {}; // part name -> [{ mat, geo }]
  for (const node of gltf.scene.children) {
    src[node.name] = [];
    node.traverse((o) => { if (o.isMesh) src[node.name].push({ mat: o.material.name, geo: o.geometry }); });
  }
  for (const k of ['body', 'body_lod', 'flap', 'wheel_f', 'wheel_r', 'ring_f', 'ring_r']) if (!src[k]?.length) throw new Error('car.glb has no part called ' + k);
  const split = splitArms(src.body); src.body = split.body;
  const comp = {};
  for (const k in COMPOUNDS) comp[k] = new THREE.MeshStandardMaterial({ color: COMPOUNDS[k].color, roughness: 0.65, emissive: COMPOUNDS[k].color, emissiveIntensity: 0.18 });
  shared = {
    src, comp, bodies: new Map(), shadow: shadowShape(src.body_lod),
    // shadowSide: record the side facing the sun. The default records undersides, which lie level with the road
    // where a tyre stands on it, so the shadow would vanish right at the contact point.
    unseen: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.FrontSide }),
    contact: contactShade(),
    // Tail light and the two strips on the rear wing, just proud of the unlit ones on the body
    light: { geo: mergeGeometries([[0, 0.285, -2.452, 0.074, 0.084], [0.499, 0.67, -2.482, 0.024, 0.144], [-0.499, 0.67, -2.482, 0.024, 0.144]].map(([x, y, z, w, h]) => new THREE.BoxGeometry(w, h, 0.012).translate(x, y, z))), mat: new THREE.MeshBasicMaterial({ color: new THREE.Color(16, 0.22, 0.12) }) },
    ...makeSurfaces(),
    wf: wheel(src.wheel_f), wr: wheel(src.wheel_r), rf: src.ring_f[0].geo, rr: src.ring_r[0].geo,
    arms: split.arms.map((a) => [['carbon', 'carbon'], ['metal', 'parts']].map(([mat, m]) => [only(a, mat), m]).filter(([l]) => l.length).map(([l, m]) => [tint(l, COLORS), m])),
  };
  for (const m of [shared.paint, shared.carbon, shared.parts, shared.rubber, ...Object.values(comp)]) receiveGI(m);
}

// Merge parts into one mesh, colouring each by material and darkening by the baked ambient occlusion.
function tint(parts, colors, plain = false) {
  return mergeGeometries(parts.map(({ mat, geo }) => {
    const c = new THREE.Color(colors[mat]), ao = geo.attributes.color, n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = ao ? 0.25 + 0.75 * ao.getX(i) : 1; a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', geo.attributes.position); g.setAttribute('normal', geo.attributes.normal);
    const f = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const o = ao ? ao.getX(i) : 1; f.set([...(plain && mat === 'carbon' ? [0.5, 0.2] : FINISH[mat]), o * o], i * 3); }
    g.setAttribute('uv', geo.attributes.uv); g.setAttribute('finish', new THREE.BufferAttribute(f, 3));
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setIndex(geo.index);
    return g;
  }));
}

const wheel = (src) => ({ tyre: tint(only(src, 'rubber'), COLORS), rim: tint(except(src, 'rubber'), COLORS) });

// The sky each circuit reflects in its cars.
export function setCarReflections(texture, night) {
  for (const [m, k] of [['paint', 0.75], ['carbon', 0.7], ['parts', 0.8], ['rubber', 0.4]]) {
    shared[m].envMap = texture; shared[m].envMapIntensity = k * (night ? 1.1 : 0.85);
  }
}

function livery(teamIndex, second) {
  const key = teamIndex + (second ? 'b' : 'a'), S = shared;
  if (!S.bodies.has(key)) {
    const t = TEAMS[teamIndex], colors = { ...COLORS, body: t.body, accent: t.accent, helmet: second ? 0xf4f4f4 : 0xf6d21c };
    const b = S.src.body, c = (p) => tint(p, colors);
    S.bodies.set(key, {
      hi: [[c(only(b, ...PAINTED)), S.paint], [c(only(b, 'carbon')), S.carbon], [c(except(b, 'carbon', ...PAINTED)), S.parts]],
      lo: [[tint(S.src.body_lod, colors, true), S.parts]], flap: c(S.src.flap),
    });
  }
  return S.bodies.get(key);
}

export class CarModel {
  static glow = true;
  /** The low-detail car, for the ray tracer. */
  static outline() { return [shared.src.body_lod, COLORS, WHEELS]; }

  constructor(teamIndex, second = false, player = false) {
    const S = shared, L = livery(teamIndex, second);
    this.group = new THREE.Group();
    this.chassis = new THREE.Group();
    this.group.add(this.chassis);
    const detail = (list) => {
      const g = new THREE.Group();
      for (const [geo, mat] of list) g.add(new THREE.Mesh(geo, mat));
      this.chassis.add(g); return g;
    };
    this.shadow = new THREE.Mesh(S.shadow, S.unseen); this.shadow.castShadow = true; this.group.add(this.shadow);
    this.contact = new THREE.Mesh(S.contact.geo, S.contact.mat); this.contact.position.y = 0.02; this.contact.renderOrder = 3; this.group.add(this.contact);
    this.glow = carGlow(TEAMS[teamIndex].body); this.group.add(this.glow);
    this.contact.layers.set(FLAT); this.glow.layers.set(FLAT);
    this.light = new THREE.Mesh(S.light.geo, S.light.mat); this.light.visible = false; this.chassis.add(this.light);
    this.own = player ? new Map([[S.paint, traced(S.paint, 0.6)], [S.carbon, traced(S.carbon, 0.5)]]) : new Map(); // only the player's car traces rays
    this.hi = detail(L.hi.map(([geo, mat]) => [geo, this.own.get(mat) || mat])); this.lo = detail(L.lo); this.lo.visible = false;
    this.flap = new THREE.Mesh(L.flap, this.own.get(S.paint) || S.paint);
    this.flap.position.set(0, 0.935, -2.5); this.flap.rotation.x = 0.62;
    this.chassis.add(this.flap);
    this.wheels = []; this.heat = 0; this.hot = [brakeMaterial(), brakeMaterial()]; // rear, front
    for (const [x, z, front] of WHEELS) {
      const hub = new THREE.Group(); hub.position.set(x, 0.36, z);
      const w = front ? S.wf : S.wr, m = new THREE.Mesh(w.tyre, S.rubber); m.add(new THREE.Mesh(w.rim, S.parts));
      const r = new THREE.Mesh(front ? S.rf : S.rr, S.comp.M);
      m.add(r); hub.add(m); this.group.add(hub);
      const arm = new THREE.Group(); arm.position.set(Math.sign(x) * HINGE, 0.36, 0); this.chassis.add(arm);
      for (const [geo, mat] of S.arms[this.wheels.length]) arm.add(new THREE.Mesh(geo, S[mat]));
      const disc = brakeGlow(front, this.hot[front]); m.add(disc);
      const flex = newFlex(front); // soft materials for close up, the shared stiff ones from afar
      this.wheels.push({ hub, m, r, disc, front, arm, flex: flex.value, tyre: flexible(S.rubber, flex), stripe: flexible(S.comp.M, flex) });
    }
    this.suspension = new Suspension(); this.flapA = 0.62; this.spin = 0;
    this.compound('M');
  }

  compound(k) { if (k === this._c) return; this._c = k; for (const w of this.wheels) { w.stripe.color.copy(shared.comp[k].color); w.stripe.emissive.copy(shared.comp[k].color); } }

  dispose() { this.group.removeFromParent(); this.glow.material.dispose(); this.hot.forEach((m) => m.dispose()); this.own.forEach((m) => m.dispose()); for (const w of this.wheels) { w.tyre.dispose(); w.stripe.dispose(); } }

  sync(c, dt, distance = 0, track = null) {
    this.hi.visible = distance < 38; this.lo.visible = !this.hi.visible;
    this.glow.visible = distance < 38 && CarModel.glow;
    this.group.position.set(c.x, c.y, c.z);
    this.group.rotation.set(-c.pitch, c.h, 0, 'YXZ');
    const sus = this.suspension; if (track && dt > 0) sus.step(c, track, dt);
    this.chassis.rotation.set(sus.pitch, 0, sus.roll); this.chassis.position.y = sus.y;
    this.compound(c.tyre);
    this.flapA += ((c.drsOpen ? 0.03 : 0.62) - this.flapA) * Math.min(1, dt * 14);
    this.flap.rotation.x = this.flapA;
    this.spin = (this.spin + c.v * dt / 0.36) % (Math.PI * 2);
    const st = THREE.MathUtils.clamp(c.steer, -1, 1) * 0.34 / (1 + Math.abs(c.v) * 0.012);
    this.heat = brakeHeat(this.heat, c.v, c.longAcc || 0, c.wet, dt);
    this.hot[1].uniforms.heat.value = this.heat; this.hot[0].uniforms.heat.value = this.heat * 0.8; // the front brakes do most of the work
    this.wheels.forEach((w, i) => {
      w.disc.visible = this.heat > 0.06 && distance < 90;
      const q = sus.wheels[i], side = Math.sign(q.x);
      w.m.rotation.x = this.spin; if (w.front) w.hub.rotation.y = st;
      w.m.material = this.hi.visible ? w.tyre : shared.rubber; w.r.material = this.hi.visible ? w.stripe : shared.comp[this._c];
      w.flex.x = this.spin; w.flex.y = THREE.MathUtils.clamp(SAG + q.road - q.y, 0, 0.055); // squashed until the tyre just meets the road
      w.flex.z = THREE.MathUtils.clamp((c.latAcc || 0) / 45, -1, 1) * 0.034 * THREE.MathUtils.clamp(q.load, 0, 2) * 0.7;
      w.hub.position.y = 0.36 + q.y - SAG; w.arm.visible = this.hi.visible;
      w.arm.rotation.z = side * (q.y - SAG - (sus.y + q.x * sus.roll - q.z * sus.pitch)) / (Math.abs(q.x) - HINGE); // swing to meet the wheel
    });
    // As in real F1, the tail light flashes in the rain. In the dry it shows when the car slows and recharges.
    this.light.visible = c.wet ? (performance.now() + c.id * 97) % 250 < 150 : c.brake > 0.15 && c.v > 5;
  }
}
