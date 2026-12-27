// Real-time global illumination: light that has already hit something and bounced.
//  1. Draw the area around the player as the sun sees it, storing colour, direction and position.
//     Everything the sun can see is a surface that throws light back out.
//  2. Shrink that to 32 x 32 patches, each acting as a small lamp. Their brightness includes light they
//     received from the previous round, so light keeps bouncing.
//  3. For every cell of a 32 x 5 x 32 grid of air, add up what arrives from all 1024 patches.
//  4. Materials read the grid at their own position and direction in place of a fixed ground colour.
// Bounced light is not blocked by objects in between; direct sunlight is (through step 1 and the shadow map).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const POWER = 1.6; // 1 = true to life; a little more makes the bounce easier to see
const SIZE = 110, SUN = 160, P = 32, G = 32, LAYERS = 5, CELL = SIZE / G, STEP = 3, FIRST = 1.2;
const half = (w, h, count, filter = THREE.NearestFilter, depthBuffer = false) => new THREE.WebGLRenderTarget(w, h, { count, type: THREE.HalfFloatType, minFilter: filter, magFilter: filter, depthBuffer, generateMipmaps: false });

// Shared by every material, so one update reaches them all.
const field = {
  giR: { value: null }, giG: { value: null }, giB: { value: null }, giGround: { value: null },
  giCentre: { value: new THREE.Vector3() }, giPower: { value: 0 },
};
const LOOKUP = `
  uniform sampler2D giR, giG, giB, giGround; uniform vec3 giCentre; uniform float giPower;
  vec3 giAt(vec2 uv, vec3 n){ vec4 k = vec4(1., n); return max(vec3(dot(texture(giR, uv), k), dot(texture(giG, uv), k), dot(texture(giB, uv), k)), 0.); }
  vec3 giLight(vec3 p, vec3 n){
    p += n * vec3(1.7, 3.8, 1.7); // read the air in front of the surface, so light cannot leak through thin roofs and walls
    vec2 q = clamp((p.xz - giCentre.xz) / ${SIZE.toFixed(1)} + .5, ${(0.5 / G).toFixed(6)}, ${(1 - 0.5 / G).toFixed(6)});
    float y = clamp((p.y - texture(giGround, q).r - ${FIRST.toFixed(1)}) / ${STEP.toFixed(1)}, 0., ${(LAYERS - 1).toFixed(1)}), a = min(floor(y), ${(LAYERS - 2).toFixed(1)});
    vec2 u = vec2((q.x + a) / ${LAYERS.toFixed(1)}, q.y);
    return mix(giAt(u, n), giAt(u + vec2(${(1 / LAYERS).toFixed(6)}, 0.), n), y - a);
  }`;

/** Make a lit material receive bounced light. */
export function receiveGI(m) {
  if (m.userData.gi || !m.isMeshStandardMaterial) return m;
  m.userData.gi = true;
  const before = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (s, r) {
    before.call(this, s, r); Object.assign(s.uniforms, field);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + LOOKUP)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        #if NUM_HEMI_LIGHTS > 0
        if (giPower > 0.) {
          vec3 giP = (vec4(-vViewPosition - viewMatrix[3].xyz, 0.) * viewMatrix).xyz, giN = normalize((vec4(normal, 0.) * viewMatrix).xyz);
          vec2 giE = abs(giP.xz - giCentre.xz);
          float giIn = 1. - smoothstep(38., 53., max(giE.x, giE.y));
          // Swap the fixed "light from the ground" for what really bounced here
          if (giIn > 0.) irradiance += giIn * (giLight(giP, giN) * giPower - hemisphereLights[0].groundColor * (.5 - .5 * giN.y));
        }
        #endif`);
  };
  m.customProgramCacheKey = () => key + '|gi'; m.needsUpdate = true;
  return m;
}

const VERT = 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }';

