import * as THREE from 'three';
import { CIRCUITS, TEAMS } from './circuits.js';
import { Track, clamp } from './track.js';
import { Race } from './sim.js';
import { World } from './world.js';
import { Rain, FLAT } from './rain.js';
import { MotionBlur } from './motion.js';
import { Bloom, HDR } from './bloom.js';
import { RayTracer } from './raytrace.js';
import { LEVELS, Quality } from './quality.js';
import { HeatHaze } from './haze.js';
import { GlobalIllumination, lightGlow } from './gi.js';
import { CarModel, loadCars, setCarReflections } from './carmodel.js';
import { Effects } from './effects.js';
import { Sound } from './audio.js';
import { Input } from './input.js';
import { Hud, fmt } from './hud.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('logp.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('logp.' + k, JSON.stringify(v)); } catch { /* storage unavailable: play on without saving */ } },
};

const set = { mode: 'race', circuit: 'costa', team: 0, laps: 5, difficulty: 'Rookie', grid: 6, tyre: 'M', rainTyre: 'I', weather: 'Rain', assists: 'Full', camera: 0, volume: 0.7, ...store.get('settings', {}) };
const save = () => store.set('settings', set);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  $('fail').hidden = false;
  $('fail').textContent = 'This game needs WebGL 2. Turn on hardware acceleration in your browser settings, then reload.';
  throw e;
}
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const sharpest = () => Math.min(devicePixelRatio, 1.5); let sharpness = 1;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.25, 5000);
const gi = new GlobalIllumination(renderer);
const bloom = new Bloom(renderer), motion = new MotionBlur(renderer, HDR), haze = new HeatHaze(renderer), rays = new RayTracer();
const rain = new Rain(scene, renderer); camera.layers.enable(FLAT);
const fx = new Effects(scene), sound = new Sound(), hud = new Hud();
const tracks = {}, outlines = {};
let track, world, race, models = [], ghost = null, state = 'menu', trialData = null, finishT = 0;
const cam = { h: 0, pos: new THREE.Vector3(), shake: 0, orbit: 2.5 };

const ghostKey = () => 'ghost.' + (set.weather === 'Rain' ? 'wet.' : '') + set.circuit; // wet and dry laps are kept apart
const getTrack = (id) => (tracks[id] ||= new Track(CIRCUITS.find((c) => c.id === id)));

function draw() { rays.update(models, race.cars, race.cars.indexOf(race.player));
  gi.update(models[race.cars.indexOf(race.player)].group.position, models); 
  world.clouds.render(camera, performance.now() / 1000); rain.draw(scene, camera, performance.now() / 1000, bloom.begin()); 
  const hot = haze.draw(bloom.target, camera, models, race.cars, performance.now() / 1000); bloom.finish(motion.apply(bloom.target, camera, models), hot); }
function resize() { renderer.setPixelRatio(sharpest() * sharpness); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

const quality = new Quality(store.get('quality', 0), (q, level) => {
  gi.every = q.gi; rays.allowed = !!q.rays; sharpness = q.scale;
  const aa = sharpest() >= 1.5 ? 2 : q.aa; // dense screens hide jagged edges by themselves
  if (bloom.target.samples !== aa) { bloom.target.samples = aa; bloom.target.dispose(); }
  resize(); store.set('quality', level);
  if (level === LEVELS.length - 1 && !quality.told) { quality.told = true; hud.message('Running slowly. If your laptop has a second graphics chip, set your browser to High performance in Windows display settings.', 8000); }
});

/* ---------- Session setup ---------- */
function prepare() {
  const t = getTrack(set.circuit);
  const raining = set.weather === 'Rain';
  if (t !== track || raining !== !!world.theme.wet) {
    world?.dispose(); track = t; world = new World(scene, renderer, t, raining); renderer.toneMappingExposure = world.theme.exposure;
    setCarReflections(world.env.texture, !!world.theme.night); rain.setWorld(world); gi.setWorld(world);
    sound.wet = raining; fx.setWorld(world); haze.setWorld(world); rays.setWorld(world); motion.amount = raining ? 0.55 : 1; // keeps the wet road's mirror readable
  }
  models.forEach((m) => m.dispose()); ghost?.dispose(); ghost = null;
  race = new Race(track, { mode: set.mode, laps: set.laps, difficulty: set.difficulty, team: set.team, wet: raining, tyre: raining ? set.rainTyre : set.tyre, grid: set.grid, assists: set.assists });
  models = race.cars.map((c) => { const m = new CarModel(c.team, c.second, c === race.player); lightGlow(m.glow, world); scene.add(m.group); return m; });
  race.player.nextTyre = raining ? (set.rainTyre === 'I' ? 'W' : 'I') : set.tyre === 'H' ? 'S' : 'H';
  cam.h = race.player.h; finishT = 0; fx.reset(); world.setLights(0);
  trialData = null;
  if (race.trial) {
    const best = store.get(ghostKey(), null);
    trialData = { best, frames: [], marks: [], t: 0, delta: null };
    if (best) race.player.best = best.t;
    ghost = new CarModel(set.team);
    const m = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.28, depthWrite: false });
    ghost.shadow.removeFromParent();
    ghost.group.remove(ghost.contact, ghost.glow); ghost.group.traverse((o) => { if (o.isMesh) { o.material = m; o.castShadow = false; } });
    ghost.group.visible = false; scene.add(ghost.group);
  }
}

