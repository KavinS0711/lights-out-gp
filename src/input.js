// Keyboard and gamepad input.
const HELD = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'drs', KeyE: 'ers', KeyB: 'back',
};
const TAP = { KeyC: 'camera', KeyP: 'pit', KeyR: 'reset', KeyM: 'mute', KeyG: 'gi', KeyL: 'bloom', KeyK: 'motion', KeyH: 'haze', Escape: 'pause', Digit1: 'soft', Digit2: 'medium', Digit3: 'hard' };
const PAD_TAP = { 3: 'camera', 1: 'pit', 9: 'pause', 8: 'reset' };

export class Input {
  constructor(onTap) {
    this.k = {}; this.active = false; this.pad = {}; this.onTap = onTap;
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (HELD[e.code]) { if (this.active) { this.k[HELD[e.code]] = true; e.preventDefault(); } } else if (TAP[e.code] && !e.repeat) onTap(TAP[e.code]);
    });
    addEventListener('keyup', (e) => { if (HELD[e.code]) this.k[HELD[e.code]] = false; });
    addEventListener('blur', () => { this.k = {}; });
  }

  read() {
    const k = this.k;
    const r = { steer: (k.left ? 1 : 0) - (k.right ? 1 : 0), throttle: k.up ? 1 : 0, brake: k.down ? 1 : 0, drs: !!k.drs, ers: !!k.ers, back: !!k.back, analog: false };
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p && p.connected && p.mapping === 'standard') : null;
    if (g) {
      const x = g.axes[0], b = (i) => g.buttons[i]?.value || 0;
      if (Math.abs(x) > 0.1) { r.steer = -Math.sign(x) * ((Math.abs(x) - 0.1) / 0.9) ** 1.5; r.analog = true; }
      r.throttle = Math.max(r.throttle, b(7)); r.brake = Math.max(r.brake, b(6));
      r.ers = r.ers || b(0) > 0.5; r.drs = r.drs || b(2) > 0.5; r.back = r.back || b(5) > 0.5;
      for (const i in PAD_TAP) { const on = b(i) > 0.5; if (on && !this.pad[i]) this.onTap(PAD_TAP[i]); this.pad[i] = on; }
    }
    return r;
  }
}
