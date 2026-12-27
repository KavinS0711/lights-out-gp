// Bloom. The scene is drawn into an HDR image, where a lamp can be many times brighter than white paper.
// Only light above THRESHOLD is kept, shrunk step by step to a tiny image and blurred back up, which gives
// a tight glow and a wide one together. The glow is added, and only then is the picture fitted to the screen.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const LEVELS = 6, THRESHOLD = 1.5, KNEE = 0.6, SPREAD = 0.72, STRENGTH = 0.16;
const vertexShader = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
// Three small floats in 32 bits: HDR at the same size as an ordinary colour
export const HDR = { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, internalFormat: 'R11F_G11F_B10F', minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };

export class Bloom {
  constructor(renderer) {
    this.renderer = renderer; this.on = true; this.size = new THREE.Vector2();
    this.target = new THREE.WebGLRenderTarget(4, 4, { ...HDR, samples: 4 }); this.target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, { ...HDR, depthBuffer: false }));
    const pass = (uniforms, fragmentShader, extra) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { src: { value: null }, px: { value: new THREE.Vector2() }, ...uniforms }, vertexShader, fragmentShader: 'varying vec2 u; uniform sampler2D src; uniform vec2 px;\n' + fragmentShader, depthTest: false, depthWrite: false, ...extra }));
    // 13 samples in five overlapping boxes, so small lights do not flicker as they move
    const shrink = (each) => `
      uniform float exposure;
      vec4 box(vec3 a, vec3 b, vec3 c, vec3 d){ vec3 s = (a + b + c + d) * .25; ${each} }
      vec3 at(float x, float y){ return min(texture2D(src, u + vec2(x, y) * px).rgb, vec3(200.)); }
      void main(){
        vec3 a = at(-2., 2.), b = at(0., 2.), c = at(2., 2.), d = at(-2., 0.), e = at(0., 0.), f = at(2., 0.), g = at(-2., -2.), h = at(0., -2.), i = at(2., -2.);
        vec4 r = box(at(-1., 1.), at(1., 1.), at(-1., -1.), at(1., -1.)) * .5 + (box(a, b, d, e) + box(b, c, e, f) + box(d, e, g, h) + box(e, f, h, i)) * .125;
        gl_FragColor = vec4(r.rgb / max(r.a, 1e-4), 1.); }`;
    this.bright = pass({ exposure: { value: 1 } }, shrink(`
        s *= exposure; float m = max(s.r, max(s.g, s.b)), k = clamp(m - ${THRESHOLD.toFixed(2)} + ${KNEE.toFixed(2)}, 0., ${(2 * KNEE).toFixed(2)}); k = k * k / ${(4 * KNEE).toFixed(2)};
        s *= max(m - ${THRESHOLD.toFixed(2)}, k) / max(m, 1e-4);
        float w = 1. / (1. + max(s.r, max(s.g, s.b)) * .25); return vec4(s * w, w);`));
    this.down = pass({}, shrink('return vec4(s, 1.);'));
    this.up = pass({ amount: { value: SPREAD } }, `uniform float amount;
      vec3 at(float x, float y){ return texture2D(src, u + vec2(x, y) * px).rgb; }
      void main(){ gl_FragColor = vec4((at(0., 0.) * 4. + (at(1., 0.) + at(-1., 0.) + at(0., 1.) + at(0., -1.)) * 2. + at(1., 1.) + at(-1., 1.) + at(1., -1.) + at(-1., -1.)) / 16. * amount, 1.); }`, { blending: THREE.AdditiveBlending, transparent: true });
    this.final = pass({ glow: { value: this.mips[0].texture }, strength: { value: 0 }, haze: { value: null }, bend: { value: 0 } }, `uniform sampler2D glow, haze; uniform float strength, bend;
      void main(){ vec2 at = bend > 0. ? clamp(u + texture2D(haze, u).rg, 0., 1.) : u; gl_FragColor = vec4(texture2D(src, at).rgb, 1.);
        if (strength > 0.) gl_FragColor.rgb += texture2D(glow, u).rgb * strength;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.; // hides banding in dark skies
      }`);
  }

  /** The HDR image to draw the scene into. */
  begin() {
    const s = this.renderer.getDrawingBufferSize(this.size);
    if (this.target.width !== s.x || this.target.height !== s.y) {
      this.target.setSize(s.x, s.y);
      this.mips.forEach((m, i) => m.setSize(Math.max(2, s.x >> (i + 1)), Math.max(2, s.y >> (i + 1))));
    }
    return this.target;
  }

  /** Add the glow to an HDR image and show it on screen. haze: optional image of how far hot air shifts each pixel. */
  finish(src, haze = null) {
    const r = this.renderer, clear = r.autoClear, run = (quad, from, to) => {
      const m = quad.material.uniforms; m.src.value = from.texture; m.px.value.set(1 / from.width, 1 / from.height); r.setRenderTarget(to); quad.render(r);
    };
    r.autoClear = false;
    if (this.on) {
      this.bright.material.uniforms.exposure.value = r.toneMappingExposure;
      run(this.bright, src, this.mips[0]);
      for (let i = 1; i < LEVELS; i++) run(this.down, this.mips[i - 1], this.mips[i]);
      for (let i = LEVELS - 1; i > 0; i--) run(this.up, this.mips[i], this.mips[i - 1]);
    }
    this.final.material.uniforms.haze.value = haze; this.final.material.uniforms.bend.value = haze ? 1 : 0;
    this.final.material.uniforms.strength.value = this.on ? STRENGTH / r.toneMappingExposure : 0;
    run(this.final, src, null); r.autoClear = clear;
  }
}