function startSession() {
  sound.start(); sound.setVolume(set.volume);
  prepare(); hud.begin(race);
  state = 'race'; input.active = true; quality.rest();
  $('menu').hidden = $('keys').hidden = $('overlay').hidden = true; $('hud').hidden = false;
  document.activeElement?.blur();
  if (race.trial) hud.radio('Rolling start. Your lap begins at the line.');
  else hud.radio(`You start P${race.player.gridPos}. ${set.laps} laps. Hold the throttle and wait for lights out.${race.wet ? ' It is slippery: brake early.' : ''}`);
}

function toMenu() {
  state = 'menu'; input.active = false; sound.quiet();
  $('menu').hidden = $('keys').hidden = false; $('hud').hidden = $('overlay').hidden = true;
  prepare(); $('go').focus();
}

/* ---------- Menu ---------- */
const OPTIONS = {
  mode: [['race', 'Race'], ['trial', 'Time trial']],
  laps: [[3, '3'], [5, '5'], [10, '10'], [20, '20']],
  difficulty: [['Rookie', 'Rookie'], ['Pro', 'Pro'], ['Ace', 'Ace']],
  grid: [[1, 'Pole'], [6, '6th'], [10, 'Last']],
  tyre: [['S', 'Soft'], ['M', 'Medium'], ['H', 'Hard']],
  rainTyre: [['I', 'Inter'], ['W', 'Wet'], ['S', 'Slick']],
  weather: [['Rain', 'Rain'], ['Dry', 'Dry']],
  assists: [['Full', 'Full'], ['Line', 'Line only'], ['Off', 'Off']],
};
const HINT = {
  Full: 'Brakes for corners by itself, helps you hold a straight line, and shows the racing line.',
  Line: 'Shows the racing line. It turns red where you need to brake.', Off: 'No braking help and no racing line.',
};

function outline(id) {
  if (outlines[id]) return outlines[id];
  const T = getTrack(id); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < T.N; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); z0 = Math.min(z0, T.z[i]); z1 = Math.max(z1, T.z[i]); }
  const k = Math.min(110 / (x1 - x0), 62 / (z1 - z0)); let d = '';
  for (let i = 0; i < T.N; i += 6) d += (i ? 'L' : 'M') + (60 + (T.x[i] - (x0 + x1) / 2) * k).toFixed(1) + ' ' + (35 + (T.z[i] - (z0 + z1) / 2) * k).toFixed(1);
  return (outlines[id] = `<svg viewBox="0 0 120 70" aria-hidden="true"><path d="${d}Z"/></svg>`);
}

function segs(el, key) {
  el.setAttribute('role', 'group');
  el.innerHTML = OPTIONS[key].map(([v, t]) => `<button type="button" data-key="${key}" data-val="${v}">${t}</button>`).join('');
}

