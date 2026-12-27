// Volumetric clouds. A tiling 3D noise texture fills a slab of air with cloud density; every sky ray is
// marched through that slab, and at each cloudy step a second short march towards the sun finds the shading.
// The march runs in a small off-screen image, which the sky dome then blends in.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const N = 64;
let noiseTex;

// Red: billowy cloud shapes, spread evenly over 0..1 so "cover" is close to the real fraction of sky filled.
// Green: finer detail that eats into the edges.
function cloudNoise() {
  if (noiseTex) return noiseTex;
  let seed = 4242; const R = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const worley = (f) => {
    const pts = Float32Array.from({ length: f * f * f * 3 }, R), s = f / N;
    return (x, y, z) => {
      const px = x * s, py = y * s, pz = z * s, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz); let best = 9;
      for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const X = ix + a, Y = iy + b, Z = iz + c, o = (((Z + f) % f * f + (Y + f) % f) * f + (X + f) % f) * 3;
        const dx = X + pts[o] - px, dy = Y + pts[o + 1] - py, dz = Z + pts[o + 2] - pz, d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      return 1 - Math.min(1, Math.sqrt(best));
    };
  };
  const value = (f) => {
    const v = Float32Array.from({ length: f * f * f }, R), s = f / N, at = (x, y, z) => v[((z % f) * f + (y % f)) * f + (x % f)], q = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
    return (x, y, z) => {
      x *= s; y *= s; z *= s; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = q(x - i), w = q(y - j), t = q(z - k);
      const l = (b, c) => mix(at(i, b, c), at(i + 1, b, c), u);
      return mix(mix(l(j, k), l(j + 1, k), w), mix(l(j, k + 1), l(j + 1, k + 1), w), t);
    };
  };
  const w4 = worley(4), w8 = worley(8), w16 = worley(16), v4 = value(4), v8 = value(8), v16 = value(16);
  const shape = new Float32Array(N ** 3), data = new Uint8Array(N ** 3 * 2);
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
    const b = w8(x, y, z), c = w16(x, y, z);
    shape[o] = w4(x, y, z) * 0.5 + b * 0.22 + c * 0.08 + v4(x, y, z) * 0.45 + v8(x, y, z) * 0.2 + v16(x, y, z) * 0.08;
    data[o * 2 + 1] = 255 * Math.min(1, b * 0.6 + c * 0.4);
  }
  const sorted = Float32Array.from(shape).sort(), M = sorted.length;
  for (let o = 0; o < M; o++) { let a = 0, b = M; while (a < b) { const m = (a + b) >> 1; if (sorted[m] < shape[o]) a = m + 1; else b = m; } data[o * 2] = 255 * a / M; }
  const t = noiseTex = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}

