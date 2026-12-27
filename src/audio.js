// All sound is synthesised with WebAudio; there are no audio files.
export class Sound {
  constructor() { this.volume = 0.7; this.ready = false; }

  start() {
    if (this.ready) { this.ctx.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    const c = this.ctx = new A();
    this.master = c.createGain(); this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor(); this.master.connect(comp); comp.connect(c.destination);
    const len = c.sampleRate * 2, buf = this.noiseBuf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.me = this.engine(0.0); this.rival = this.engine(0.0);
    this.wind = this.hiss('bandpass', 700, 0.5); this.skid = this.hiss('bandpass', 1500, 5); this.rumble = this.hiss('lowpass', 130, 1); this.rain = this.hiss('highpass', 2600, 0.4);
    this.ready = true;
  }

  engine() {
    const c = this.ctx, out = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    out.gain.value = 0;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = 1.2;
    const sh = c.createWaveShaper(), k = new Float32Array(257); for (let i = 0; i < 257; i++) k[i] = Math.tanh((i / 128 - 1) * 2.6); sh.curve = k;
    const osc = [['sawtooth', 1, 0.42], ['sawtooth', 0.5, 0.34], ['square', 1.503, 0.12], ['triangle', 0.25, 0.4]].map(([type, r, g]) => {
      const o = c.createOscillator(), a = c.createGain(); o.type = type; a.gain.value = g; o.connect(a); a.connect(sh); o.start(); return { o, r };
    });
    sh.connect(lp); lp.connect(out); out.connect(pan); pan.connect(this.master);
    return { out, pan, lp, osc };
  }

  hiss(type, f, q) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
    s.connect(b); b.connect(g); g.connect(this.master); s.start(); return { g: g.gain, f: b.frequency };
  }

  set(p, v, t = 0.03) { p.setTargetAtTime(v, this.ctx.currentTime, t); }

  drive(e, rpm, load, gain, pan = 0, pitch = 1) {
    const f = (70 + rpm * 330) * pitch;
    for (const { o, r } of e.osc) this.set(o.frequency, f * r, 0.012);
    this.set(e.lp.frequency, 500 + rpm * 2200 + load * 2600); this.set(e.out.gain, gain, 0.04);
    if (e.pan.pan) this.set(e.pan.pan, pan);
  }

  update(p, rival) {
    if (!this.ready) return;
    const v = Math.abs(p.v);
    this.drive(this.me, p.rpm, p.throttle, 0.13 + p.throttle * 0.12);
    if (p.shifted) { this.blip(p.shifted); p.shifted = 0; }
    if (rival) this.drive(this.rival, rival.car.rpm, 0.8, 0.22 / (1 + rival.d * 0.09), rival.pan, rival.pitch);
    else this.set(this.rival.out.gain, 0);
    this.set(this.wind.g, Math.min(0.16, v * v * 0.000022)); this.set(this.wind.f, 400 + v * 12);
    this.set(this.skid.g, p.slip > 0.14 && p.surface !== 'grass' && p.surface !== 'gravel' ? Math.min(0.2, p.slip * 0.4) : 0);
    this.set(this.rain.g, this.wet ? 0.035 + Math.min(0.05, v * 0.0007) : 0);
    this.set(this.rumble.g, p.surface !== 'road' && v > 4 ? (p.surface === 'kerb' ? 0.35 : 0.8) : 0);
  }

  quiet() { if (this.ready) for (const g of [this.me.out.gain, this.rival.out.gain, this.wind.g, this.skid.g, this.rumble.g, this.rain.g]) this.set(g, 0); }

  blip(dir) { this.burst(dir > 0 ? 260 : 190, 0.07, 0.22); }

  burst(freq, dur, gain, type = 'lowpass') {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; f.type = type; f.frequency.value = freq; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur);
  }

  beep(freq, dur = 0.12, gain = 0.2, delay = 0) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  crash(p) { this.burst(500 + p * 20, 0.35, Math.min(1, 0.25 + p * 0.03)); }
  setVolume(v) { this.volume = v; if (this.ready) this.set(this.master.gain, v); }
}
