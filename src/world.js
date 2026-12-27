// Builds everything you see around a circuit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HW, KERB, mod, clamp, smooth } from './track.js';
import { ground, ribbed } from './ground.js';
import { wetTheme } from './rain.js';
import { Forest } from './trees.js';
import { Clouds, cloudGLSL } from './clouds.js';
import { TEAMS } from './circuits.js';

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const noise = (x, z) => (Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.013 - 0.7) + Math.sin(x * 0.027 - z * 0.021) * 0.5 + Math.sin(z * 0.006 + x * 0.004) * 0.8) / 2.3;

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const FONT = '"Bahnschrift","DIN Alternate","Arial Narrow",sans-serif';

export class World {
  constructor(scene, renderer, track, rain = false) {
    this.track = track; this.theme = rain ? wetTheme(track.def.theme) : track.def.theme; this.renderer = renderer;
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.rand = rng(track.def.id.charCodeAt(0) * 7919 + 17);
    this.samples = [];
    for (let i = 0; i < track.N; i += 4) this.samples.push([track.x[i], track.z[i], track.y[i]]);
    this.sky(); this.terrain(); this.road(); this.barriers(); this.start(); this.pits();
    this.stands(); this.boards(); this.trees();
    if (this.theme.night) this.floodlights();
  }

  mat(o) { return new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, ...o }); }
  add(geo, mat, o = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = o.receive !== false; m.castShadow = !!o.cast; m.renderOrder = o.order || 0;
    this.root.add(m); return m;
  }

  near(x, z) {
    let best = 1e12;
    for (const s of this.samples) { const d = (s[0] - x) ** 2 + (s[1] - z) ** 2; if (d < best) best = d; }
    return Math.sqrt(best);
  }

  height(x, z) {
    let w = 0, h = 0, best = 1e12;
    for (const s of this.samples) {
      const d = (s[0] - x) ** 2 + (s[1] - z) ** 2;
      if (d < best) best = d;
      const q = 1 / ((d + 60) * (d + 60)); w += q; h += q * s[2];
    }
    const d = Math.sqrt(best), T = this.theme;
    let y = h / w - 1.6 * (1 - smooth((d - 24) / 22));
    const far = smooth((d - 70) / 420);
    y += far * T.hills * Math.max(-0.12, noise(x, z)) * 0.8 + smooth((d - 40) / 80) * noise(x * 4, z * 4) * 1.6;
    if (T.sea) { const f = smooth((z - 455) / 110); y = y * (1 - f) - 9 * f; }
    return y;
  }

  sky() {
    const T = this.theme;
    this.scene.fog = new THREE.Fog(T.fog, T.fogNear || 250, T.fogFar);
    const uniforms = {
      top: { value: new THREE.Color(T.skyTop) }, low: { value: new THREE.Color(T.skyLow) },
      sun: { value: new THREE.Vector3(...T.sunDir).normalize() }, night: { value: T.night ? 1 : 0 },
    };
    this.clouds = new Clouds(this.renderer, T);
    Object.assign(uniforms, this.clouds.uniforms, { cloudMap: { value: this.clouds.target.texture } });
    // direct = march the clouds here (used once, for reflections); otherwise read the ready-made cloud image.
    const skyMat = (direct) => new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthWrite: false, fog: false, defines: { STEPS: 32 },
      vertexShader: 'varying vec3 d; varying vec4 s; void main(){ d=position; s=gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d; varying vec4 s; uniform vec3 top,low,sun; uniform float night; uniform sampler2D cloudMap;
        ${direct ? cloudGLSL : ''}
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        vec4 cover4(){ vec2 px=1./vec2(textureSize(cloudMap,0)), u=s.xy/s.w*.5+.5; vec4 a=vec4(0.); // small blur hides the march's grain
          for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) a+=texture2D(cloudMap,u+vec2(i,j)*px)*float((2-abs(i))*(2-abs(j))); return a/16.; }
        void main(){ vec3 v=normalize(d); float e=max(v.y,0.);
          vec3 c=mix(low,top,pow(e,.55));
          if(night<.5){ float s=max(dot(v,sun),0.); c+=vec3(1.,.9,.7)*(pow(s,900.)*3.+pow(s,12.)*.12${direct ? '' : '+smoothstep(.99985,.99993,s)*90.'}); }
          else { vec2 g=v.xz/(e+.3)*210.; float st=step(.9975,h(floor(g)))*smoothstep(.5,.1,length(fract(g)-.5)); c+=st*smoothstep(.1,.5,e)*.8; }
          vec4 k=${direct ? 'clouds(vec3(0.),v,.5)' : 'cover4()'}; c=c*(1.-k.a)+k.rgb;
          ${direct ? '' : 'c*=1.+.035*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));'} // fine grain, so smooth blue does not show steps
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(3500, 32, 20), skyMat(false));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    this.root.add(this.dome);

    // Reflections for the paintwork come from a tiny version of the same sky.
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), skyMat(true)));
    env.add(new THREE.Mesh(new THREE.CircleGeometry(49, 24).rotateX(-Math.PI / 2).translate(0, -3, 0), new THREE.MeshBasicMaterial({ color: T.night ? 0x1c1d22 : 0x3a3c40 })));
    // Trees, stands and barriers around the horizon
    env.add(new THREE.Mesh(new THREE.CylinderGeometry(46, 46, 14, 32, 1, true).translate(0, 2.5, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(T.grass[1]).lerp(new THREE.Color(0x3c4046), 0.6).multiplyScalar(T.night ? 0.25 : 0.55), side: THREE.BackSide })));
    if (T.night) for (let i = 0; i < 10; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(7, 2, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 9.5, 11) }));
      b.position.set(Math.cos(i * 0.63) * 30, 19, Math.sin(i * 0.63) * 30); env.add(b);
    }
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.env = pm.fromScene(env, 0.02, 0.1, 100); pm.dispose();
    env.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); // only needed for that one capture
    this.scene.environment = this.env.texture; this.scene.environmentIntensity = T.night ? 0.8 : 0.45;

    this.root.add(new THREE.HemisphereLight(T.hemi[0], T.hemi[1], T.hemi[2]));
    const sun = this.sun = new THREE.DirectionalLight(T.sun, T.sunPow);
    sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 420 });
    sun.shadow.bias = -0.00008; sun.shadow.normalBias = 0.03;
    this.sunDir = new THREE.Vector3(...T.sunDir).normalize();
    this.root.add(sun, sun.target);
  }

  follow(pos, cam) {
    this.dome.position.copy(cam.position);
    this.forest.update(cam.position, performance.now() / 1000);
    // Move the shadow map in whole pixels only, so shadow edges stay still while the car drives.
    const d = this.sunDir, k = 110 / this.sun.shadow.mapSize.x, X = this._sx ||= new THREE.Vector3(0, 1, 0).cross(d).normalize(), Y = this._sy ||= d.clone().cross(X), t = this.sun.target.position;
    const a = pos.dot(X), b = pos.dot(Y);
    t.copy(pos).addScaledVector(X, Math.round(a / k) * k - a).addScaledVector(Y, Math.round(b / k) * k - b);
    this.sun.position.copy(t).addScaledVector(d, 200);
  }

  terrain() {
    const S = 4200, n = 210, g = new THREE.PlaneGeometry(S, S, n, n).rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3);
    const heights = new Float32Array(p.count); this.ground = { S, n, heights };
    // Pull vertices towards the middle so the mesh is finest near the circuit.
    const warp = (v) => { const t = v / (S / 2); return (S / 2) * (0.45 * t + 0.55 * t * t * t); };
    const a = new THREE.Color(this.theme.grass[0]), b = new THREE.Color(this.theme.far), sand = new THREE.Color(0xdccb9f), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = warp(p.getX(i)), z = warp(p.getZ(i)), y = this.height(x, z);
      p.setXYZ(i, x, y, z); heights[i] = y;
      c.copy(a).lerp(b, clamp(0.5 + noise(x * 3, z * 3) * 0.8, 0, 1)).multiplyScalar(0.88 + this.rand() * 0.16);
      if (this.theme.sea && z > 440) c.lerp(sand, smooth((1.5 - y) / 3));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    this.add(g, this.mat({ vertexColors: true }));
    if (this.theme.sea) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(9000, 4000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1b6f93, roughness: 0.18, metalness: 0.1, envMapIntensity: 1.6 }));
      m.position.set(0, -2.6, 2350); this.root.add(m);
    }
  }

  // Strip along the track. offs: array of functions (i) => lateral offset, from left to right.
  ribbon(offs, lift, color, from = 0, count = this.track.N, uv = 8) {
    const T = this.track, W = offs.length, pos = [], col = [], tex = [], idx = [], c = new THREE.Color();
    for (let q = 0; q <= count; q++) {
      const i = mod(from + q, T.N), nx = Math.cos(T.h[i]), nz = -Math.sin(T.h[i]);
      for (let j = 0; j < W; j++) {
        const o = offs[j](i, from + q);
        pos.push(T.x[i] + nx * o, T.y[i] + lift, T.z[i] + nz * o);
        tex.push(o / uv, (from + q) * T.ds / uv);
        color(c, i, o, j); col.push(c.r, c.g, c.b);
        if (q < count && j < W - 1) {
          const A = q * W + j, B = A + 1, C = A + W, D = C + 1;
          idx.push(B, D, A, D, C, A);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  overlay(o, k = 1) { return this.mat({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k * 2, ...o }); }

  road() {
    const T = this.track, th = this.theme, R = this.rand;
    const grain = (lo, hi, dots) => canvasTex(512, 512, (x, w, h) => {
      const d = x.createImageData(w, h);
      for (let i = 0; i < d.data.length; i += 4) { const v = lo + R() * (hi - lo); d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
      x.putImageData(d, 0, 0);
      for (let i = 0; i < dots; i++) { x.fillStyle = `rgba(0,0,0,${R() * 0.035})`; x.beginPath(); x.ellipse(R() * w, R() * h, 10 + R() * 50, 5 + R() * 25, R() * 3, 0, 7); x.fill(); }
    });
    const cross = Array.from({ length: 15 }, (_, j) => () => HW - j * (2 * HW) / 14);
    const base = new THREE.Color(th.night ? 0x54565c : 0x5d5f64);
    const patch = Array.from({ length: 60 }, () => 0.94 + R() * 0.1);
    this.add(this.ribbon(cross, 0, (c, i, o) => {
      const d = Math.abs(o - T.line[i]); // rubbered-in racing line
      const g = Math.exp(-d * d / 4.5) * (0.2 + 0.2 * Math.min(1, Math.abs(T.lineK[i]) * 60));
      c.copy(base).multiplyScalar(patch[Math.floor(i / T.N * 60)] * (1 - g));
    }), ground(this.mat({ vertexColors: true }), 'asphalt', { tile: 1.8, strength: 1.35, rubber: base.r }));

    // Verges, gravel traps
    const gA = new THREE.Color(th.grass[0]), gB = new THREE.Color(th.grass[1]), gravel = new THREE.Color(th.gravel);
    const mow = (c, i) => c.copy(Math.floor(i / 6) % 2 ? gA : gB);
    const gtex = grain(190, 255, 0);
    const vm = ground(this.mat({ vertexColors: true, map: gtex }), 'turf', { tile: 2.2, strength: th.night ? 0.5 : 0.8 });
    this.add(this.ribbon([(i) => T.wallL[i] + 0.6, (i) => (T.wallL[i] + HW) / 2, () => HW - 0.02], -0.01, mow), vm);
    this.add(this.ribbon([() => -HW + 0.02, (i) => -(T.wallR[i] + HW) / 2, (i) => -T.wallR[i] - 0.6], -0.01, mow), vm);
    const gm = ground(this.overlay({ vertexColors: true }), 'gravel', { tile: 1.6 });
    for (const [arr, wall, s] of [[T.trapL, T.wallL, 1], [T.trapR, T.wallR, -1]]) this.runs(arr, (from, len) => {
      const inner = (i, q) => s * (HW + 3 + (1 - smooth(Math.min(q - from, from + len - q) / 5)) * (wall[i] - HW - 3.2)), outer = (i) => s * (wall[i] - 0.1);
      this.add(this.ribbon(s > 0 ? [outer, inner] : [inner, outer], 0.015, (c) => c.copy(gravel).multiplyScalar(0.92 + R() * 0.12), from, len), gm);
    });

    // White lines
    const white = (c) => c.set(0xf4f4f2), lm = this.overlay({ vertexColors: true, roughness: 0.7 });
    for (const o of [HW - 0.02, -HW + 0.2]) this.add(this.ribbon([() => o, () => o - 0.18], 0.012, white), lm);

    // Kerbs: on the inside of each corner, plus the exit on the outside
    const stripes = canvasTex(8, 64, (x) => { x.fillStyle = '#f2f2f0'; x.fillRect(0, 0, 8, 64); x.fillStyle = th.night ? '#1d4fc4' : '#d01f26'; x.fillRect(0, 0, 8, 32); });
    stripes.magFilter = THREE.NearestFilter;
    const km = ribbed(this.overlay({ vertexColors: true, map: stripes, roughness: 0.6 }, 2));
    const kerb = (from, len, s) => {
      const w = (q) => KERB * smooth(Math.min(q - from, from + len - q) / 3);
      const a = () => s * (HW - 0.1), b = (i, q) => s * (HW + w(q));
      this.add(this.ribbon(s > 0 ? [b, a] : [a, b], 0.035, (c) => c.set(0xffffff), from, len, 3), km);
    };
    for (const c of T.corners) {
      const len = c.to - c.from;
      kerb(c.from - 3, len + 6, c.sign);
      if (c.k > 1 / 130) { kerb(c.to - Math.round(len * 0.25), Math.round(len * 0.25) + 14, -c.sign); kerb(c.from - 12, 14, -c.sign); }
    }
  }

  runs(arr, fn) {
    const N = arr.length; let s = 0;
    while (arr[s]) s++;
    for (let q = 0, from = -1; q <= N; q++) {
      const on = arr[(s + q) % N];
      if (on && from < 0) from = s + q;
      if (!on && from >= 0) { fn(from, s + q - from); from = -1; }
    }
  }

  barriers() {
    const T = this.track;
    const words = ['APEX TYRES', 'VOLTA', 'HELIX OIL', 'NORDWIND', 'KITE AIR', 'PULSE', 'ORBITAL', 'TERRA BANK'];
    const cols = ['#0d3b8c', '#c8202b', '#f3f3f0', '#0f7a55', '#111417', '#f0b400', '#5a2a86', '#e9612a'];
    const ads = canvasTex(4096, 128, (x, w, h) => {
      words.forEach((t, i) => {
        const W = w / 8; x.fillStyle = cols[i]; x.fillRect(i * W, 0, W, h);
        x.fillStyle = ['#f3f3f0', '#f0b400'].includes(cols[i]) ? '#111' : '#fff';
        x.font = `italic 700 84px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, i * W + W / 2, h / 2 + 4, W - 50);
      });
    });
    const steel = canvasTex(64, 64, (x) => {
      x.fillStyle = '#b9bec3'; x.fillRect(0, 0, 64, 64);
      for (const y of [4, 25, 46]) { const g = x.createLinearGradient(0, y, 0, y + 17); g.addColorStop(0, '#dfe3e6'); g.addColorStop(0.5, '#8b9197'); g.addColorStop(1, '#c9ced2'); x.fillStyle = g; x.fillRect(0, y, 64, 17); }
      x.fillStyle = '#6d7278'; x.fillRect(0, 0, 4, 64);
    });
    const wall = (get, s, mat, useful, hgt, uLen) => {
      const pos = [], uv = [], idx = [];
      for (let q = 0; q <= T.N; q++) {
        const i = q % T.N, o = s * get(i), x = T.x[i] + Math.cos(T.h[i]) * o, z = T.z[i] - Math.sin(T.h[i]) * o;
        const u = s * q * T.ds / uLen;
        pos.push(x, T.y[i] - 0.05, z, x, T.y[i] + hgt, z); uv.push(u, 0, u, 1);
        if (q < T.N && useful(i)) { const a = q * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals(); this.add(g, mat, { cast: true });
    };
    const adM = this.mat({ map: ads, side: THREE.DoubleSide, roughness: 0.6 }), stM = this.mat({ map: steel, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.3 });
    // Adverts where cars look straight at the barrier (corner exits, start straight), steel elsewhere
    const isAd = (i) => { const r = T.rel(i * T.ds); if (Math.abs(r) < 230) return true; return Math.floor(i / 55) % 3 === 0; };
    wall((i) => T.wallL[i], 1, adM, isAd, 1.15, 72); wall((i) => T.wallL[i], 1, stM, (i) => !isAd(i), 1.0, 4);
    wall((i) => T.wallR[i], -1, adM, isAd, 1.15, 72); wall((i) => T.wallR[i], -1, stM, (i) => !isAd(i), 1.0, 4);

    // Tyre stacks facing the outside of slow corners
    const pts = [];
    for (const c of T.corners) if (c.k > 1 / 60) for (let i = c.from; i < c.to + 4; i++) {
      const j = mod(i, T.N), s = -c.sign, rel = T.rel(j * T.ds);
      if (rel > T.pitIn - 60 && rel < T.pitOut + 60) continue;
      for (const f of [0, 0.5]) { const p = T.pose((i + f) * T.ds, s * ((s > 0 ? T.wallL : T.wallR)[j] - 0.55)); pts.push([p.x, p.y, p.z, p.h]); }
    }
    if (pts.length) {
      const g = new THREE.CylinderGeometry(0.5, 0.5, 1.05, 10).translate(0, 0.5, 0);
      const m = new THREE.InstancedMesh(g, this.mat({}), pts.length), o = new THREE.Object3D(), c = new THREE.Color();
      pts.forEach((p, i) => { o.position.set(p[0], p[1], p[2]); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(Math.floor(i / 4) % 2 ? 0xe8e8e8 : 0x1b1b1d)); });
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.root.add(m);
    }
  }

  // Place an object at (s, lateral); its local -x... +z axis runs along the track.
  at(obj, s, lat, dy = 0) {
    const p = this.track.pose(s, lat);
    obj.position.set(p.x, p.y + dy, p.z); obj.rotation.y = p.h; this.root.add(obj); return obj;
  }
  box(w, h, d, mat, x = 0, y = 0, z = 0, cast = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; return m;
  }

  start() {
    const T = this.track, white = this.overlay({ color: 0xf5f5f5 }, 3);
    const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    const put = (geo, s, lat) => { const p = T.pose(s, lat), m = this.add(geo, white); m.position.set(p.x, p.y + 0.02, p.z); m.rotation.y = p.h; };
    const chk = canvasTex(128, 16, (x) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 8, j * 8, 8, 8); } });
    const line = this.add(flat(2 * HW, 1.6), this.overlay({ map: chk }, 3)); const p0 = T.pose(0); line.position.set(p0.x, p0.y + 0.02, p0.z); line.rotation.y = p0.h;
    for (let i = 0; i < 10; i++) {
      const s = -9 - i * 8.5 + 3.1, lat = i % 2 ? -3.1 : 3.1;
      put(flat(2.6, 0.2), s, lat); put(flat(0.16, 1.4), s - 0.7, lat + 1.3); put(flat(0.16, 1.4), s - 0.7, lat - 1.3);
    }
    // Gantry with the five start lights
    const g = new THREE.Group(), dark = this.mat({ color: 0x1b1e23, roughness: 0.6 });
    for (const x of [HW + 2.4, -HW - 2.4]) g.add(this.box(0.6, 8, 0.6, dark, x, 4));
    g.add(this.box(2 * HW + 5.4, 1.7, 0.8, dark, 0, 8));
    const sign = canvasTex(1024, 96, (x, w, h) => { x.fillStyle = '#e10a17'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = `italic 700 72px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(T.def.name.toUpperCase() + ' GRAND PRIX', w / 2, h / 2 + 4); }, false);
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(2 * HW + 5, 1.4), new THREE.MeshBasicMaterial({ map: sign })); sg.rotation.y = Math.PI; sg.position.set(0, 8, -0.42); g.add(sg);
    this.lamps = [];
    for (let i = 0; i < 5; i++) {
      const x = 2.8 - i * 1.4;
      g.add(this.box(0.85, 1.9, 0.3, dark, x, 6.2, -0.3));
      const m = new THREE.MeshBasicMaterial({ color: 0x250505 }); this.lamps.push(m);
      for (const y of [6.6, 5.8]) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.31, 20), m); l.rotation.y = Math.PI; l.position.set(x, y, -0.47); g.add(l); }
    }
    this.at(g, 10, 0);
  }

  setLights(n) { this.lamps.forEach((m, i) => (i < n ? m.color.setRGB(9, 0.16, 0.1) : m.color.set(0x250505))); }

  pits() {
    const T = this.track, s = T.pitSide, N = T.N;
    const from = Math.round(T.pitIn / T.ds), len = Math.round((T.pitOut - T.pitIn) / T.ds);
    const rel = (q) => clamp(q * T.ds, T.pitIn + 0.01, T.pitOut - 0.01);
    const mid = (q) => { const b = T.pitBlend(rel(q)); return (HW - 2) + (T.pitLatC - HW + 2) * b; };
    const inner = (i, q) => s * Math.max(HW - 0.1, mid(q) - 3.4), outer = (i, q) => s * Math.max(HW - 0.1, mid(q) + 3.6);
    const tarmac = ground(this.overlay({ vertexColors: true }, 1), 'asphalt', { tile: 1.8, strength: 1 });
    this.add(this.ribbon(s > 0 ? [outer, inner] : [inner, outer], 0.02, (c) => c.set(0x4a4c51), from, len), tarmac);
    const yl = (c) => c.set(0xf5c518), a = (i, q) => s * Math.max(HW, mid(q) - 1.9), b = (i, q) => a(i, q) + 0.14;
    this.add(this.ribbon([b, a], 0.03, yl, from + 12, len - 24), this.overlay({ vertexColors: true }, 3));

    // Pit wall between track and lane
    const conc = this.mat({ color: 0xd9dbdd }), dark = this.mat({ color: 0x23272d, roughness: 0.5, metalness: 0.2 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x22313c, roughness: 0.12, metalness: 0.6, envMapIntensity: 1.5 });
    const wallFrom = T.pitIn + 62, wallTo = T.pitOut - 62, wl = wallTo - wallFrom, wm = (wallFrom + wallTo) / 2;
    this.at(this.box(0.35, 1.1, wl, conc, 0, 0.55), wm, s * (HW + 3.5));
    TEAMS.forEach((t, i) => {
      const r = T.boxRel(i, false) + 4;
      const st = new THREE.Group();
      st.add(this.box(1.2, 0.15, 5, this.mat({ color: t.body, roughness: 0.4 }), 0, 2.5), this.box(0.1, 1.4, 4.6, dark, s * 0.1, 1.8));
      this.at(st, r, s * (HW + 3.5));
      const mark = this.add(new THREE.PlaneGeometry(2.4, 5.6).rotateX(-Math.PI / 2), this.overlay({ color: t.css }, 4));
      for (const off of [0, 8]) { const p = T.pose(T.boxRel(i, false) + off, s * T.pitLatC), m = off ? mark.clone() : mark; m.position.set(p.x, p.y + 0.03, p.z); m.rotation.y = p.h; if (off) this.root.add(m); }
    });
    // Garages: one bay per team, then a glazed upper floor
    const bl = 150, bg = new THREE.Group();
    bg.add(this.box(12, 12, bl, conc, s * 6, -1.6), this.box(10.5, 3, bl - 2, glass, s * 5.6, 6), this.box(14, 0.45, bl + 3, dark, s * 5, 7.8));
    TEAMS.forEach((t, i) => {
      const z = T.boxRel(i, false) + 4 + 38;
      for (const o of [-6, 6]) bg.add(this.box(0.2, 3.2, 10, dark, -s * 0.05, 1.7, z + o, false));
      const lab = canvasTex(512, 48, (x, w, h) => { x.fillStyle = t.css; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = `italic 700 38px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t.name.toUpperCase(), w / 2, h / 2 + 2); }, false);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(22, 0.9), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.6, emissive: 0xffffff, emissiveMap: lab, emissiveIntensity: this.theme.night ? 0.6 : 0.1 }));
      m.position.set(-s * 0.12, 3.8, z); m.rotation.y = -s * Math.PI / 2; bg.add(m);
    });
    this.at(bg, -38, s * (HW + 13.4));
  }

  stands() {
    const T = this.track, R = this.rand;
    const crowd = canvasTex(1024, 256, (x, w, h) => {
      x.fillStyle = '#4b5058'; x.fillRect(0, 0, w, h);
      const c = ['#e9e4da', '#c9302c', '#2b5fa8', '#f0b429', '#1f2328', '#f7f7f7', '#2e8b67', '#e8742c'];
      for (let r = 0; r < 16; r++) for (let i = 0; i < 128; i++) if (R() < 0.86) {
        const px = i * 8 + R() * 2, py = r * 16;
        x.fillStyle = c[Math.floor(R() * 8)]; x.fillRect(px, py + 6, 6, 9);
        x.fillStyle = ['#e8b996', '#a9714b', '#6d4630', '#f1cdb0'][Math.floor(R() * 4)]; x.fillRect(px + 1, py + 1, 4, 5);
      }
    });
    const frame = this.mat({ color: 0x8d949c, side: THREE.DoubleSide }), roof = this.mat({ color: 0xe6e9ec, side: THREE.DoubleSide, roughness: 0.5 });
    const seat = this.mat({ map: crowd, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: crowd, emissiveIntensity: this.theme.night ? 0.22 : 0.06 });
    const stand = (len) => {
      const g = new THREE.Group(), pos = [], uv = [], idx = [], rows = 14;
      for (let r = 0; r < rows; r++) {
        const y = 1.6 + r * 0.62, x = r * 0.95, n = pos.length / 3;
        pos.push(x, y, -len / 2, x, y, len / 2, x, y + 0.62, -len / 2, x, y + 0.62, len / 2, x + 0.95, y + 0.62, -len / 2, x + 0.95, y + 0.62, len / 2);
        const v0 = r / 16, v1 = (r + 1) / 16;
        uv.push(0, v0, len / 32, v0, 0, v1 - 0.01, len / 32, v1 - 0.01, 0, v1 - 0.012, len / 32, v1 - 0.012);
        idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2, n + 2, n + 3, n + 4, n + 3, n + 5, n + 4);
      }
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); q.setIndex(idx); q.computeVertexNormals();
      const m = new THREE.Mesh(q, seat); m.receiveShadow = true; g.add(m);
      g.add(this.box(0.2, 5, len, frame, 0, -0.9), this.box(0.3, 14, len, frame, 13.4, 3.4));
      const rf = this.box(13, 0.3, len + 2, roof, 8, 13.2); rf.rotation.z = -0.08; g.add(rf);
      for (let z = -len / 2; z <= len / 2; z += len / 4) g.add(this.box(0.3, 6, 0.3, frame, 13, 10.6, z));
      return g;
    };
    const place = (s, side, len) => {
      const w = T.lerp(side > 0 ? T.wallL : T.wallR, s), p = T.pose(s, side * (w + 11));
      if (this.near(p.x, p.z) < w + 8) return;
      const g = stand(len); this.at(g, s, side * (w + 3)); if (side < 0) g.rotation.y += Math.PI;
    };
    this.noTree = [];
    for (let i = 0; i < 4; i++) place(-190 + i * 72, -T.pitSide, 64);
    for (const c of T.corners) if (c.k > 1 / 62) {
      const s = (c.from + c.to) / 2 * T.ds, straight = c.from * T.ds - 60;
      place(straight, -c.sign, 44); if (c.k > 1 / 40) place(s, -c.sign, 26);
    }
  }

  boards() {
    const T = this.track;
    const tex = (t) => canvasTex(96, 64, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 96, 64); x.fillStyle = '#111'; x.font = `700 50px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 48, 35); }, false);
    const mats = Object.fromEntries([50, 100, 150].map((d) => [d, new THREE.MeshBasicMaterial({ map: tex(String(d)), side: THREE.DoubleSide, color: this.theme.night ? 0xcccccc : 0xffffff })]));
    const post = this.mat({ color: 0x333333 });
    T.corners.forEach((c, n) => {
      const prev = T.corners[(n + T.corners.length - 1) % T.corners.length];
      const gap = mod(c.from - prev.to, T.N) * T.ds;
      for (const d of [50, 100, 150]) if (gap > d + 40 && c.k > 1 / 90) {
        const g = new THREE.Group(), b = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.1), mats[d]);
        b.rotation.y = Math.PI; b.position.y = 1.7; g.add(b, this.box(0.1, 1.3, 0.1, post, 0, 0.6, 0.06));
        const side = -c.sign, w = T.lerp(side > 0 ? T.wallL : T.wallR, c.from * T.ds - d);
        this.at(g, c.from * T.ds - d, side * Math.min(HW + 3.4, w - 1));
      }
    });
    // DRS markers
    const dt = canvasTex(128, 64, (x) => { x.fillStyle = '#0b8f4d'; x.fillRect(0, 0, 128, 64); x.fillStyle = '#fff'; x.font = `italic 700 50px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('DRS', 64, 35); }, false);
    for (const z of T.drs) { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicMaterial({ map: dt, side: THREE.DoubleSide })); b.rotation.y = Math.PI; b.position.y = 2; g.add(b, this.box(0.1, 1.5, 0.1, post, 0, 0.7, 0.06)); this.at(g, z.from, -T.pitSide * (HW + 3.4)); }
  }

  // Height of the drawn terrain mesh (not the ideal surface), so trees never float over coarse far hills.
  meshHeight(x, z) {
    const { S, n, heights } = this.ground;
    const grid = (v) => { // undo the vertex spacing used in terrain()
      const y = v / (S / 2); let t = y;
      for (let k = 0; k < 8; k++) t -= (0.45 * t + 0.55 * t * t * t - y) / (0.45 + 1.65 * t * t);
      return clamp((t + 1) / 2 * n, 0, n - 1e-3);
    };
    const gx = grid(x), gz = grid(z), i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, at = (a, b) => heights[(j + b) * (n + 1) + i + a];
    return u + v < 1 ? at(0, 0) + u * (at(1, 0) - at(0, 0)) + v * (at(0, 1) - at(0, 0)) : at(1, 1) + (1 - u) * (at(0, 1) - at(1, 1)) + (1 - v) * (at(1, 0) - at(1, 1));
  }

  // Where the trees stand. How they look and are drawn is in trees.js.
  trees() {
    const R = this.rand, th = this.theme, pine = th.trees === 'pine', EDGE = 450, start = this.track.pose(0), spots = [];
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const s of this.samples) { x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]); z0 = Math.min(z0, s[1]); z1 = Math.max(z1, s[1]); }
    for (let t = 0; t < th.treeCount * 40 && spots.length < th.treeCount; t++) {
      const x = x0 - EDGE + R() * (x1 - x0 + 2 * EDGE), z = z0 - EDGE + R() * (z1 - z0 + 2 * EDGE);
      if (th.sea && z > 440) continue;
      if (noise(x * 2.2, z * 2.2) < (pine ? -0.12 : 0.02) && R() > (pine ? 0.06 : 0.12)) continue; // clearings between the woods
      const d = this.near(x, z);
      if (d < 42 || (d > 220 && R() > 0.6) || Math.hypot(x - start.x, z - start.z) < 60) continue;
      const y = this.meshHeight(x, z), dark = th.night ? clamp(1.15 - d / 150, 0.2, 1) : 1; // at night the floodlights only reach so far
      spots.push([x, y - 0.3, z, 0.65 + R() * 0.8, R() * 6.28, (0.8 + R() * 0.35) * dark, (this.meshHeight(x + 2, z) - y) / 2, (this.meshHeight(x, z + 2) - y) / 2]);
    }
    this.treeTotal = spots.length;
    this.forest = new Forest(this.renderer, this.root, th, this.track.def.id, spots, new THREE.Vector3(...th.sunDir).normalize());
  }

  floodlights() {
    const T = this.track, poles = [];
    for (let s = 20, i = 0; s < T.L; s += 62, i++) {
      const side = i % 2 ? 1 : -1, rel = T.rel(s);
      const sd = rel > T.pitIn - 40 && rel < T.pitOut + 40 ? -T.pitSide : side;
      const lat = sd * (T.lerp(sd > 0 ? T.wallL : T.wallR, s) + 2), p = T.pose(s, lat);
      poles.push([p.x, p.y, p.z, p.h + (sd > 0 ? Math.PI : 0)]);
    }
    const pole = new THREE.CylinderGeometry(0.14, 0.24, 16, 6).translate(0, 7, 0), head = new THREE.BoxGeometry(0.4, 1.3, 3.4).translate(0.3, 15, 0);
    const inst = (g, m) => { const q = new THREE.InstancedMesh(g, m, poles.length), o = new THREE.Object3D(); poles.forEach((p, i) => { o.position.set(p[0], p[1], p[2]); o.rotation.y = p[3]; o.updateMatrix(); q.setMatrixAt(i, o.matrix); }); q.frustumCulled = false; this.root.add(q); };
    inst(pole, this.mat({ color: 0x555b66 })); inst(head, new THREE.MeshBasicMaterial({ color: new THREE.Color(17, 18, 21) }));
    // Soft glow sprites and pools of light on the tarmac
    const glow = canvasTex(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(210,225,255,.4)'); g.addColorStop(1, 'rgba(180,200,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }, false);
    const pg = new THREE.BufferGeometry().setFromPoints(poles.map((p) => new THREE.Vector3(p[0], p[1] + 15, p[2])));
    const pts = new THREE.Points(pg, new THREE.PointsMaterial({ map: glow, size: 15, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.2, fog: false })); pts.frustumCulled = false; this.root.add(pts);
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [].concat(o.material || [])) { for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap']) if (m[k]) m[k].dispose(); m.dispose(); }
    });
    this.sun.shadow.map?.dispose(); this.env.dispose(); this.clouds.dispose(); this.forest.dispose();
  }
}
