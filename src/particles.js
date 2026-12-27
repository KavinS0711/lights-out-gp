// Particle system. The CPU only writes a particle once, when it is born; the graphics chip then works out
// where it is at any moment (drag, wind, gravity, bouncing, growing, fading), so thousands cost very little.
//
// Shapes: PUFF  soft, lit cloud of mist, smoke or dust
//         STREAK thin line stretched along its motion as the camera sees it: water drops and sparks
//         CHIP  small solid piece: stones and clods of earth
//         SHRED curled strip of rubber torn off a tyre
import * as THREE from 'three';

export const PUFF = 0, STREAK = 1, CHIP = 2, SHRED = 3;
export const MAX = 20000;
const STRIDE = 20;

/** What each sort of particle is like. drag: how fast air stops it. g: gravity. bounce: speed kept when it lands. */
export const KINDS = {
  mist:   { shape: PUFF, drag: 1.7, g: 0.5, size: 0.4, grow: 2.2, life: 1.2, alpha: 0.3, color: [1.6, 1.68, 1.75] },
  plume:  { shape: PUFF, drag: 1.3, g: 0.2, size: 0.7, grow: 3.3, life: 1.9, alpha: 0.19, color: [1.6, 1.68, 1.75] },
  drop:   { shape: STREAK, drag: 0.7, g: 9.8, size: 0.007, life: 0.75, alpha: 0.42, color: [1.5, 1.56, 1.62], bounce: 0 },
  splash: { shape: STREAK, drag: 0.5, g: 9.8, size: 0.003, life: 0.35, alpha: 0.4, color: [1.3, 1.35, 1.4], bounce: 0 },
  smoke:  { shape: PUFF, drag: 1.6, g: -0.5, size: 0.4, grow: 2.6, life: 1.3, alpha: 0.18, color: [0.95, 0.95, 0.97] },
  dust:   { shape: PUFF, drag: 1.5, g: 0.3, size: 0.4, grow: 2.8, life: 1.5, alpha: 0.2, color: [0.62, 0.5, 0.33] },
  chip:   { shape: CHIP, drag: 0.2, g: 9.8, size: 0.035, life: 1.3, alpha: 1, color: [0.5, 0.42, 0.3], bounce: 0.35 },
  rubber: { shape: SHRED, drag: 0.9, g: 9.8, size: 0.021, life: 3.2, alpha: 1, color: [0.045, 0.045, 0.05], bounce: 0.4 },
  spark:  { shape: STREAK, drag: 0.4, g: 9.8, size: 0.013, life: 0.8, alpha: 1, color: [26, 9, 1.4], bounce: 0.45, glow: 1 },
};

