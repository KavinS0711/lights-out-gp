// Heat haze. Hot air bends light, so whatever is behind it wobbles. This draws a small image that says how far
// to shift each pixel: behind every exhaust, and low over the distant road on a dry day.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const PUFFS = 6, MOST = 10 * PUFFS;
const NOISE = `
  float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
  vec2 wobble(vec3 p){ return vec2(noise(p) + noise(p * 2.3 + 7.) * .5, noise(p + 31.) + noise(p * 2.3 + 53.) * .5) - .75; }
  uniform highp sampler2D depth; uniform vec2 range; uniform float time, aspect;
  float dist(vec2 u){ float d = texture2D(depth, u).r; return range.x * range.y / (range.y - (range.y - range.x) * d); }`;

export class HeatHaze {
  constructor(renderer) {
    this.renderer = renderer; this.on = true; this.road = 0;
    this.target = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RGFormat, type: THREE.HalfFloatType, depthBuffer: false });
    const u = this.u = { depth: { value: null }, range: { value: new THREE.Vector2() }, time: { value: 0 }, aspect: { value: 1 }, res: { value: new THREE.Vector2() } };
    this.ground = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...u, corner: { value: new THREE.Vector2() }, turn: { value: new THREE.Matrix4() } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 u; uniform vec2 corner; uniform mat4 turn; ${NOISE}
        void main(){
          vec3 d = normalize(mat3(turn) * vec3((u * 2. - 1.) * corner, -1.));
          float k = smoothstep(.05, .008, abs(d.y + .01)); // only where you look along the road, not down at it
          if (k > 0.) k *= smoothstep(45., 190., dist(u));
          vec2 w = k > 0. ? wobble(vec3(atan(d.x, d.z) * 75., d.y * 190. - time * 2.2, time * .9)) : vec2(0.);
          gl_FragColor = vec4(w * vec2(.0036 / aspect, .0060) * k, 0., 1.);
        }`,
    }));
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    this.puff = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4); this.power = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    g.setAttribute('puff', this.puff); g.setAttribute('power', this.power);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute vec4 puff; attribute float power; varying vec2 q; varying vec3 at; varying float z, k;
        void main(){ vec4 m = viewMatrix * vec4(puff.xyz, 1.); m.xy += position.xy * puff.w; q = position.xy; z = -m.z; k = power * smoothstep(.8, 2.5, z); at = puff.xyz + vec3(position.xy * puff.w, 0.); gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 q; varying vec3 at; varying float z, k; uniform vec2 res; ${NOISE}
        void main(){ float r = dot(q, q); if (r > 1.) discard;
          float behind = smoothstep(0., .6, dist(gl_FragCoord.xy / res) - z); // hot air only bends what is behind it
          if (behind <= 0.) discard;
          vec2 w = wobble(vec3(q * 2.6, time * 7. + at.x * .7) + vec3(0., -time * 5., 0.));
          gl_FragColor = vec4(w * vec2(1. / aspect, 1.) * (1. - r) * (1. - r) * k * behind * .07 / max(z, 2.), 0., 1.); }`,
    }));
    m.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.scene.add(m);
  }

  setWorld(world) { this.road = world.theme.wet || world.theme.night ? 0 : 1; }

  /** Returns the image of shifts, or null when there is nothing to bend. */
  draw(src, camera, models, cars, time) {
    if (!this.on) return null;
    let n = 0;
    models.forEach((m, i) => {
      const c = cars[i], g = m.group; if (!g.visible || g.position.distanceToSquared(camera.position) > 3600) return;
      const s = Math.sin(c.h), k = Math.cos(c.h), slope = Math.tan(c.pitch), v = Math.abs(c.v), work = 0.35 + 0.65 * (c.throttle || 0), gap = 0.32 + v * 0.0035;
      for (let j = 0; j < PUFFS; j++) {
        const back = 2.35 + j * gap; // drawn out behind the car at speed, rising when it is parked
        this.puff.setXYZW(n, g.position.x - s * back, g.position.y + 0.5 - slope * back + j * 0.13 / (1 + v * 0.05), g.position.z - k * back, 0.2 + j * 0.085);
        this.power.setX(n++, work * (1 - j / PUFFS));
      }
    });
    if (!n && !this.road) return null;
    const r = this.renderer, u = this.u, w = Math.ceil(src.width / 3), h = Math.ceil(src.height / 3), clear = r.autoClear, alpha = r.getClearAlpha();
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    this.geo.instanceCount = n; this.puff.needsUpdate = this.power.needsUpdate = true;
    u.depth.value = src.depthTexture; u.range.value.set(camera.near, camera.far); u.time.value = time % 1000; u.aspect.value = camera.aspect; u.res.value.set(w, h);
    r.autoClear = false; r.setRenderTarget(this.target);
    if (this.road) {
      const q = this.ground.material.uniforms, e = camera.projectionMatrixInverse.elements;
      q.corner.value.set(e[0], e[5]); q.turn.value.extractRotation(camera.matrixWorld); this.ground.render(r);
    } else { r.setClearAlpha(0); r.clear(); r.setClearAlpha(alpha); }
    if (n) r.render(this.scene, camera);
    r.autoClear = clear; return this.target.texture;
  }
}