function buildMenu() {
  segs(document.querySelector('[data-set=mode]'), 'mode');
  $('circuits').innerHTML = CIRCUITS.map((c) => `<button type="button" data-key="circuit" data-val="${c.id}">${outline(c.id)}<b>${c.name}</b><small>${(getTrack(c.id).L / 1000).toFixed(2)} km. ${c.place}</small></button>`).join('');
  $('teams').innerHTML = TEAMS.map((t, i) => {
    const hex = (n) => '#' + n.toString(16).padStart(6, '0');
    return `<button type="button" data-key="team" data-val="${i}"><i style="background:linear-gradient(105deg,${hex(t.body)} 68%,${hex(t.accent)} 68%)"></i>${t.name}</button>`;
  }).join('');
  $('rows').innerHTML = [['laps', 'Laps'], ['difficulty', 'Rivals'], ['grid', 'Start from'], ['weather', 'Weather'], ['tyre', 'Tyres'], ['rainTyre', 'Tyres'], ['assists', 'Assists']].map(([k, t]) => `<div class="row" data-row="${k}"><span>${t}</span><div class="seg" data-set="${k}" aria-label="${t}"></div></div>`).join('') + '<p id="hint"></p>';
  for (const k of ['laps', 'difficulty', 'grid', 'tyre', 'rainTyre', 'weather', 'assists']) segs(document.querySelector(`[data-set=${k}]`), k);
  $('menu').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-key]'); if (!b) return;
    const k = b.dataset.key, v = b.dataset.val;
    set[k] = ['team', 'laps', 'grid'].includes(k) ? +v : v; save(); paintMenu();
    if (['circuit', 'team', 'mode', 'grid', 'tyre', 'rainTyre', 'weather'].includes(k)) prepare();
  });
  $('go').addEventListener('click', startSession);
  $('keys').innerHTML = [['W A S D or arrows', 'Drive'], ['Space', 'Open DRS'], ['E', 'ERS boost (hold)'], ['P', 'Call a pit stop'], ['C', 'Change camera'], ['B', 'Look back'], ['R', 'Return to track'], ['Esc', 'Pause']].map(([k, t]) => `<kbd>${k}</kbd><span>${t}</span>`).join('');
  paintMenu();
}

function paintMenu() {
  document.querySelectorAll('#menu button[data-key]').forEach((b) => b.setAttribute('aria-pressed', String(set[b.dataset.key]) === b.dataset.val));
  document.documentElement.style.setProperty('--team', TEAMS[set.team].css);
  for (const k of ['laps', 'difficulty', 'grid', 'tyre']) document.querySelector(`[data-row=${k}]`).hidden = set.mode === 'trial';
  const raining = set.weather === 'Rain'; if (raining) document.querySelector('[data-row=tyre]').hidden = true;
  document.querySelector('[data-row=rainTyre]').hidden = !raining;
  $('go').textContent = set.mode === 'trial' ? 'Start time trial' : 'Start race';
  $('hint').textContent = HINT[set.assists];
}

/* ---------- Pause and results ---------- */
function sheet(html, actions) {
  $('sheet').innerHTML = html; $('overlay').hidden = false;
  const box = document.createElement('div'); box.className = 'btns';
  actions.forEach(([t, fn], i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (!i) b.className = 'primary'; b.onclick = fn; box.append(b); if (!i) setTimeout(() => b.focus()); });
  $('sheet').append(box);
}

function pause() {
  if (state === 'race') {
    state = 'paused'; input.active = false; sound.quiet();
    sheet(`<h2>Paused</h2><p>${track.def.name}</p><label class="vol">Volume<input id="vol" type="range" min="0" max="1" step="0.05" value="${set.volume}"></label>`, [['Resume', resume], ['Restart', startSession], ['Quit to menu', toMenu]]);
    $('vol').oninput = (e) => { set.volume = +e.target.value; save(); sound.setVolume(set.volume); };
  } else if (state === 'paused') resume();
}
function resume() { state = 'race'; input.active = true; quality.rest(); $('overlay').hidden = true; document.activeElement?.blur(); }

