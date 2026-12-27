// Ray traced reflections in the player's paint and carbon.
// Browsers cannot reach a graphics card's ray tracing hardware, so the tracing is done in the shader. The track's
// triangles, and one car's, are sorted into trees of boxes (bvh.js) and stored in textures. Every visible pixel of
// bodywork sends out a ray, walks the trees to find the first triangle in its way, and lights the spot it hits.
import * as THREE from 'three';
import { buildBVH } from './bvh.js';
import { TEAMS } from './circuits.js';
import { receiveGI } from './gi.js';

const WIDE = 1024, RIVALS = 3, REACH = 140, CLOSE = 45; // metres: longest ray, and how near a rival must be
const PAINT = -1, ACCENT = -2; // stand-ins for the team colours, filled in per car

function texture(data) {
  const h = Math.ceil(data.length / 4 / WIDE), full = new Float32Array(WIDE * h * 4); full.set(data);
  const t = new THREE.DataTexture(full, WIDE, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}
// Colours are squeezed into one number, 8 bits a channel, as square roots so dark shades keep their detail
const pack = (r, g, b) => { const q = (v) => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255); return q(r) * 65536 + q(g) * 256 + q(b); };

/** corners: 9 numbers per triangle. colours: 3 per triangle, one for each corner. */
function pictures(corners, colours) {
  const { nodes, order } = buildBVH(corners), tris = new Float32Array(order.length * 12);
  order.forEach((t, i) => {
    const o = t * 9, p = i * 12;
    for (let k = 0; k < 3; k++) { tris[p + k] = corners[o + k]; tris[p + 4 + k] = corners[o + 3 + k] - corners[o + k]; tris[p + 8 + k] = corners[o + 6 + k] - corners[o + k]; tris[p + 3 + k * 4] = colours[t * 3 + k]; }
  });
  return { nodes: texture(nodes), tris: texture(tris) };
}

// Reads a texture's colour at a spot, from a small copy so that fine detail is averaged out
const small = new Map();
function sampler(map) {
  if (!map?.image?.width) return null;
  if (!small.has(map.image)) {
    const w = Math.min(256, map.image.width), h = Math.min(64, map.image.height), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(map.image, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, line = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    small.set(map.image, { w, h, px: Float32Array.from(d, (v, i) => (i % 4 === 3 ? 1 : line(v / 255))) });
  }
  const { w, h, px } = small.get(map.image), wrap = (v, n) => (((Math.floor(v * n) % n) + n) % n), uv = new THREE.Vector2(); map.updateMatrix();
  return (u, v) => { uv.set(u, v).applyMatrix3(map.matrix); return (wrap(map.flipY ? 1 - uv.y : uv.y, h) * w + wrap(uv.x, w)) * 4; };
}

// Which 40 m squares lie close enough to the track for a ray to reach. Hills beyond that are left out.
function reachable(track) {
  const cells = new Set(), r = Math.ceil((REACH + 20) / 40);
  for (let i = 0; i < track.N; i += 6) { const x = Math.floor(track.x[i] / 40), z = Math.floor(track.z[i] / 40); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) cells.add((x + a) * 4096 + z + b); }
  return (x, z) => cells.has(Math.floor(x / 40) * 4096 + Math.floor(z / 40));
}

function worldTriangles(root, wet, track) {
  const corners = [], colours = [], v = new THREE.Vector3(), close = reachable(track);
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.noGI || !o.material.isMeshStandardMaterial) return;
    const { position: p, color, uv } = o.geometry.attributes, ix = o.geometry.index, n = ix ? ix.count : p.count, m = o.material, base = m.color;
    const look = uv && sampler(m.map), px = look && small.get(m.map.image).px, damp = wet && m.userData.road ? 0.5 : 1;
    for (let i = 0; i < n; i++) {
      const k = ix ? ix.getX(i) : i; v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); corners.push(v.x, v.y, v.z);
      let r = base.r * damp, g = base.g * damp, b = base.b * damp;
      if (m.vertexColors && color) { r *= color.getX(k); g *= color.getY(k); b *= color.getZ(k); }
      if (look) { const t = look(uv.getX(k), uv.getY(k)); r *= px[t]; g *= px[t + 1]; b *= px[t + 2]; }
      colours.push(pack(r, g, b));
      if (i % 3 === 2) { // forget this triangle again if all three corners are out of reach
        const e = corners.length; if (!close(corners[e - 9], corners[e - 7]) && !close(corners[e - 6], corners[e - 4]) && !close(corners[e - 3], corners[e - 1])) { corners.length = e - 9; colours.length -= 3; }
      }
    }
  });
  return pictures(Float32Array.from(corners), colours);
}

