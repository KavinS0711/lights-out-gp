import { TEAMS, COMPOUNDS } from './circuits.js';

const $ = (id) => document.getElementById(id);
export const fmt = (t) => {
  if (!Number.isFinite(t)) return '–';
  const ms = Math.round(t * 1000), m = Math.floor(ms / 60000);
  return `${m}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};

export class Hud {
  constructor() {
    this.revs = Array.from({ length: 15 }, (_, i) => { const e = document.createElement('i'); $('revs').append(e); return [e, i < 5 ? '#35d07f' : i < 10 ? '#ff4438' : '#5b8cff']; });
    this.ctx = $('map').getContext('2d'); this.t = 0; this.cache = {};
  }

  text(id, v) { if (this.cache[id] !== v) { this.cache[id] = v; $(id).textContent = v; } }
  html(id, v) { if (this.cache[id] !== v) { this.cache[id] = v; $(id).innerHTML = v; } }

  begin(race) {
    this.race = race; this.cache = {}; this.t = 0;
    const T = race.track; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < T.N; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); z0 = Math.min(z0, T.z[i]); z1 = Math.max(z1, T.z[i]); }
    const k = Math.min(324 / (x1 - x0), 264 / (z1 - z0));
    this.mp = (x, z) => [180 + (x - (x0 + x1) / 2) * k, 150 + (z - (z0 + z1) / 2) * k];
    this.path = new Path2D();
    for (let i = 0; i <= T.N; i += 3) { const [a, b] = this.mp(T.x[i % T.N], T.z[i % T.N]); i ? this.path.lineTo(a, b) : this.path.moveTo(a, b); }
    this.path.closePath();
    $('tower').hidden = race.trial; $('tyre').hidden = race.trial; $('pit').hidden = race.trial;
    $('msg').className = $('radio').className = '';
    this.lamps(0);
  }

  lamps(n) { $('lamps').className = n ? 'on' : ''; [...$('lamps').children].forEach((e, i) => { e.className = i < n ? 'lit' : ''; }); }

  message(t, ms = 1800, cls = '') { const e = $('msg'); e.textContent = t; e.className = 'show ' + cls; clearTimeout(this.mt); this.mt = setTimeout(() => { e.className = cls; }, ms); }
  radio(t, ms = 4500) { const e = $('radio'); e.textContent = t; e.className = 'show'; clearTimeout(this.rt); this.rt = setTimeout(() => { e.className = ''; }, ms); }

  update(dt, delta) {
    const r = this.race, p = r.player;
    this.text('gear', p.v < -0.5 ? 'R' : r.state === 'grid' ? 'N' : String(p.gear));
    this.text('speed', String(Math.round(Math.abs(p.v) * 3.6)));
    const lit = Math.round(Math.max(0, (p.rpm - 0.45) / 0.53) * 15);
    this.revs.forEach(([e, c], i) => { const v = i < lit ? c : ''; if (e._v !== v) { e._v = v; e.style.background = v; } });
    $('thr').style.transform = `scaleX(${p.throttle})`; $('brk').style.transform = `scaleX(${p.brake})`;
    $('wheel').style.left = `${50 - Math.max(-1, Math.min(1, p.steer)) * 44}%`;
    $('drs').className = p.drsOpen ? 'open' : p.drsOk ? 'ok' : '';
    this.text('drs', p.drsOpen ? 'DRS open' : p.drsOk ? 'DRS: press Space' : 'DRS');
    $('ers').className = 'bar' + (p.ersOn ? ' on' : ''); this.bar('ers', p.ers);
    const life = 1 - p.wear; this.bar('tyre', life, life < 0.3 ? 'var(--red)' : COMPOUNDS[p.tyre].css);
    this.bar('dmg', 1 - p.damage, p.damage > 0.5 ? 'var(--red)' : p.damage > 0.2 ? 'var(--amber)' : 'var(--green)');
    this.t -= dt; if (this.t > 0) return; this.t = 0.1;
    this.map();
    if (!r.trial) this.tower();
    const cur = r.racing && p.dist >= 0 && !p.finished ? r.time - p.lapStart : 0;
    let rows = `<dt>Lap time</dt><dd class="${r.trial && !p.lapValid ? 'bad' : ''}">${fmt(cur)}</dd><dt>Last</dt><dd>${p.last ? fmt(p.last) : '–'}</dd><dt>Best</dt><dd class="pb">${fmt(p.best)}</dd>`;
    if (delta != null) rows += `<dt>Delta</dt><dd class="${delta > 0 ? 'bad' : 'good'}">${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(2)}</dd>`;
    if (p.penalty) rows += `<dt>Penalty</dt><dd class="bad">+${p.penalty}s</dd>`;
    this.html('times', rows);
    $('pit').className = p.pitReq ? 'req' : '';
    const next = p.nextTyre || 'M';
    this.text('pit', p.pit ? 'In the pit lane' : p.pitReq ? `Pitting this lap: ${COMPOUNDS[next].name}s` : `P to pit. Next set: ${COMPOUNDS[next].name} (1/2/3)`);
  }

  bar(id, v, c) { const e = $(id).lastElementChild.firstElementChild; e.style.transform = `scaleX(${Math.max(0, v)})`; if (c) e.style.background = c; }

  tower() {
    const r = this.race, lead = r.order[0], lap = Math.min(r.laps, Math.max(1, Math.floor(lead.dist / r.track.L) + 1));
    let h = `<li class="head">Lap ${lap} / ${r.laps}</li>`;
    r.order.forEach((c, i) => {
      let g = i === 0 ? 'Leader' : '+' + (r.time ? r.gapTo(c, lead) : 0).toFixed(1);
      if (i && lead.dist - c.dist > r.track.L) g = '+1 lap';
      if (c.pit) g = 'Pit'; else if (c.finished) g = i ? '+' + Math.max(0, c.time - lead.time).toFixed(1) : 'Winner';
      h += `<li class="${c.player ? 'me' : ''}"><span class="p">${i + 1}</span><span class="c" style="background:${TEAMS[c.team].css}"></span><span>${c.code}</span><span class="g">${g}</span><span class="t" style="border-color:${c.player && c.tyre === 'H' ? '#8a9097' : COMPOUNDS[c.tyre].css}"></span></li>`;
    });
    this.html('tower', h);
  }

  map() {
    const x = this.ctx, r = this.race; x.clearRect(0, 0, 360, 300);
    x.lineJoin = 'round'; x.strokeStyle = '#14181d'; x.lineWidth = 13; x.stroke(this.path); x.strokeStyle = '#fff'; x.lineWidth = 5; x.stroke(this.path);
    const T = r.track, s = Math.sin(T.h[0]), c = Math.cos(T.h[0]), [a, b] = this.mp(T.x[0], T.z[0]);
    x.strokeStyle = '#ff4438'; x.lineWidth = 5; x.beginPath(); x.moveTo(a - c * 11, b + s * 11); x.lineTo(a + c * 11, b - s * 11); x.stroke();
    for (const q of [...r.order].reverse().filter((o) => !o.player).concat(r.player)) {
      const [u, v] = this.mp(q.x, q.z); x.beginPath(); x.arc(u, v, q.player ? 11 : 7.5, 0, 7); x.fillStyle = TEAMS[q.team].css; x.fill(); x.lineWidth = q.player ? 4 : 2; x.strokeStyle = q.player ? '#fff' : '#111'; x.stroke();
    }
  }
}