function results() {
  state = 'results'; input.active = false;
  const rows = race.results(), me = rows.find((r) => r.car.player), fast = Math.min(...rows.map((r) => r.car.best));
  const th = ['th', 'st', 'nd', 'rd'][me.pos] || 'th', gain = me.car.gridPos - me.pos;
  const head = me.pos === 1 ? 'You won!' : me.pos <= 3 ? `Podium! ${me.pos}${th} place` : `You finished ${me.pos}${th}`;
  const note = `${gain > 0 ? `Up ${gain} from the grid.` : gain < 0 ? `Down ${-gain} from the grid.` : 'Same place as you started.'}${me.car.penalty ? ` Includes a ${me.car.penalty}s track limits penalty.` : ''}`;
  sheet(`<h2>${head}</h2><p>${note}</p><table><thead><tr><th class="n">Pos</th><th>Driver</th><th>Team</th><th class="n">Time</th><th class="n">Best lap</th><th class="n">Pts</th></tr></thead><tbody>${rows.map((r) => `<tr class="${r.car.player ? 'me' : ''}"><td class="n">${r.pos}</td><td><i style="background:${TEAMS[r.car.team].css}"></i>${r.car.name}</td><td>${TEAMS[r.car.team].name}</td><td class="n">${r.pos === 1 ? fmt(r.t) : r.down ? `+${r.down} lap${r.down > 1 ? 's' : ''}` : '+' + r.gap.toFixed(3)}</td><td class="n${r.car.best === fast && !r.car.player ? ' pb' : ''}">${fmt(r.car.best)}</td><td class="n">${r.points}</td></tr>`).join('')}</tbody></table>`,
    [['Race again', startSession], ['Menu', toMenu]]);
}

/* ---------- Controls ---------- */
const input = new Input((a) => {
  if (a === 'pause') { pause(); return; }
  if (a === 'mute') { set.volume = set.volume ? 0 : 0.7; sound.setVolume(set.volume); save(); return; }
  if (state !== 'race') return;
  const p = race.player;
  if (a === 'gi') { gi.on = CarModel.glow = !gi.on; hud.message(`Bounce light ${gi.on ? 'on' : 'off'}`, 1200); }
  if (a === 'motion') { motion.on = !motion.on; hud.message(`Motion blur ${motion.on ? 'on' : 'off'}`, 1200); }
  if (a === 'rays') { rays.on = !rays.on; if (rays.on && !rays.allowed) quality.set(0); hud.message(`Ray tracing ${rays.on ? 'on' : 'off'}`, 1200); }
  if (a === 'haze') { haze.on = !haze.on; hud.message(`Heat haze ${haze.on ? 'on' : 'off'}`, 1200); }
  if (a === 'bloom') { bloom.on = !bloom.on; hud.message(`Bloom ${bloom.on ? 'on' : 'off'}`, 1200); }
  if (a === 'camera') { set.camera = (set.camera + 1) % 4; save(); }
  if (a === 'reset') { race.respawn(); cam.h = p.h; }
  if (race.trial || p.finished) return;
  if (a === 'pit' && !p.pit) {
    if (!p.pitReq && race.laps - Math.floor(p.dist / track.L) - 1 < 1) hud.radio('Last lap. Stay out.');
    else { p.pitReq = !p.pitReq; hud.radio(p.pitReq ? 'Box, box. Stay on track, we take the car at the pit entry.' : 'Stop cancelled. Stay out.'); }
  }
  const t = (race.wet ? { soft: 'I', medium: 'W', hard: 'S' } : { soft: 'S', medium: 'M', hard: 'H' })[a]; if (t) p.nextTyre = t;
});

/* ---------- Race events ---------- */
function events() {
  for (const e of race.events.splice(0)) switch (e.type) {
    case 'light': world.setLights(e.n); hud.lamps(e.n); sound.beep(520, 0.16); break;
    case 'go': world.setLights(0); hud.lamps(0); hud.message('Lights out!', 1500); sound.beep(1040, 0.4); break;
    case 'crash': sound.crash(e.power); cam.shake = Math.min(1, 0.2 + e.power / 30); fx.sparks(e.car, Math.min(50, 8 + e.power)); break;
    case 'bump': sound.crash(e.power * 0.6); cam.shake = Math.max(cam.shake, 0.22); fx.sparks(e.car, 10); break;
    case 'damage': hud.radio('Front wing is damaged. You are losing grip. Pit to replace it.'); break;
    case 'drs': sound.beep(1500, 0.07, 0.12); sound.beep(1900, 0.07, 0.12, 0.09); break;
    case 'water': hud.radio('Standing water. Lift off and keep the wheel straight through the puddles.'); break;
    case 'warning': hud.radio(`Track limits, warning ${e.n} of 3.`); break;
    case 'penalty': hud.radio('Track limits. Five second penalty.'); hud.message('+5s penalty', 1800, 'bad'); break;
    case 'invalid': hud.message('Lap invalid', 1500, 'bad'); break;
    case 'lastlap': hud.message('Final lap', 2200); break;
    case 'pitin': hud.message('Pit lane', 1400); break;
    case 'pitstop': sound.burst(2600, 0.5, 0.3, 'bandpass'); break;
    case 'pitgo': hud.message(`${e.t.toFixed(1)}s stop`, 1700); sound.burst(2600, 0.3, 0.3, 'bandpass'); break;
    case 'pitout': hud.radio('You have control. Push now.'); cam.h = race.player.h; break;
    case 'finish': finishT = 5; hud.message(`Chequered flag: P${race.player.pos}`, 4200); [660, 880, 1100, 1320].forEach((f, i) => sound.beep(f, 0.3, 0.2, i * 0.14)); break;
    case 'lap': lapDone(e); break;
  }
}