export class GlobalIllumination {
  constructor(renderer) {
    this.renderer = renderer; this.on = true; this.every = 1; this.beat = 0; this.turn = 0; this.world = null;
    this.sunView = half(SUN, SUN, 3, THREE.NearestFilter, true); this.lamps = half(P, P, 3); this.grid = half(G * LAYERS, G, 3, THREE.LinearFilter);
    this.cam = new THREE.OrthographicCamera(-SIZE / 2, SIZE / 2, SIZE / 2, -SIZE / 2, 1, 420);
    this.heights = new THREE.DataTexture(new Uint16Array(G * G), G, G, THREE.RedFormat, THREE.HalfFloatType);
    this.heights.minFilter = this.heights.magFilter = THREE.LinearFilter;
    [field.giR.value, field.giG.value, field.giB.value] = this.grid.textures; field.giGround.value = this.heights;
    this.origin = { value: new THREE.Vector3() }; this.sun = { value: new THREE.Vector3() }; this.sunLight = { value: new THREE.Color() }; this.skyLight = { value: new THREE.Color() };
    this.mats = new Map(); this.cars = []; this.white = new THREE.Color(1, 1, 1); this.oldClear = new THREE.Color();
    const pass = (uniforms, fragmentShader) => new FullScreenQuad(new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending }));
    const [c, n, p] = this.sunView.textures;
    this.shrink = pass({ c: { value: c }, n: { value: n }, p: { value: p }, origin: this.origin, sun: this.sun, sunLight: this.sunLight, skyLight: this.skyLight, ...field }, `
      layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
      uniform sampler2D c, n, p; uniform vec3 origin, sun, sunLight, skyLight; ${LOOKUP}
      void main(){ ivec2 b = ivec2(gl_FragCoord.xy) * ${SUN / P}; vec3 C = vec3(0.), N = vec3(0.), Q = vec3(0.); float w = 0.;
        for (int j = 0; j < ${SUN / P}; j++) for (int i = 0; i < ${SUN / P}; i++) { ivec2 t = b + ivec2(i, j); vec4 k = texelFetch(c, t, 0); C += k.rgb * k.a; N += texelFetch(n, t, 0).xyz * k.a; Q += texelFetch(p, t, 0).xyz * k.a; w += k.a; }
        if (w < .5) { o0 = o1 = o2 = vec4(0.); return; }
        N = normalize(N + vec3(0., 1e-4, 0.)); Q /= w;
        float cosine = max(dot(N, sun), .2), area = ${(CELL * CELL).toFixed(4)} * w / ${((SUN / P) ** 2).toFixed(1)} / cosine;
        vec3 got = sunLight * cosine + skyLight * (.5 + .5 * N.y) + giLight(Q + origin, N);
        o0 = vec4(C / w * got * area / 3.14159, area); o1 = vec4(N, 0.); o2 = vec4(Q, 0.); }`);
    const [a, d, e] = this.lamps.textures;
    this.gather = pass({ c: { value: a }, n: { value: d }, p: { value: e }, origin: this.origin, ...field }, `
      layout(location=0) out vec4 r; layout(location=1) out vec4 g; layout(location=2) out vec4 b;
      uniform sampler2D c, n, p, giGround; uniform vec3 origin, giCentre;
      void main(){ ivec2 f = ivec2(gl_FragCoord.xy), k = ivec2(f.x % ${G}, f.y); float layer = float(f.x / ${G});
        vec3 at = vec3(giCentre.x + (float(k.x) + .5) * ${CELL} - ${SIZE / 2}., texelFetch(giGround, k, 0).r + ${FIRST.toFixed(1)} + layer * ${STEP.toFixed(1)}, giCentre.z + (float(k.y) + .5) * ${CELL} - ${SIZE / 2}.) - origin;
        r = g = b = vec4(0.);
        for (int j = 0; j < ${P}; j++) for (int i = 0; i < ${P}; i++) { ivec2 t = ivec2(i, j); vec4 L = texelFetch(c, t, 0); if (L.a <= 0.) continue;
          vec3 v = texelFetch(p, t, 0).xyz - at; float d2 = dot(v, v) + 1e-3; v *= inversesqrt(d2);
          vec3 E = L.rgb * max(-dot(v, texelFetch(n, t, 0).xyz), 0.) / (d2 + L.a / 3.14159); vec4 s = vec4(.25, v * .5);
          r += E.r * s; g += E.g * s; b += E.b * s; } }`);
  }

  // Plain "what colour, which way, where" version of a material, for the sun's view.
  flat(m) {
    const map = m.map || null, key = [m.color.getHex(), m.vertexColors, map?.uuid, m.side].join();
    if (!this.mats.has(key)) {
      map?.updateMatrix();
      this.mats.set(key, new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, side: m.side, vertexColors: m.vertexColors, defines: map ? { MAPPED: 1 } : {},
        uniforms: { tint: { value: m.color }, map: { value: map }, uvm: { value: map ? map.matrix : new THREE.Matrix3() }, origin: this.origin },
        vertexShader: `out vec3 vC, vN, vP; out vec2 vU; uniform mat3 uvm; uniform vec3 origin, tint;
          void main(){ vC = tint;
            #ifdef USE_COLOR
              vC *= color;
            #endif
            #ifdef MAPPED
              vU = (uvm * vec3(uv, 1.)).xy;
            #endif
            vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz - origin; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
          in vec3 vC, vN, vP; in vec2 vU; uniform sampler2D map;
          void main(){ vec3 c = vC;
            #ifdef MAPPED
              c *= texture(map, vU).rgb;
            #endif
            o0 = vec4(c, 1.); o1 = vec4(normalize(vN) * (gl_FrontFacing ? 1. : -1.), 0.); o2 = vec4(vP, 0.); }`,
      }));
    }
    return this.mats.get(key);
  }

  copy(mesh) { const m = new THREE.Mesh(mesh.geometry, this.flat(mesh.material)); m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false; m.matrixWorld.copy(mesh.matrixWorld); this.scene.add(m); return m; }

  setWorld(world) {
    this.world = world; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false;
    for (const m of this.mats.values()) m.dispose(); this.mats.clear(); this.cars = []; this.models = null; this.known = new Map(); this.turn = 0; this.cell = null;
    world.root.updateMatrixWorld(true);
    world.root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.noGI || !o.material.isMeshStandardMaterial) return;
      receiveGI(o.material); this.copy(o);
    });
    const T = world.theme; this.sun.value.copy(world.sunDir);
    this.sunLight.value.set(T.sun).multiplyScalar(T.sunPow); this.skyLight.value.set(T.hemi[0]).multiplyScalar(T.hemi[2]);
    this.x = new THREE.Vector3(0, 1, 0).cross(world.sunDir).normalize(); this.y = world.sunDir.clone().cross(this.x);
    const r = this.renderer, old = r.getRenderTarget(); r.setRenderTarget(this.grid); r.clear(); r.setRenderTarget(old);
  }

  ground(i, j) { // road level in the middle of a grid cell
    const key = i + ',' + j;
    if (!this.known.has(key)) {
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, w = this.world, near = w.near(x, z), t = Math.min(1, Math.max(0, (near - 24) / 22));
      this.known.set(key, THREE.DataUtils.toHalfFloat(w.meshHeight(x, z) + 1.6 * (1 - t * t * (3 - 2 * t))));
    }
    return this.known.get(key);
  }

  /** Refresh the bounced light. Takes turns between the two heavy steps, so each frame does half. */
  update(pos, models) {
    field.giPower.value = this.on ? POWER : 0;
    if (!this.on || !this.world) return;
    if (this.turn === 0) { this.seeSun(pos, models); this.spread(pos); this.seeSun(pos, models); this.spread(pos); this.turn = 1; return; }
    if (this.beat++ % this.every) return;
    if (this.turn++ % 2) this.seeSun(pos, models); else this.spread(pos);
  }

  pass(target, draw) {
    const r = this.renderer, old = r.getRenderTarget(), alpha = r.getClearAlpha(); r.getClearColor(this.oldClear);
    r.setClearColor(0, 0); r.setRenderTarget(target); draw(r); r.setRenderTarget(old); r.setClearColor(this.oldClear, alpha);
  }

  seeSun(pos, models) {
    if (models !== this.models) { // new grid of cars
      this.cars.forEach((c) => this.scene.remove(c.copy)); this.models = models;
      this.cars = models.map((m) => { const mesh = m.lo.children[0]; return { mesh, copy: this.copy(mesh) }; });
    }
    for (const c of this.cars) { c.mesh.updateWorldMatrix(true, false); c.copy.matrixWorld.copy(c.mesh.matrixWorld); }
    // Move in whole patches so the lamps stay put on the scenery
    const o = this.origin.value, a = pos.dot(this.x), b = pos.dot(this.y);
    o.copy(pos).addScaledVector(this.x, Math.round(a / CELL) * CELL - a).addScaledVector(this.y, Math.round(b / CELL) * CELL - b);
    this.cam.position.copy(o).addScaledVector(this.sun.value, 200); this.cam.lookAt(o); this.cam.updateMatrixWorld();
    this.pass(this.sunView, (r) => r.render(this.scene, this.cam));
    this.pass(this.lamps, (r) => this.shrink.render(r));
  }

  spread(pos) {
    const i = Math.round(pos.x / CELL), j = Math.round(pos.z / CELL), key = i + ',' + j;
    if (key !== this.cell) {
      this.cell = key; field.giCentre.value.set(i * CELL, 0, j * CELL);
      for (let b = 0; b < G; b++) for (let a = 0; a < G; a++) this.heights.image.data[b * G + a] = this.ground(i - G / 2 + a, j - G / 2 + b);
      this.heights.needsUpdate = true;
    }
    this.pass(this.grid, (r) => this.gather.render(r));
  }
}

