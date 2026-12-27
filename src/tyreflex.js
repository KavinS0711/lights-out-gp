// Tyres that give. The rubber flattens where it meets the road, its walls bulge under load, and cornering drags
// the contact patch sideways while the rim stays put. Worked out in the vertex shader from three numbers per wheel.
import { Vector4 } from 'three';
import { receiveGI } from './gi.js';

export const SAG = 0.012; // how far a parked car squashes its tyres, in metres
const FLEX = `
  uniform vec4 flex; // wheel angle, squash, sideways pull, half the tyre's width
  void bendTyre(inout vec3 p, inout vec3 n){
    float c = cos(flex.x), s = sin(flex.x), r = length(p.yz);
    vec2 q = vec2(p.y * c - p.z * s, p.y * s + p.z * c), m = vec2(n.y * c - n.z * s, n.y * s + n.z * c); // undo the spin: q.x is up
    float soft = smoothstep(.235, .33, r), low = smoothstep(.35, 1., -q.x / max(r, .01)), wall = soft * (1. - smoothstep(.33, .36, r)), side = p.x / flex.w;
    float floor_ = -(.36 - flex.y), dip = max(0., floor_ - q.x);
    q.x += dip * soft;
    q.y += sign(q.y) * dip * soft * .5; // the squeezed rubber has to go somewhere
    p.x += side * low * wall * flex.y * 1.1 + flex.z * low * soft;
    m.x -= low * wall * flex.y * 9.;
    n = normalize(vec3(n.x, m.x * c + m.y * s, m.y * c - m.x * s)); p.y = q.x * c + q.y * s; p.z = q.y * c - q.x * s;
  }`;

export const newFlex = (front) => ({ value: new Vector4(0, SAG, 0, front ? 0.16 : 0.21) });

/** A copy of a tyre material for one wheel, with its own shape. */
export function flexible(material, flex) {
  const m = material.clone(); m.userData = {};
  m.onBeforeCompile = (s) => {
    s.uniforms.flex = flex;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + FLEX)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 bent = position; bendTyre(bent, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = bent;');
  };
  m.customProgramCacheKey = () => 'flex';
  receiveGI(m); return m;
}