function lapDone(e) {
  if (e.car !== race.player) { if (e.fastest && e.lap > 1) hud.radio(`${e.car.name} sets the fastest lap, ${fmt(e.t)}.`); return; }
  if (race.trial) {
    if (e.pb) {
      trialData.best = { t: e.t, f: trialData.frames, m: trialData.marks }; store.set(ghostKey(), trialData.best);
      hud.message(`New best: ${fmt(e.t)}`, 2600, 'pb');
    } else hud.message(e.valid ? fmt(e.t) : `${fmt(e.t)} (invalid)`, 2200, e.valid ? '' : 'bad');

    trialData.frames = []; trialData.marks = [];
  } else if (e.lap < race.laps) {
    const p = race.player, ahead = race.order[p.pos - 2], behind = race.order[p.pos];
    if (p.wear > 0.7) hud.radio(`Tyres are going off, ${Math.round((1 - p.wear) * 100)}% left. Press P to pit.`);
    else if (ahead) hud.radio(`P${p.pos}. ${ahead.name} is ${race.gapTo(p, ahead).toFixed(1)}s ahead.`);
    else if (behind) hud.radio(`You lead. ${behind.name} is ${race.gapTo(behind, p).toFixed(1)}s back.`);
  }
}

function trial() {
  const p = race.player, d = trialData;
  if (p.dist < 0) return;
  const t = race.time - p.lapStart;
  while (d.frames.length <= t * 10) d.frames.push([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.h.toFixed(3)]);
  const m = Math.floor(p.s / 50); while (d.marks.length <= m) d.marks.push(+t.toFixed(3));
  const b = d.best; ghost.group.visible = !!b;
  if (!b) return;
  if (b.m[m] != null) d.delta = d.marks[m] - b.m[m];
  const f = t * 10, i = Math.min(Math.floor(f), b.f.length - 2), a = b.f[i], c = b.f[i + 1], k = Math.min(1, f - i);
  if (!a || !c) { ghost.group.visible = false; return; }
  const dh = Math.atan2(Math.sin(c[3] - a[3]), Math.cos(c[3] - a[3]));
  ghost.group.position.set(a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k); ghost.group.rotation.y = a[3] + dh * k;
  if (ghost.group.position.distanceTo(models[0].group.position) < 4) ghost.group.visible = false;
}