/** parts: [{ mat, geo }], the low-detail car. shades: colour number for each Blender material. */
function carTriangles(parts, shades, wheels) {
  const corners = [], colours = [];
  const add = (geo, shade) => { const p = geo.attributes.position, ix = geo.index; for (let i = 0; i < ix.count; i++) { const k = ix.getX(i); corners.push(p.getX(k), p.getY(k), p.getZ(k)); colours.push(shade); } };
  for (const { mat, geo } of parts) { const c = new THREE.Color(shades[mat] ?? 0x202328); add(geo, mat === 'body' ? PAINT : mat === 'accent' ? ACCENT : mat === 'helmet' ? pack(0.9, 0.75, 0.05) : pack(c.r, c.g, c.b)); }
  const black = pack(0.012, 0.012, 0.012);
  for (const [x, z, front] of wheels) add(new THREE.CylinderGeometry(0.355, 0.355, front ? 0.32 : 0.42, 20).rotateZ(Math.PI / 2).translate(x, 0.355, z), black);
  return pictures(Float32Array.from(corners), colours);
}

const u = {
  rtOn: { value: 0 }, rtWorldN: { value: null }, rtWorldT: { value: null }, rtCarN: { value: null }, rtCarT: { value: null },
  rtCount: { value: 0 }, rtInto: { value: Array.from({ length: RIVALS + 1 }, () => new THREE.Matrix4()) }, // world to car; the last one is the player
  rtPaint: { value: Array.from({ length: RIVALS }, () => new THREE.Color()) }, rtAccent: { value: Array.from({ length: RIVALS }, () => new THREE.Color()) },
  rtSun: { value: new THREE.Vector3() }, rtSunLight: { value: new THREE.Color() }, rtSky: { value: new THREE.Color() }, rtGround: { value: new THREE.Color() },
};

const TRACE = `
  uniform float rtOn; uniform highp sampler2D rtWorldN, rtWorldT, rtCarN, rtCarT; uniform int rtCount; uniform mat4 rtInto[${RIVALS + 1}];
  uniform vec3 rtPaint[${RIVALS}], rtAccent[${RIVALS}], rtSun, rtSunLight, rtSky, rtGround;
  #define RT_AT(tex, i) texelFetch(tex, ivec2((i) & ${WIDE - 1}, (i) >> ${Math.log2(WIDE)}), 0)
  // Each box says where to jump when the ray misses it, so no list of boxes still to visit is needed.
  #define RT_WALK(NAME, NODES, TRIS, LIMIT) \\
  bool NAME(vec3 o, vec3 d, bool any, inout float far, out vec3 hit){ \\
    vec3 inv = 1. / (abs(d) + step(abs(d), vec3(1e-6)) * 1e-6) * (step(0., d) * 2. - 1.); int n = 0; bool found = false; hit = vec3(0.); \\
    for (int k = 0; k < LIMIT; k++) { \\
      if (n < 0) break; \\
      vec4 lo = RT_AT(NODES, n * 2), hi = RT_AT(NODES, n * 2 + 1); \\
      vec3 a = (lo.xyz - o) * inv, b = (hi.xyz - o) * inv, p = min(a, b), q = max(a, b); \\
      float near = max(max(p.x, p.y), max(p.z, 0.)), out_ = min(min(q.x, q.y), min(q.z, far)); \\
      if (near > out_) { n = int(lo.w); continue; } \\
      if (hi.w > 0.) { \\
        int first = int(hi.w) >> 3, count = int(hi.w) & 7; \\
        for (int j = 0; j < count; j++) { \\
          int i = (first + j) * 3; vec3 v = RT_AT(TRIS, i).xyz, e = RT_AT(TRIS, i + 1).xyz, f = RT_AT(TRIS, i + 2).xyz; \\
          vec3 h = cross(d, f); float det = dot(e, h); if (abs(det) < 1e-9) continue; \\
          vec3 s = (o - v) / det; float x = dot(s, h); vec3 c = cross(s, e); float y = dot(d, c), t = dot(f, c); \\
          if (x >= 0. && y >= 0. && x + y <= 1. && t > .02 && t < far) { far = t; found = true; hit = vec3(float(first + j), x, y); if (any) return true; } \\
        } \\
        n = int(lo.w); \\
      } else n++; \\
    } \\
    return found; }
  RT_WALK(rtWorld, rtWorldN, rtWorldT, 260)
  RT_WALK(rtCar, rtCarN, rtCarT, 160)
  vec3 rtColour(float c){ vec3 q = vec3(floor(c / 65536.), floor(mod(c, 65536.) / 256.), mod(c, 256.)) / 255.; return q * q; }

  /** What a ray sees. a: 0 when it only met sky, 1 for a solid hit. */
  vec4 rayTrace(vec3 o, vec3 d){
    float far = ${REACH.toFixed(1)}; vec3 hit, now, colour = vec3(0.), n = vec3(0., 1., 0.); int what = -1;
    for (int i = 0; i < rtCount; i++) {
      vec3 a = (rtInto[i] * vec4(o, 1.)).xyz, b = mat3(rtInto[i]) * d;
      if (rtCar(a, b, false, far, now)) { what = i; hit = now; }
    }
    if (rtWorld(o, d, false, far, now)) { what = ${RIVALS}; hit = now; }
    if (what < 0) return vec4(0.);
    int t = int(hit.x) * 3; float x = hit.y, y = hit.z;
    if (what == ${RIVALS}) {
      vec4 v = RT_AT(rtWorldT, t), e = RT_AT(rtWorldT, t + 1), f = RT_AT(rtWorldT, t + 2);
      n = normalize(cross(e.xyz, f.xyz)); colour = rtColour(v.w) * (1. - x - y) + rtColour(e.w) * x + rtColour(f.w) * y;
    } else {
      vec4 v = RT_AT(rtCarT, t), e = RT_AT(rtCarT, t + 1), f = RT_AT(rtCarT, t + 2);
      n = normalize(cross(e.xyz, f.xyz) * mat3(rtInto[what])); // back to world directions
      for (int i = 0; i < ${RIVALS}; i++) if (i == what) colour = v.w > -.5 ? rtColour(v.w) : v.w > -1.5 ? rtPaint[i] : rtAccent[i];
    }
    if (dot(n, d) > 0.) n = -n;
    vec3 p = o + d * far; float sun = max(dot(n, rtSun), 0.), reach = 12.;
    if (sun > 0. && far < 14.) { // a second ray asks whether this car blocks the sun there
      vec3 a = (rtInto[${RIVALS}] * vec4(p + n * .03, 1.)).xyz, b = mat3(rtInto[${RIVALS}]) * rtSun;
      if (rtCar(a, b, true, reach, now)) sun = 0.;
    }
    vec3 light = rtSunLight * sun + mix(rtGround, rtSky, .5 + .5 * n.y);
    return vec4(colour * light / 3.14159, 1. - smoothstep(${(REACH * 0.55).toFixed(1)}, ${REACH.toFixed(1)}, far));
  }`;

