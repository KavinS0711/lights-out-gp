// Motion blur. For every pixel the game works out how far that spot moved on screen since the last frame:
// from the camera's own movement for the world, and from each car's movement for the cars. The picture is then
// smeared along that path, as film does while the shutter is open. Your car moves with the camera, so it stays sharp.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const SHUTTER = 1 / 110, LONGEST = 0.055, SAMPLES = 11; // seconds open, longest smear as a share of the screen, quality
const vertexShader = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const COMMON = `uniform sampler2D depth; uniform vec2 range; uniform float open;
  float dist(vec2 u){ float d = texture2D(depth, u).r; return range.x * range.y / (range.y - (range.y - range.x) * d); }
  vec2 smear(vec2 now, vec2 then){ vec2 v = (now - then) * open; float l = length(v); return l > ${LONGEST} ? v * ${LONGEST} / l : v; }`;

export class MotionBlur {
  constructor(renderer, hdr) {
    this.renderer = renderer; this.on = true; this.amount = 1; this.ready = false; this.moved = 0;
    this.speed = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.out = new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false });
    this.u = { depth: { value: null }, range: { value: new THREE.Vector2() }, open: { value: 0 } };
    this.back = new THREE.Matrix4(); this.then = new THREE.Matrix4(); this.now = new THREE.Matrix4(); this.eye = new THREE.Vector3();
    this.world = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader, uniforms: { ...this.u, back: { value: this.back } },
      fragmentShader: `varying vec2 u; uniform mat4 back; ${COMMON}
        void main(){ vec4 p = back * vec4(vec3(u, texture2D(depth, u).r) * 2. - 1., 1.); gl_FragColor = vec4(p.w > 0. ? smear(u, p.xy / p.w * .5 + .5) : vec2(0.), dist(u), 0.); }` }));
    this.blur = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader, uniforms: { src: { value: null }, speed: { value: this.speed.texture }, px: { value: new THREE.Vector2() } },
      fragmentShader: `varying vec2 u; uniform sampler2D src, speed; uniform vec2 px;
        void main(){
          vec3 c = texture2D(src, u).rgb, s = texture2D(speed, u).xyz; float l = length(s.xy / px);
          if (l > 1.) {
            float n = 1., j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
            for (int i = 0; i < ${SAMPLES}; i++) {
              vec2 q = u + s.xy * ((float(i) + .5 + j) / ${SAMPLES}. - .5); if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) continue;
              vec3 t = texture2D(speed, q).xyz;
              if (t.z < s.z * .92 - .3 && length(t.xy / px) < l * .5) continue; // a sharp thing in front must not leak into the blur behind it
              c += texture2D(src, q).rgb; n++;
            }
            c /= n;
          }
          gl_FragColor = vec4(c, 1.);
        }` }));
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.cars = [];
  }

  // A plain stand-in for each car, drawn only to record how it moved
  setCars(models) {
    this.models = models; this.cars.forEach((c) => { this.scene.remove(c); c.material.dispose(); });
    this.cars = models.map((m) => {
      const c = new THREE.Mesh(m.shadow.geometry, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...this.u, past: { value: new THREE.Matrix4() }, res: { value: new THREE.Vector2() } },
        vertexShader: 'uniform mat4 past; varying vec4 a, b; void main(){ vec3 p = position + (position - vec3(0., .4, 0.)) * vec3(.05, .05, .02); a = projectionMatrix * modelViewMatrix * vec4(p, 1.); b = past * vec4(p, 1.); gl_Position = a; }',
        fragmentShader: `varying vec4 a, b; uniform vec2 res; ${COMMON}
          void main(){ float z = dist(gl_FragCoord.xy / res); if (abs(z - a.w) > .5) discard; gl_FragColor = vec4(b.w > 0. ? smear(a.xy / a.w, b.xy / b.w) * .5 : vec2(0.), z, 0.); }` }));
      c.frustumCulled = false; c.matrixAutoUpdate = false; c.userData.was = new THREE.Matrix4().copy(m.group.matrixWorld); this.scene.add(c); return c;
    });
    this.ready = false;
  }

  /** Returns the image to carry on with: blurred, or the original when nothing moved. */
  apply(src, camera, models) {
    if (models !== this.models) this.setCars(models);
    const r = this.renderer, dt = this.moved; this.moved = 0;
    if (dt <= 0) return this.shown && this.on ? this.redo(src) : src; // paused: keep the same blur
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const jump = this.eye.distanceTo(camera.position) / dt > 140; // a new camera or a restart is not movement
    this.eye.copy(camera.position); this.shown = this.on && this.ready && !jump; this.ready = true;
    if (this.shown) {
      const w = Math.ceil(src.width / 2), h = Math.ceil(src.height / 2);
      if (this.out.width !== src.width || this.out.height !== src.height) { this.out.setSize(src.width, src.height); this.speed.setSize(w, h); }
      this.u.depth.value = src.depthTexture; this.u.range.value.set(camera.near, camera.far); this.u.open.value = SHUTTER * this.amount / dt;
      this.back.copy(this.now).invert().premultiply(this.then);
      models.forEach((m, i) => { const c = this.cars[i]; c.visible = m.group.visible; c.matrixWorld.copy(m.group.matrixWorld); c.material.uniforms.past.value.multiplyMatrices(this.then, c.userData.was); c.material.uniforms.res.value.set(w, h); });
      const clear = r.autoClear; r.autoClear = false; r.setRenderTarget(this.speed); r.clear(); this.world.render(r); r.render(this.scene, camera); r.autoClear = clear;
    }
    models.forEach((m, i) => this.cars[i].userData.was.copy(m.group.matrixWorld)); this.then.copy(this.now);
    return this.shown ? this.redo(src) : src;
  }

  redo(src) {
    const m = this.blur.material.uniforms; m.src.value = src.texture; m.px.value.set(1 / src.width, 1 / src.height);
    this.renderer.setRenderTarget(this.out); this.blur.render(this.renderer); return this.out;
  }
}