/* ---------- Camera ---------- */
const look = new THREE.Vector3();
function moveCamera(dt, back) {
  const p = race.player, v = Math.abs(p.v);
  if (state === 'menu') {
    cam.orbit += dt * 0.12;
    const a = p.h + cam.orbit, r = 6.6, wide = innerWidth > 900;
    camera.position.set(p.x + Math.sin(a) * r, p.y + 1.7, p.z + Math.cos(a) * r);
    look.set(p.x, p.y + 0.5, p.z);
    camera.lookAt(look); camera.fov = 46;
    if (wide) camera.setViewOffset(innerWidth, innerHeight, -220, 0, innerWidth, innerHeight); else camera.clearViewOffset();
    camera.updateProjectionMatrix(); return;
  }
  camera.clearViewOffset();
  let dh = p.h - cam.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  cam.h += dh * Math.min(1, dt * 3.6); // trails behind the car, so you can see it turn
  cam.shake = Math.max(0, cam.shake - dt * 2.2);
  const j = cam.shake * 0.25 + (p.surface === 'kerb' ? 0.012 : p.surface !== 'road' ? 0.04 : 0) * Math.min(1, v / 30) + (v / 95) ** 3 * 0.006;
  const jx = (Math.random() - 0.5) * j, jy = (Math.random() - 0.5) * j;
  let mode = p.pit || p.finished ? 0 : set.camera; if (back) mode = 0;
  const h = (mode < 2 ? cam.h : p.h) + (back ? Math.PI : 0), s = Math.sin(h), c = Math.cos(h), up = -Math.tan(p.pitch) * -1;
  const pose = (f, y, lf, ly) => {
    const sg = back ? -1 : 1;
    camera.position.set(p.x + s * f + c * jx, p.y + y + up * f * sg + jy, p.z + c * f - s * jx);
    look.set(p.x + s * lf, p.y + ly + up * lf * sg, p.z + c * lf);
  };
  if (mode === 0) pose(-6.3 - v * 0.006, 2.05, 7, 0.75);
  else if (mode === 1) pose(-10.5, 4.1, 9, 0.4);
  else if (mode === 2) pose(-0.62, 1.32, 14, 0.75); // above the airbox
  else pose(1.95, 0.72, 20, 0.62); // nose
  camera.up.set(0, 1, 0); camera.lookAt(look);
  camera.fov = (mode < 2 ? 60 : 68) + v * 0.17 + (p.ersOn ? 3 : 0); camera.updateProjectionMatrix();
}

function nearestRival() {
  const p = race.player; let best = null, bd = 60;
  for (const c of race.cars) if (c !== p) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < bd) { bd = d; best = c; } }
  if (!best) return null;
  const dx = best.x - p.x, dz = best.z - p.z, right = -(dx * Math.cos(p.h) - dz * Math.sin(p.h));
  const closing = -((best.vx - p.vx) * dx + (best.vz - p.vz) * dz) / Math.max(1, bd);
  return { car: best, d: bd, pan: clamp(right / Math.max(4, bd), -0.9, 0.9), pitch: clamp(340 / (340 - closing), 0.8, 1.25) };
}

/* ---------- Main loop ---------- */
function tick(dt) {
  const inp = input.read(dt);
  if (state === 'race' || state === 'results') {
    race.update(dt, inp);
    events();
    if (race.trial) trial();
    for (const c of race.cars) {
      const p = race.player, dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz), ahead = dx * Math.sin(p.h) + dz * Math.cos(p.h);
      if (d < 90) fx.car(c, dt);
      if (fx.wet && d < 260 && (ahead > -45 || inp.back)) fx.spray(c, dt, clamp(1.15 - d / 110, 0, 1));
    }
    if (fx.wet) fx.rainfall(track, race.player, dt);
    if (Math.abs(race.player.v) > 78 && Math.random() < dt * 5) fx.sparks(race.player, 5);
    if (state === 'race') { hud.update(dt, trialData?.delta); if (finishT > 0 && (finishT -= dt) <= 0) results(); }
    sound.update(race.player, nearestRival());
  }
  if (state !== 'paused') {
    motion.moved += dt;
    models.forEach((m, i) => m.sync(race.cars[i], dt, m.group.position.distanceTo(camera.position), track));
    models[race.cars.indexOf(race.player)].group.visible = true;
    fx.guide(track, race.player, state === 'race' && set.assists !== 'Off' && race.player.manual);
    fx.update(dt, rain.on && rain.reflect);
    moveCamera(dt, inp.back && state === 'race');
  }
  world.follow(models[race.cars.indexOf(race.player)].group.position, camera);
}

let lastT = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const raw = (t - lastT) / 1000; lastT = t;
  // On slow frames take several small steps, so the race and the steering keep their real speed
  const dt = clamp(raw, 0.001, 0.2), steps = Math.ceil(dt / 0.034);
  for (let i = 0; i < steps; i++) tick(dt / steps);
  draw();
  if (state === 'race') quality.frame(raw);
}

document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'race') pause(); });
loadCars().then(() => { rays.setCar(...CarModel.outline()); buildMenu(); prepare(); quality.set(quality.level); toMenu(); requestAnimationFrame(frame); });
window.game = { get race() { return race; }, get track() { return track; }, get world() { return world; }, get state() { return state; }, set, input, tick, gi, rain, fx, bloom, motion, haze, rays, quality, renderer, scene, camera, start: startSession, render: draw };
