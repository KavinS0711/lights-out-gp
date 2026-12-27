// Wet weather: falling rain, stormy skies, and a road that mirrors the scene.
//
// Screen space reflections: the scene without its road is first drawn into a smaller image that also keeps
// depth. Every road pixel then follows its reflected ray through that image until the ray passes behind
// something, and shows the colour found there. Rays that leave the screen fall back to the circuit's sky map.
import * as THREE from 'three';
import { PN, puddleGrid, puddleGLSL } from './puddles.js';

export const FLAT = 1; // layer for things lying on the road: drawn for the player, left out of the reflection image

export function wetTheme(T) {
  const night = !!T.night;
  return {
    ...T, wet: true, fogNear: 50, fogFar: night ? 1000 : 900,
    ...(night ? { skyTop: 0x070a12, skyLow: 0x232a3a, fog: 0x1a2030 } : { skyTop: 0x5d6874, skyLow: 0x9aa4ac, fog: 0x909ba3, sun: 0xe4ecf2, hemi: [0xc3cfd8, 0x59605a, 1.25] }),
    sunPow: T.sunPow * (night ? 0.8 : 0.32), exposure: night ? T.exposure : 0.85,
    clouds: { cover: night ? 0.8 : 0.93, sun: night ? 0.05 : 0.22, ambient: night ? 0.5 : 0.62, seed: T.clouds.seed },
  };
}

const puddleMap = new THREE.DataTexture(puddleGrid, PN, PN, THREE.RedFormat); puddleMap.needsUpdate = true;
const wet = {
  puddleMap: { value: puddleMap },
  ssrColor: { value: null }, ssrDepth: { value: null }, ssrProj: { value: new THREE.Matrix4() }, ssrRange: { value: new THREE.Vector2(0.25, 5000) }, wetTime: { value: 0 },
};

export const sceneDepth = wet.ssrDepth; // depth of the scene without its road, only drawn in the wet

const PARS = puddleGLSL + `
  uniform sampler2D ssrColor; uniform highp sampler2D ssrDepth; uniform mat4 ssrProj; uniform vec2 ssrRange; uniform float wetTime;
  float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  // Rings spreading from raindrops: one drop per grid square, each with its own spot and timing
  vec2 ripples(vec2 p, float size, float seed){
    vec2 q = p / size, id = floor(q), sum = vec2(0.);
    float r = wHash(id + seed), clock = wetTime * 1.5 + r * 17., life = fract(clock), turn = floor(clock);
    vec2 c = .3 + .4 * vec2(wHash(id + turn + seed * 3.1), wHash(id * 1.7 + turn + seed)), v = fract(q) - c;
    float d = length(v), ring = (d - life * .32) * 30.;
    return v / max(d, .02) * sin(ring) * exp(-ring * ring * .12) * (1. - life) * smoothstep(.0, .08, life);
  }
  float sceneZ(vec2 uv){ float d = textureLod(ssrDepth, uv, 0.).r; return ssrRange.x * ssrRange.y / ((ssrRange.y - ssrRange.x) * d - ssrRange.y); }
  vec3 toScreen(vec3 p, float w){ vec4 c = ssrProj * vec4(p, w); return vec3(c.xy / c.w * .5 + .5, c.w); }
  vec3 mirror(vec3 P, vec3 N, float blur){
    vec3 R = reflect(normalize(P), N), W = inverseTransformDirection(R, viewMatrix); W.y = max(W.y, .02);
    vec3 far = vec3(.5);
    #ifdef ENVMAP_TYPE_CUBE_UV
      far = textureCubeUV(envMap, normalize(W), blur * .12).rgb;
    #endif
    // Nothing hit: use what the screen shows in that direction, or its nearest edge, so reflections do not stop dead
    vec3 e = toScreen(R, 0.);
    if (e.z > 0.) { vec2 b = clamp(e.xy, .02, .98); float off = length(e.xy - b), z = -sceneZ(b); far = mix(far, textureLod(ssrColor, b, blur + min(off * 12., 4.)).rgb, smoothstep(14., 40., z) * (1. - smoothstep(.5, 1.4, off))); }
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), size = max(.1, -P.z * .012), t = size * (.8 + jitter * .5), last = 0.;
    for (int i = 0; i < 23; i++) {
      vec3 q = P + R * t; if (q.z > -ssrRange.x) break;
      vec3 s = toScreen(q, 1.); if (s.x < 0. || s.x > 1. || s.y < 0. || s.y > 1.) break;
      float gap = sceneZ(s.xy) - q.z;
      if (gap > 0. && gap < max(.5, (t - last) * 1.6)) {
        float a = last, b = t; // close in on the exact crossing
        for (int j = 0; j < 4; j++) { float m = (a + b) * .5; vec3 p = P + R * m; if (sceneZ(toScreen(p, 1.).xy) > p.z) b = m; else a = m; }
        vec2 u = toScreen(P + R * b, 1.).xy, d = min(u, 1. - u);
        return mix(far, textureLod(ssrColor, u, blur * clamp(b * .25, .15, 1.)).rgb, smoothstep(0., .06, d.x) * smoothstep(0., .04, d.y));
      }
      last = t; size *= 1.25; t += size;
    }
    return far;
  }`;