/** The glow a sunlit car side throws on the road next to it: too small for the grid, so worked out per car. */
const glowGeo = new THREE.PlaneGeometry(8, 9).rotateX(-Math.PI / 2);
export function carGlow(color) {
  const m = new THREE.Mesh(glowGeo, new THREE.ShaderMaterial({
    uniforms: { paint: { value: new THREE.Color(color) }, sun: { value: new THREE.Vector3(0, 1, 0) }, sunLight: { value: new THREE.Color() }, road: { value: new THREE.Color(1, 1, 1) } },
    // Brighten what is already there: road + road * glow
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    vertexShader: 'varying vec2 q; varying vec3 side; void main(){ q = position.xz; side = normalize(mat3(modelMatrix) * vec3(1., 0., 0.)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 q; varying vec3 side; uniform vec3 paint, sun, sunLight, road;
      void main(){ float s = sign(dot(side, sun)), lit = abs(dot(side, sun)), away = q.x * s - .75; if (away <= 0.) discard;
        float f = 0.; for (int i = 0; i < 6; i++) { vec3 v = vec3(away, .38, q.y + 2.1 - float(i) * .7); float d = dot(v, v); f += .36 * away * .38 / (d * (d + .115)); }
        vec3 E = paint * sunLight * lit / 3.14159 * f / road;
        gl_FragColor = vec4(min(E * 1.1, 1.) * (1. - smoothstep(2.4, 3.2, away)), 1.); }`,
  }));
  m.position.y = 0.022; m.renderOrder = 3; return m;
}
export function lightGlow(mesh, world) {
  const u = mesh.material.uniforms, T = world.theme; u.sun.value.copy(world.sunDir); u.sunLight.value.set(T.sun).multiplyScalar(T.sunPow);
  u.road.value.copy(u.sunLight.value).multiplyScalar(world.sunDir.y).add(new THREE.Color(T.hemi[0]).multiplyScalar(T.hemi[2]));
}
