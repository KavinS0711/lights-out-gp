// Brake discs that glow. Slowing down turns speed into heat, air cools the discs again, and hot metal
// shines through the spokes: dull red first, then orange at the end of a long straight.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** One frame of heating and cooling. heat: 0 cold, 1 the hottest a disc gets. */
export function brakeHeat(heat, v, longAcc, wet, dt) {
  const work = Math.max(0, -longAcc - 7) * Math.abs(v) / 2600; // the first 7 m/s2 is mostly drag
  return Math.min(1, Math.max(0, heat + work * dt * 1.7 * (1.15 - heat) - heat * dt * (0.14 + Math.abs(v) * (wet ? 0.006 : 0.004))));
}

// The disc, plus the inside of the rim that catches its light. shine: how much of the glow each spot gets
function geometry(halfWidth) {
  const piece = (g, shine) => { const p = g.attributes.position, a = new Float32Array(p.count); for (let i = 0; i < p.count; i++) a[i] = shine(p.getX(i)); g.setAttribute('shine', new THREE.BufferAttribute(a, 1)); return g; };
  return mergeGeometries([1, -1].flatMap((s) => {
    const from = halfWidth * 0.53, to = halfWidth * 0.86, wide = to - from;
    return [
      piece(new THREE.RingGeometry(0.078, 0.188, 40, 1).rotateY(s * Math.PI / 2).translate(s * from, 0, 0), () => 1),
      piece(new THREE.CylinderGeometry(0.199, 0.199, wide, 40, 4, true).rotateZ(Math.PI / 2).translate(s * (from + wide / 2), 0, 0), (x) => 0.16 * (1 - (Math.abs(x) - from) / wide) ** 2),
    ];
  }));
}
let shapes;

/** Returns the glow for one wheel. Both wheels of an axle can share a material. */
export function brakeGlow(front, material) {
  shapes ||= [geometry(0.21), geometry(0.16)];
  const m = new THREE.Mesh(shapes[front ? 1 : 0], material); m.visible = false; m.renderOrder = 1; return m;
}
export const brakeMaterial = () => new THREE.ShaderMaterial({
  uniforms: { heat: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'attribute float shine; varying vec2 q; varying float k; void main(){ q = position.yz; k = shine; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform float heat; varying vec2 q; varying float k;
    void main(){
      float r = length(q), a = atan(q.y, q.x), hot = heat;
      if (k > .9) { // vent holes, and pads that rub the middle of the disc hardest
        hot *= .8 + .2 * smoothstep(.06, .0, abs(r - .14));
        float ring = floor((r - .085) / .026), across = fract((r - .085) / .026) - .5, along = fract(a * 24. / 6.28318 + ring * .5) - .5;
        hot *= 1. - .4 * smoothstep(.24, .14, length(vec2(across, along * r * 10.)));
      }
      vec3 glow = vec3(2.6 * pow(hot, 1.25), .18 * pow(hot, 3.), .004); // red, then orange when very hot
      gl_FragColor = vec4(glow * k, 1.);
    }`,
});