/** GLSL: vec4 clouds(origin, direction, jitter) -> light already multiplied by cover, and cover. */
export const cloudGLSL = `
  precision highp sampler3D;
  uniform sampler3D cloudTex; uniform vec3 cloudSun, cloudSky, cloudBase, cloudHaze, cloudDir, cloudWind; uniform float cover;
  const float C0 = 750., C1 = 1750.;
  float cloudShape(vec3 p){
    float h = (p.y - C0) / (C1 - C0); if (h < 0. || h > 1.) return 0.;
    p += cloudWind;
    float big = texture(cloudTex, vec3(p.x, 900., p.z) / 23000.).r, c = clamp(cover + (big - .5) * .5, .02, 1.);
    float grad = smoothstep(0., .1, h) * (1. - smoothstep(.25, 1., h) * .75);
    return clamp((texture(cloudTex, p / vec3(4600., 3600., 4600.)).r * grad - 1. + c) / c, 0., 1.);
  }
  float cloudDensity(vec3 p, float fine){
    float d = cloudShape(p); if (d <= 0.) return 0.;
    vec3 q = p + cloudWind * 1.3; float e = texture(cloudTex, q / 2300.).g * .6 + texture(cloudTex, q.zxy / 830.).g * .4;
    return clamp((d - (1. - e) * fine * (1. - d * .75)) * 2.6, 0., 1.);
  }
  float hg(float c, float g){ float k = 1. + g * g - 2. * g * c; return (1. - g * g) / (k * sqrt(k)); }
  vec4 clouds(vec3 ro, vec3 rd, float jitter){
    if (rd.y < .02) return vec4(0.);
    float t = (C0 - ro.y) / rd.y, end = (C1 - ro.y) / rd.y, dt = min((end - t) / float(STEPS), 150.), T = 1., first = 0.;
    float mu = dot(rd, cloudDir), phase = mix(hg(mu, .65), hg(mu, -.15), .65);
    vec3 L = vec3(0.); t += dt * jitter;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = ro + rd * t; float d = cloudDensity(p, .62);
      if (d > .004) {
        if (first == 0.) first = t;
        float od = cloudDensity(p + cloudDir * 45., .62) * 75. + cloudShape(p + cloudDir * 150.) * 130. + cloudShape(p + cloudDir * 330.) * 230.;
        float h = (p.y - C0) / (C1 - C0);
        // Light bouncing around inside the cloud: a dim, wide tail added to the direct beam
        float lit = exp(-od * .016) * phase + exp(-od * .0035) * .38;
        vec3 S = cloudSun * lit + mix(cloudBase, cloudSky, clamp(h * 1.6, 0., 1.));
        float a = exp(-d * .014 * dt); L += T * (1. - a) * S; T *= a;
        if (T < .02) { T = 0.; break; }
      }
      t += dt;
    }
    float A = 1. - T, haze = 1. - exp(-first / 9500.);
    L = mix(L, cloudHaze * A, haze * haze);
    return vec4(L, A) * smoothstep(.02, .075, rd.y);
  }`;

export class Clouds {
  constructor(renderer, theme) {
    this.renderer = renderer;
    const c = theme.clouds, sun = new THREE.Color(theme.sun).multiplyScalar(c.sun), sky = new THREE.Color(theme.skyTop).lerp(new THREE.Color(theme.skyLow), 0.65);
    this.uniforms = {
      cloudTex: { value: cloudNoise() }, cover: { value: c.cover }, cloudSun: { value: sun },
      cloudSky: { value: sky.clone().multiplyScalar(c.ambient) }, cloudBase: { value: sky.clone().multiplyScalar(c.ambient * 0.55) },
      cloudHaze: { value: new THREE.Color(theme.skyLow) }, cloudDir: { value: new THREE.Vector3(...theme.sunDir).normalize() },
      cloudWind: { value: new THREE.Vector3(c.seed, 0, c.seed * 0.7) },
    };
    this.wind0 = this.uniforms.cloudWind.value.clone();
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, inv: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() } }, defines: { STEPS: 56 },
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: 'varying vec2 q; void main(){ q = position.xy; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 q; uniform mat4 inv; uniform vec3 eye; ${cloudGLSL}
        void main(){ vec4 f = inv * vec4(q, 1., 1.);
          float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          gl_FragColor = clouds(eye, normalize(f.xyz / f.w - eye), j); }`,
    }));
    this.size = new THREE.Vector2();
  }

  /** March the clouds for this view. Call right before drawing the scene. */
  render(camera, time) {
    const r = this.renderer, u = this.quad.material.uniforms, s = r.getDrawingBufferSize(this.size), k = Math.min(0.4, 460 / s.y);
    const w = Math.max(4, Math.round(s.x * k)), h = Math.max(4, Math.round(s.y * k));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    camera.updateMatrixWorld();
    u.inv.value.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse).invert(); u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    this.uniforms.cloudWind.value.set(this.wind0.x + time * 14, time * 1.5, this.wind0.z + time * 6);
    const old = r.getRenderTarget(); r.setRenderTarget(this.target); this.quad.render(r); r.setRenderTarget(old);
  }

  dispose() { this.target.dispose(); this.quad.material.dispose(); this.quad.dispose(); }
}