/** Cover a road material with a film of water and puddles. */
export function makeWet(m) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (s, r) {
    before.call(this, s, r); Object.assign(s.uniforms, wet);
    s.fragmentShader = s.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + PARS)
      .replace('#include <clearcoat_normal_fragment_begin>', `
        vec3 wetP = (vec4(-vViewPosition - viewMatrix[3].xyz, 0.) * viewMatrix).xyz; float wetD = length(vViewPosition);
        float puddle = puddleAt(wetP.xz);
        vec2 drops = vec2(0.);
        if (wetD < 30.) drops = (ripples(wetP.xz, .42, 1.) + ripples(wetP.xz + .19, .31, 5.) + ripples(wetP.xz + 3.7, .57, 9.)) * (1. - smoothstep(12., 30., wetD));
        normal = normalize(mix(normal, nonPerturbedNormal, mix(.965, .998, puddle)) + mat3(viewMatrix) * vec3(drops.x, 0., drops.y) * mix(.03, .075, puddle));
        diffuseColor.rgb *= mix(.6, .34, puddle); // wet asphalt is darker
        roughnessFactor = mix(.32, .12, puddle);
        #include <clearcoat_normal_fragment_begin>`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float wetF = mix(.16, .42, puddle); wetF += (1. - wetF) * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 5.);
        reflectedLight.indirectSpecular = mirror(-vViewPosition, normal, mix(2.6, .3, puddle)) * wetF;
        reflectedLight.directDiffuse *= 1. - wetF; reflectedLight.indirectDiffuse *= 1. - wetF;`);
  };
  m.customProgramCacheKey = () => key + '|wet'; m.needsUpdate = true;
  return m;
}

const DROPS = 5200, BOX = [34, 15, 34];

export class Rain {
  constructor(scene, renderer) {
    this.renderer = renderer; this.on = false; this.reflect = true;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    wet.ssrColor.value = this.target.texture; wet.ssrDepth.value = this.target.depthTexture;
    const g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(DROPS * 4);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    for (let i = 0; i < DROPS; i++) seed.set([Math.random(), Math.random(), Math.random(), 0.75 + Math.random() * 0.5], i * 4);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = DROPS;
    const u = this.u = { eye: { value: new THREE.Vector3() }, drift: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() }, tint: { value: new THREE.Color() } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 seed; uniform vec3 eye, drift, streak; varying float a; varying float v;
        void main(){ vec3 box = vec3(${BOX.map((n) => n.toFixed(1)).join()}); vec3 p = mod(seed.xyz * box + drift * seed.w - eye, box) - box * .5; // the box of rain follows the camera
          float d = length(p); vec3 dir = normalize(streak), side = normalize(cross(dir, p) + 1e-5);
          p += streak * seed.w * (position.y - .5) + side * position.x * (.0035 + d * .00055);
          a = smoothstep(.6, 2.5, d) * (1. - smoothstep(12., 17., d)); v = position.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + eye, 1.); }`,
      fragmentShader: `uniform vec3 tint; varying float a, v; void main(){ gl_FragColor = vec4(tint, a * .24 * smoothstep(0., .3, v) * smoothstep(1., .6, v));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false; this.mesh.layers.set(FLAT); scene.add(this.mesh);
    this.fall = new THREE.Vector3(1.6, -11, 0.9); this.last = 0; this.size = new THREE.Vector2(); this.old = new THREE.Vector3(); this.speed = new THREE.Vector3();
  }

  setWorld(world) {
    this.on = !!world.theme.wet; this.mesh.visible = this.on;
    if (!this.on) return;
    this.u.tint.value.set(world.theme.skyLow).multiplyScalar(world.theme.night ? 9 : 1.5);
    world.root.traverse((o) => { if (!o.isMesh) return; if (o.material.userData.road) makeWet(o.material); if (o.material.userData.road || o.material.polygonOffset) o.layers.set(FLAT); });
  }

  /** Draw the scene. In the wet, the reflection image comes first. */
  draw(scene, camera, time, out = null) {
    const r = this.renderer;
    if (!this.on) { r.setRenderTarget(out); r.render(scene, camera); return; }
    const dt = Math.min(0.1, Math.max(0.001, time - this.last)); this.last = time;
    const u = this.u, now = camera.position;
    // Streaks lean into the car's speed, as they do through a real visor
    this.speed.subVectors(now, this.old).divideScalar(dt); if (this.speed.length() > 130) this.speed.set(0, 0, 0); this.old.copy(now);
    u.eye.value.copy(now); u.drift.value.addScaledVector(this.fall, dt);
    u.streak.value.copy(this.fall).addScaledVector(this.speed, -0.55).multiplyScalar(0.042);
    wet.wetTime.value = time % 1000; wet.ssrProj.value.copy(camera.projectionMatrix); wet.ssrRange.value.set(camera.near, camera.far);
    if (this.reflect) {
      const s = r.getDrawingBufferSize(this.size), w = Math.max(4, Math.round(s.x * 0.44)), h = Math.max(4, Math.round(s.y * 0.44));
      if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
      camera.layers.disable(FLAT); r.setRenderTarget(this.target); r.render(scene, camera); camera.layers.enable(FLAT);
      r.shadowMap.autoUpdate = false; // the shadow map from that pass is still good
    }
    r.setRenderTarget(out); r.render(scene, camera); r.shadowMap.autoUpdate = true;
  }
}