/** A copy of a bodywork material whose reflections are traced. Dispose it with the car. */
export function traced(material, share) {
  const m = material.clone(), key = material.customProgramCacheKey(); m.normalScale.copy(material.normalScale); receiveGI(m);
  m.onBeforeCompile = function (s, r) {
    material.onBeforeCompile.call(this, s, r); Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + TRACE)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        if (rtOn > .5) {
          vec3 rtP = (vec4(-vViewPosition - viewMatrix[3].xyz, 0.) * viewMatrix).xyz, rtN = inverseTransformDirection(geometryClearcoatNormal, viewMatrix);
          vec3 rtD = inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix);
          vec4 seen = rayTrace(rtP + rtN * .02, normalize(rtD));
          clearcoatRadiance = mix(clearcoatRadiance, seen.rgb, seen.a);
          radiance = mix(radiance, seen.rgb, seen.a * ${share.toFixed(2)}); // the metal under the lacquer is rougher, so it keeps some of the soft sky
        }`);
  };
  m.customProgramCacheKey = () => key + '|traced'; return m;
}

export class RayTracer {
  constructor() { this.on = true; this.allowed = true; }

  setCar(parts, shades, wheels) { const c = carTriangles(parts, shades, wheels); u.rtCarN.value = c.nodes; u.rtCarT.value = c.tris; }

  setWorld(world) {
    u.rtWorldN.value?.dispose(); u.rtWorldT.value?.dispose();
    const T = world.theme, w = worldTriangles(world.root, !!T.wet, world.track); u.rtWorldN.value = w.nodes; u.rtWorldT.value = w.tris; small.clear();
    u.rtSun.value.copy(world.sunDir); u.rtSunLight.value.set(T.sun).multiplyScalar(T.sunPow);
    u.rtSky.value.set(T.hemi[0]).multiplyScalar(T.hemi[2]); u.rtGround.value.set(T.hemi[1]).multiplyScalar(T.hemi[2]);
  }

  /** Tell the shader where the cars are. player: index of the player's car. */
  update(models, cars, player) {
    u.rtOn.value = this.on && this.allowed ? 1 : 0; if (!u.rtOn.value) return;
    const me = models[player].group.position;
    const near = models.map((m, i) => [m.group.position.distanceToSquared(me), i]).filter(([d, i]) => i !== player && d < CLOSE * CLOSE && models[i].group.visible).sort((a, b) => a[0] - b[0]).slice(0, RIVALS);
    near.forEach(([, i], k) => { const t = TEAMS[cars[i].team], g = models[i].group; g.updateMatrixWorld(); u.rtInto.value[k].copy(g.matrixWorld).invert(); u.rtPaint.value[k].set(t.body); u.rtAccent.value[k].set(t.accent); });
    models[player].group.updateMatrixWorld(); u.rtInto.value[RIVALS].copy(models[player].group.matrixWorld).invert(); u.rtCount.value = near.length;
  }
}