// Four different cloudy blobs in one picture, so puffs do not all look alike
function puffTexture() {
  const N = 64, data = new Uint8Array(N * N * 4), G = 32;
  let seed = 777; const grid = Float32Array.from({ length: G * G }, () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const at = (x, y) => grid[((y % G) * G) + (x % G)], q = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = q(x - i), v = q(y - j), a = at(i, j) + (at(i + 1, j) - at(i, j)) * u, b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u; return a + (b - a) * v; };
  for (let y = 0; y < N * 2; y++) for (let x = 0; x < N * 2; x++) {
    const u = (x % N + 0.5) / N, v = (y % N + 0.5) / N, ox = x < N ? 0 : 11, oy = y < N ? 0 : 13, d = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = noise(u * 4 + ox, v * 4 + oy) * 0.55 + noise(u * 9 + oy, v * 9 + ox) * 0.3 + noise(u * 18 + ox, v * 18 + oy) * 0.15;
    data[y * N * 2 + x] = 255 * Math.max(0, Math.min(1, q(Math.max(0, 1 - d)) * (0.45 + n * 1.3)));
  }
  const t = new THREE.DataTexture(data, N * 2, N * 2, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export class Particles {
  /** depth: { value } holding a scene depth texture, used to fade puffs where they touch cars and walls. */
  constructor(scene, layer, depth) {
    this.now = 0; this.next = 0; this.used = 0; this.dirty = 0; this.lost = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    this.data = new Float32Array(MAX * STRIDE);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE); this.buf.setUsage(THREE.DynamicDrawUsage);
    ['pBorn', 'pMove', 'pForm', 'pTint', 'pKind'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0; this.geo = g;
    const u = this.u = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      now: { value: 0 }, wind: { value: new THREE.Vector3() }, camVel: { value: new THREE.Vector3() }, px: { value: 0.001 },
      puffs: { value: puffTexture() }, sky: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
      depth, soft: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, range: { value: new THREE.Vector2(0.25, 5000) },
    };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: u, fog: true, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 pBorn, pMove, pForm, pTint, pKind; // place+time, speed+life, size grow drag gravity, colour, shape seed ground glow+bounce
        uniform float now, px; uniform vec3 wind, camVel;
        varying vec2 q; varying vec4 tint; varying vec3 more; varying float viewZ, high; varying vec2 atlas;
        void main(){
          float t = now - pBorn.w, f = t / pMove.w, shape = pKind.x, seed = pKind.y, ground = pKind.z;
          q = position.xy; tint = pTint; more = vec3(shape, step(1., pKind.w), f); viewZ = 0.; high = 0.; atlas = vec2(0.);
          gl_Position = vec4(2., 2., 2., 1.);
          if (t < 0. || f >= 1.) return;
          float k = pForm.z, slow = exp(-k * t), e = (1. - slow) / k;
          vec3 v = wind + (pMove.xyz - wind) * slow, p = pBorn.xyz + wind * (t - e) + pMove.xyz * e;
          float g = pForm.w, size = pForm.x + pForm.y * f * (2. - f), air = t;
          if (shape < .5) { p.y = max(pBorn.y + pMove.y * e - g * (t - e) / k, ground + size * .22); }
          else { // falls freely, then bounces once or is gone
            float h = max(0., pBorn.y - ground), hit = (pMove.y + sqrt(pMove.y * pMove.y + 2. * g * h)) / g, b = fract(pKind.w);
            v.y = pMove.y - g * t; p.y = pBorn.y + pMove.y * t - .5 * g * t * t;
            if (t > hit) { if (b < .01) return; float s = t - hit, up = (g * hit - pMove.y) * b; air = min(t, hit + 2. * up / g); v.y = up - g * s; p.y = ground + max(0., up * s - .5 * g * s * s); if (p.y <= ground) v *= 0.; }
          }
          vec4 m = viewMatrix * vec4(p, 1.); float d = -m.z;
          if (d < .3) return;
          if (shape < .5) {
            tint.a *= smoothstep(0., .08, f) * (1. - f) * smoothstep(.6, 4.5, d); // no fog bank right on the lens
            if (tint.a < .003) return;
            float a = seed * 40. + (fract(seed * 7.) - .5) * t * 1.6, c = cos(a), s = sin(a);
            m.xy += mat2(c, s, -s, c) * q * size; atlas = floor(vec2(fract(seed * 13.) * 2., fract(seed * 29.) * 2.));
            more.z = f; q = position.xy;
            high = (inverse(viewMatrix) * m).y - ground;
          } else if (shape < 1.5) {
            float wide = max(size, d * px), thin = size / wide; tint.a *= sqrt(thin) * (1. - f * f) * smoothstep(.3, 1.2, d) * (1. - smoothstep(60., 130., d) * (1. - more.y));
            vec3 r = (viewMatrix * vec4(v - camVel, 0.)).xyz * .006; float len = length(r); if (len > .42) r *= .42 / len;
            vec4 tail = m; tail.xyz -= r; if (tail.z > -.3) return;
            vec2 along = tail.xy / -tail.z - m.xy / -m.z; float l = length(along); along = l > 1e-5 ? along / l : vec2(0., 1.);
            if (q.y > 0.) m = tail;
            m.xy += vec2(-along.y, along.x) * q.x * wide + along * q.y * wide;
          } else {
            if (shape > 2.5) size = max(size, d * px * 1.4);
            float a = seed * 40. + air * (8. + seed * 14.), c = cos(a), s = sin(a); m.xy += mat2(c, s, -s, c) * q * vec2(1., .6 + seed * .4) * size; // tumbles until it lands
          }
          viewZ = m.z; gl_Position = projectionMatrix * m;
        }`,
      fragmentShader: `
        uniform sampler2D puffs; uniform highp sampler2D depth; uniform vec3 sky, sunCol, sunDir; uniform float soft; uniform vec2 res, range;
        #include <fog_pars_fragment>
        varying vec2 q; varying vec4 tint; varying vec3 more; varying float viewZ, high; varying vec2 atlas;
        void main(){
          float a = tint.a; vec3 col = tint.rgb;
          if (more.x < .5) {
            float body = texture2D(puffs, (atlas + (q * .49 + .5)) * .5).r;
            a *= smoothstep(more.z * .3, more.z * .3 + .55, body);           // thins out into wisps as it ages
            a *= smoothstep(0., .45, high);                                   // melts into the road
            if (a < .002) discard;
            if (soft > .5) { float z = texture2D(depth, gl_FragCoord.xy / res).r; z = range.x * range.y / ((range.y - range.x) * z - range.y); a *= smoothstep(0., .7, viewZ - z); }
            vec3 n = vec3(q, sqrt(max(0., 1. - dot(q, q)))); float up = dot(n, normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz)), lit = dot(n, normalize((viewMatrix * vec4(sunDir, 0.)).xyz));
            col *= sky * (.8 + .2 * up) + sunCol * (.45 + .3 * lit);
          } else if (more.x < 1.5) {
            a *= (1. - q.x * q.x) * smoothstep(1., .3, abs(q.y)); if (more.y < .5) col *= sky + sunCol * .5;
          } else { if (more.x < 2.5 ? length(q) > 1. : abs(q.y + .45 - q.x * q.x * .9) > .5 - q.x * q.x * .3) discard; a *= smoothstep(1., .8, more.z); col *= sky + sunCol * .5; }
          gl_FragColor = vec4(col, 1.);
          #ifdef USE_FOG
            if (more.y < .5) gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, -viewZ));
          #endif
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1. - more.y));       // glowing particles add light, the rest cover
        }`,
    }));
    const m = this.mesh, eye = new THREE.Vector3(); let seen = 0;
    m.frustumCulled = false; m.renderOrder = 5; m.layers.set(layer); scene.add(m);
    m.onBeforeRender = (r, s, cam) => {
      const dt = this.now - seen; r.getDrawingBufferSize(u.res.value); u.range.value.set(cam.near, cam.far);
      u.px.value = 0.7 / (u.res.value.y * cam.projectionMatrix.elements[5] * 0.5);
      if (dt < 0) u.camVel.value.set(0, 0, 0);
      else if (dt > 0) { u.camVel.value.subVectors(cam.position, eye).divideScalar(dt); if (u.camVel.value.length() > 130) u.camVel.value.set(0, 0, 0); }
      if (dt) { eye.copy(cam.position); seen = this.now; }
    };
  }

  setWorld(world) {
    const T = world.theme, u = this.u;
    u.sky.value.set(T.hemi[0]).multiplyScalar(T.hemi[2] / Math.PI); u.sunCol.value.set(T.sun).multiplyScalar(T.sunPow / Math.PI); u.sunDir.value.copy(world.sunDir);
    if (T.wet) u.wind.value.set(1.6, 0, 0.9); else u.wind.value.set(0.7, 0, 0.4);
  }

  /** ago: how long before now it was born, so a fast car leaves an even trail instead of one clump per frame. */
  emit(kind, x, y, z, vx, vy, vz, ground, o, ago = 0) {
    const K = KINDS[kind], R = Math.random(), i = this.next * STRIDE, d = this.data, c = o?.color || K.color, life = (o?.life || K.life) * (0.7 + 0.6 * R), size = (o?.size || 1) * (0.75 + 0.5 * Math.random());
    if (this.next < this.used && d[i + 3] + d[i + 7] > this.now) this.lost++; // a live one was overwritten: MAX is too small
    d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = this.now - ago;
    d[i + 4] = vx; d[i + 5] = vy; d[i + 6] = vz; d[i + 7] = life;
    d[i + 8] = K.size * size; d[i + 9] = (K.grow || 0) * size; d[i + 10] = K.drag; d[i + 11] = K.g;
    d[i + 12] = c[0]; d[i + 13] = c[1]; d[i + 14] = c[2]; d[i + 15] = K.alpha * (o?.alpha ?? 1);
    d[i + 16] = K.shape; d[i + 17] = Math.random(); d[i + 18] = ground; d[i + 19] = (K.glow || 0) + (K.bounce || 0);
    this.next = (this.next + 1) % MAX; this.used = Math.max(this.used, this.next || MAX); this.dirty++;
  }

  clear() { this.next = this.used = this.dirty = 0; this.geo.instanceCount = 0; }

  get alive() { let n = 0; for (let i = 0; i < this.used; i++) if (this.data[i * STRIDE + 3] + this.data[i * STRIDE + 7] > this.now) n++; return n; }

  update(dt, soft) {
    this.now += dt; this.u.now.value = this.now; this.u.soft.value = soft ? 1 : 0;
    this.geo.instanceCount = this.used;
    if (!this.dirty) return;
    // Send only the particles born since the last upload
    const b = this.buf; if (b.updateRanges.length === 0) this.sent = 0;
    this.sent = Math.min(MAX, (this.sent || 0) + this.dirty); this.dirty = 0; b.clearUpdateRanges();
    const from = this.next - this.sent;
    if (from >= 0) b.addUpdateRange(from * STRIDE, this.sent * STRIDE);
    else { b.addUpdateRange(0, this.next * STRIDE); b.addUpdateRange((from + MAX) * STRIDE, -from * STRIDE); }
    b.needsUpdate = true;
  }
}
