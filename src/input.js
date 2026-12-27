// Keyboard and gamepad input.
const HELD = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'drs', KeyE: 'ers', KeyB: 'back',
};
const LETTER = { w: 'up', a: 'left', s: 'down', d: 'right' }; // also go by the letter itself, for keyboards that put it elsewhere
const TAP = { KeyC: 'camera', KeyP: 'pit', KeyR: 'reset', KeyM: 'mute', KeyG: 'gi', KeyL: 'bloom', KeyK: 'motion', KeyH: 'haze', KeyT: 'rays', Escape: 'pause', Digit1: 'soft', Digit2: 'medium', Digit3: 'hard' };
const PAD_TAP = { 3: 'camera', 1: 'pit', 9: 'pause', 8: 'reset' };

const TAP_TIME = 0.09; // seconds a quick tap counts for, so it is never lost between two frames

export class Input {
  constructor(onTap) {
    this.down = new Map(); // held keys, oldest first
    this.k = {}; this.turn = 0; this.tap = { way: 0, left: 0 }; this.active = false; this.pad = {}; this.onTap = onTap;
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const act = HELD[e.code] || LETTER[e.key?.toLowerCase()];
      if (act) { if (this.active) { if (!this.down.has(e.code)) { this.down.set(e.code, act); this.held(); if (act === 'left' || act === 'right') this.tap = { way: this.turn, left: TAP_TIME }; } e.preventDefault(); } } else if (TAP[e.code] && !e.repeat) onTap(TAP[e.code]);
    });
    addEventListener('keyup', (e) => { if (this.down.delete(e.code)) this.held(); });
    addEventListener('blur', () => { this.down.clear(); this.held(); this.tap.left = 0; });
  }

  held() {
    this.k = {}; for (const act of this.down.values()) this.k[act] = true;
    this.turn = 0; for (const act of this.down.values()) if (act === 'left') this.turn = 1; else if (act === 'right') this.turn = -1; // the newest of the two wins
  }

  /** dt: seconds since the last call. */
  read(dt = 1 / 60) {
    const k = this.k, turn = this.turn || (this.tap.left > 0 ? this.tap.way : 0); this.tap.left -= dt;
    const r = { steer: turn, throttle: k.up ? 1 : 0, brake: k.down ? 1 : 0, drs: !!k.drs, ers: !!k.ers, back: !!k.back, analog: false };
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p && p.connected && p.mapping === 'standard') : null;
    if (g) {
      const x = g.axes[0], b = (i) => g.buttons[i]?.value || 0;
      // A drifting stick must not overrule the keys
      if (!turn && Math.abs(x) > 0.1) { r.steer = -Math.sign(x) * ((Math.abs(x) - 0.1) / 0.9) ** 1.5; r.analog = true; }
      r.throttle = Math.max(r.throttle, b(7)); r.brake = Math.max(r.brake, b(6));
      r.ers = r.ers || b(0) > 0.5; r.drs = r.drs || b(2) > 0.5; r.back = r.back || b(5) > 0.5;
      for (const i in PAD_TAP) { const on = b(i) > 0.5; if (on && !this.pad[i]) this.onTap(PAD_TAP[i]); this.pad[i] = on; }
    }
    return r;
  }
}
