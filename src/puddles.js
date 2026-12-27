// Where standing water lies. The driving model and the road shader both read this one map,
// so the puddles you see are the puddles that make the car slide.
export const PN = 64;
let seed = 90125;
export const puddleGrid = Uint8Array.from({ length: PN * PN }, () => (seed = (seed * 1664525 + 1013904223) >>> 0) >>> 24);

const at = (i, j) => puddleGrid[(j & (PN - 1)) * PN + (i & (PN - 1))] / 255;
function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u, b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
  return a + (b - a) * v;
}
/** Depth of water, 0 (wet film) to 1 (puddle). Keep in step with the GLSL below. */
export function puddleAt(x, z) {
  const t = Math.min(1, Math.max(0, (noise(x * 0.16, z * 0.16) * 0.62 + noise(x * 0.47 + 9, z * 0.47 + 9) * 0.3 + 0.05 - 0.46) / 0.14));
  return t * t * (3 - 2 * t);
}
export const puddleGLSL = `
  uniform sampler2D puddleMap;
  float pAt(ivec2 i){ return texelFetch(puddleMap, i & ${PN - 1}, 0).r; }
  float pNoise(vec2 p){ ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(pAt(i), pAt(i + ivec2(1, 0)), f.x), mix(pAt(i + ivec2(0, 1)), pAt(i + ivec2(1, 1)), f.x), f.y); }
  float puddleAt(vec2 p){ return smoothstep(.46, .6, pNoise(p * .16) * .62 + pNoise(p * .47 + 9.) * .3 + .05); }`;
