import { Game, F, STALL_MAX } from './sim.js';
import { Drill, LESSONS } from './tutorial.js';
import { View, TEAMS, PCOL, PLACES, numberOf } from './render.js';
import { Replay } from './replay.js';
import * as In from './input.js';
import * as Au from './audio.js';
import { buildTouch, resetTouch, labelTouch, pulseTouch, cueTouch, isTouch } from './touch.js';

const $ = (q) => document.querySelector(q);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
await Promise.race([document.fonts.load('40px "Lilita One"'), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});

// Opened from the iPhone Home Screen, iOS can report a page height that is short by the status bar.
function fitScreen() {
  const a = Math.min(screen.width, screen.height), b = Math.max(screen.width, screen.height), full = innerWidth > innerHeight ? a : b;
  const short = navigator.standalone && full > innerHeight && full - innerHeight < 120;
  document.documentElement.style.setProperty('--h', short ? `${full}px` : '100%');
}
fitScreen();
for (const t of ['resize', 'orientationchange', 'pageshow']) addEventListener(t, () => { fitScreen(); setTimeout(fitScreen, 400); });

let view;
try { view = new View($('#view')); } catch (e) { $('#fail').hidden = false; throw e; }

/* ---------- settings ---------- */

const saved = (() => { try { return JSON.parse(localStorage.getItem('dts')) || {}; } catch { return {}; } })();
const opts = { size: 3, target: 3, level: 'veryeasy', music: 1, place: 'mix', ...saved.opts };
let turn = saved.turn || 0; // which place is next when they take turns
const lanes = { kb1: In.touchFirst ? -1 : 0, kb2: -1, touch1: In.touchFirst ? 0 : -1, touch2: -1, ...saved.lanes }; // device -> team, or -1 for not playing
const LEVEL = { veryeasy: 'Very easy', easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const summary = () => { const n = Math.max(1, In.devices().filter((d) => (lanes[d] ?? -1) >= 0).length); return `${n} player${n > 1 ? 's' : ''} · ${opts.size} v ${opts.size} · ${LEVEL[opts.level]} · First to ${opts.target}`; };
const save = () => { const sum = summary(); $('#sum').textContent = sum; try { localStorage.setItem('dts', JSON.stringify({ opts, lanes, turn, sum })); } catch { /* private mode */ } };
const nextPlace = () => (opts.place === 'mix' ? Object.keys(PLACES)[turn % 5] : opts.place);
const OPT = {
  size: ['Players per team', [[3, '3'], [4, '4'], [5, '5']]],
  target: ['First to', [[3, '3'], [5, '5'], [7, '7'], [11, '11']]],
  level: ['Computer players', Object.entries(LEVEL)],
  place: ['Place', [['mix', 'Mix'], ['park', 'Park'], ['stadium', 'Stadium'], ['rain', 'Rain'], ['evening', 'Evening'], ['beach', 'Beach']]],
  music: ['Menu music', [[1, 'On'], [0, 'Off']]],
};

function drawLanes() {
  const f = document.activeElement?.dataset?.k;
  $('#lanes').innerHTML = `<div class="lane head"><span>${TEAMS[0].name}</span><span>Sitting out</span><span>${TEAMS[1].name}</span></div>` +
    In.devices().map((d) => { const on = lanes[d] ?? -1; return `<div class="lane" role="group" aria-label="${In.nameOf(d)}">${[0, -1, 1].map((t, i) => `<button class="l${i}" data-k="${d}|${t}" aria-pressed="${on === t}">${on === t ? In.nameOf(d) : '·'}</button>`).join('')}</div>`; }).join('');
  if (f) document.querySelector(`[data-k="${f}"]`)?.focus();
  $('#padnote').hidden = In.pads().length > 0 || In.touchFirst;
}
function drawOpts() {
  const f = document.activeElement?.dataset?.o;
  $('#opts').innerHTML = Object.entries(OPT).map(([k, [n, vs]]) => `<div class="opt"><span>${n}</span><div class="seg${vs.length > 5 ? ' many' : ''}" role="group" aria-label="${n}">${vs.map(([v, l]) => `<button data-o="${k}|${v}" aria-pressed="${opts[k] === v}">${l}</button>`).join('')}</div></div>`).join('');
  if (f) document.querySelector(`[data-o="${f}"]`)?.focus();
}
$('#lanes').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; const [d, t] = k.split('|'); lanes[d] = +t; Au.initAudio(); Au.sfx.ui(); save(); drawLanes(); };
$('#opts').onclick = (e) => { const o = e.target.dataset.o; if (!o) return; const [k, v] = o.split('|'); opts[k] = k === 'level' || k === 'place' ? v : +v; if (k === 'place') view.setPlace(nextPlace()); if (k === 'size') setTimeout(() => { if (mode === 'menu' && game.size !== opts.size) { game = new Game({ size: opts.size, target: 99 }); view.setGame(game); settle = 1.5; } }, 30); // build the pitch now, so Play starts at once
  Au.initAudio(); Au.sfx.ui(); if (k === 'music') Au.music(!!opts.music); save(); drawOpts(); };
// Browsers only allow sound after the first tap or key
for (const t of ['touchend', 'click', 'keydown']) document.addEventListener(t, () => { Au.initAudio(); });

function drawKeys() {
  const D = [...In.devices().filter((d) => d !== 'touch2' && !d.startsWith('pad')), 'pad0'], L = D.map((d) => In.labelsFor(d)), row = (n, k) => `<tr><th>${n}</th>${L.map((l) => `<td><kbd>${l[k]}</kbd></td>`).join('')}</tr>`;
  $('#keys').innerHTML = `<tr><th></th>${D.map((d) => `<th>${d === 'pad0' ? 'Gamepad' : In.nameOf(d)}</th>`).join('')}</tr>` + row('Run / aim', 'move') + row('Throw / switch player', 'throw') + row('Jump / high throw', 'jump') + row('Dive / fake', 'dive');
}

/* ---------- flow ---------- */

let settle = 1.5; // seconds before the speed check starts
let tape = new Replay(), again = null, drawn = ''; // again: the dive being shown once more
let game, drill = null, mode = 'menu', time = 0, slow = 0, wiping = false;
const show = (id, on) => { $(id).hidden = !on; };

function attract() {
  fitScreen(); inMenu(true); setDrill(null); mode = 'menu'; In.state.playing = false; game = new Game({ size: opts.size, target: 99 }); view.setPlace(nextPlace()); view.setGame(game); Au.ambience(0); Au.music(!!opts.music);
  for (const i of ['#hud', '#touch', '#pause', '#end', '#ready', '#sheet', '#options', '#replay']) show(i, false); again = null;
  $('#pop').className = ''; show('#menu', true); drawLanes(); drawOpts(); $('#sum').textContent = summary(); $('#play').focus({ preventScroll: true }); $('#menu').scrollTop = 0;
}
function setDrill(d) { drill = d; document.body.classList.toggle('drill', !!d); show('#coach', !!d); }
const inMenu = (on) => document.documentElement.classList.toggle('inmenu', on);
function start() {
  const hs = In.devices().filter((d) => (lanes[d] ?? -1) >= 0); let slot = 0; const count = [0, 0], humans = [];
  for (const d of hs) if (count[lanes[d]] < opts.size && slot < 4) { count[lanes[d]]++; humans.push({ id: d, team: lanes[d], slot: slot++ }); }
  if (!humans.length) { const id = In.devices()[0]; lanes[id] = 0; drawLanes(); humans.push({ id, team: 0, slot: 0 }); }
  view.setPlace(nextPlace()); turn++; save(); begin(new Game({ ...opts, humans, ground: view.place.ground }));
}
function learn(id) {
  const on = In.devices(); id = typeof id === 'string' ? id : on.find((d) => (lanes[d] ?? -1) >= 0) || on[0];
  view.setPlace('park'); const d = new Drill({ id, team: 0, slot: 0 }); begin(d, d); coach();
}
function begin(g, d = null) {
  Au.music(false); Au.initAudio(); document.activeElement?.blur();
  settle = 1.5; unzoom(); inMenu(false); game = g; tape = new Replay(); again = null; setDrill(d); view.setGame(game); slow = 0; $('#pop').className = ''; mode = 'play'; In.state.playing = true; hudKey = ''; hintKey = {};
  for (const i of ['#menu', '#pause', '#end', '#ready', '#sheet', '#options', '#replay']) show(i, false); show('#hud', true);
  $('#hints').innerHTML = game.humans.map((h) => `<div class="hint" style="--c:${PCOL[h.slot]}"></div>`).join('');
  const fingers = game.humans.filter((h) => isTouch(h.id)); buildTouch($('#touch'), fingers.map((h) => ({ id: h.id, color: PCOL[h.slot] }))); show('#touch', fingers.length > 0);
  document.body.classList.toggle('fingers', fingers.length > 0);
  game.drain(); if (!drill) pullPop(); Au.sfx.whistle(); Au.ambience(0.12);
}
// The coach card: what to do now, in this player's own keys.
function coach() {
  const L = drill.lesson, id = drill.humans[0].id, l = In.labelsFor(id), t = isTouch(id), k = (s) => `<kbd>${s}</kbd>`;
  const names = { move: t ? 'the stick' : k(l.move), throw: k(l.throw), switch: k(t ? 'Switch' : l.throw), jump: k(l.jump), high: k(t ? 'High' : l.jump), dive: k(l.dive), fake: k(t ? 'Fake' : l.dive) };
  const c = $('#coach'), say = drill.status === 'win' || drill.status === 'done' ? 'Nice, that\'s it!' : drill.tip || L.text;
  c.className = drill.status === 'play' ? (drill.tip ? 'fail' : '') : drill.status === 'fail' ? 'fail' : 'win';
  c.querySelector('small').textContent = `${drill.index + 1} of ${LESSONS.length}`; c.querySelector('h2').textContent = L.title;
  c.querySelector('p').innerHTML = say.replace(/\{(\w+)\}/g, (_, n) => names[n]) + (L.live && drill.status === 'play' ? ' <b id="live"></b>' : '');
  $('#prev').disabled = drill.index === 0; pulseTouch($('#touch'), drill.status === 'play' ? L.button : '');
}
$('#prev').onclick = $('#skip').onclick = (e) => {
  if (!drill || mode !== 'play') return; e.currentTarget.blur();
  if (e.currentTarget.id === 'skip' && drill.index === LESSONS.length - 1) ready(); else drill.goTo(drill.index + (e.currentTarget.id === 'skip' ? 1 : -1));
};
function ready() { mode = 'ready'; In.state.playing = false; resetTouch(); show('#touch', false); show('#coach', false); show('#ready', true); $('#first').focus(); }
$('#learn').onclick = learn; $('#readymenu').onclick = attract;
$('#first').onclick = () => { opts.level = 'veryeasy'; save(); const id = drill.humans[0].id; if ((lanes[id] ?? -1) < 0) lanes[id] = 0; start(); };

function pause(on) {
  if (mode !== (on ? 'play' : 'pause')) return;
  resetTouch(); show('#touch', !on && game.humans.some((h) => isTouch(h.id)));
  mode = on ? 'pause' : 'play'; In.state.playing = !on; show('#pause', on); Au.ambience(on ? 0 : 0.12); if (on) $('#resume').focus(); else document.activeElement?.blur();
}
const how = (on) => { drawKeys(); show('#sheet', on); if (on) { $('#closehow').focus({ preventScroll: true }); $('#sheet').scrollTop = 0; } };
const setup = (on) => { drawLanes(); drawOpts(); show('#options', on); if (on) { $('#closeopts').focus({ preventScroll: true }); $('#options').scrollTop = 0; } else $('#setup').focus({ preventScroll: true }); };
$('#setup').onclick = () => setup(true); $('#closeopts').onclick = () => setup(false);
const muteLabel = () => { $('#mute').textContent = Au.muted ? 'Sound is off' : 'Sound is on'; };
$('#pausebtn').onclick = () => pause(true);
$('#play').onclick = start; $('#again').onclick = start; $('#resume').onclick = () => pause(false); $('#quit').onclick = attract; $('#tomenu').onclick = attract;
$('#how').onclick = $('#pausehow').onclick = () => how(true); $('#closehow').onclick = () => { how(false); (mode === 'menu' ? $('#how') : $('#pausehow')).focus(); };
$('#mute').onclick = () => { Au.setMuted(!Au.muted); muteLabel(); }; muteLabel();
In.state.onKey = (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') { if (!$('#sheet').hidden) $('#closehow').click(); else if (!$('#options').hidden) setup(false); else if (again) endReplay(); else if (mode === 'play') pause(true); else pause(false); }
};
addEventListener('blur', () => pause(true));
// Safari on the iPhone zooms in on a double tap and then traps you there. Stop it during play, and undo it if it happens.
const zoomed = () => (window.visualViewport?.scale || 1) > 1.02, busy = () => mode !== 'menu';
for (const t of ['touchstart', 'touchend']) document.addEventListener(t, (e) => { if (busy() && !zoomed() && e.cancelable && e.target.closest('#touch, #view, #hud, #edge') && !e.target.closest('#pausebtn')) e.preventDefault(); }, { passive: false });
for (const t of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(t, (e) => { if (busy() && !zoomed()) e.preventDefault(); }, { passive: false });
const vp = $('meta[name=viewport]'), vp0 = vp.content;
function unzoom() { if (!zoomed()) return; vp.content = `${vp0},maximum-scale=1`; setTimeout(() => { vp.content = vp0; }, 400); }
window.visualViewport?.addEventListener('resize', () => { document.documentElement.classList.toggle('zoomed', zoomed()); if (busy()) unzoom(); }); // while zoomed in, two fingers may always zoom back out
document.addEventListener('contextmenu', (e) => { if (e.target.closest('#touch, #view')) e.preventDefault(); }); // long press
document.addEventListener('visibilitychange', () => { Au.hush(document.hidden); if (document.hidden) pause(true); });

// Gamepads can drive the menus too: stick sideways picks a team, A or Start begins.
const padPrev = {}; let padList = '';
function padMenu() {
  const list = In.devices().join(); if (list !== padList) { padList = list; if (mode === 'menu') drawLanes(); }
  for (const p of In.pads()) {
    const id = `pad${p.index}`, i = In.read(id), q = padPrev[id] || {}, side = Math.abs(i.mx) > 0.6 ? Math.sign(i.mx) : 0;
    const press = (k) => i[k] && !q[k];
    if (mode === 'menu') {
      if (!$('#sheet').hidden) { if (press('throw') || press('dive')) how(false); }
      else {
        const open = !$('#options').hidden;
        if (side && side !== q.side) { const o = [0, -1, 1], n = Math.max(0, Math.min(2, o.indexOf(lanes[id] ?? -1) + side)); lanes[id] = o[n]; save(); drawLanes(); }
        if (open && press('dive')) setup(false);
        else if (press('jump') && !open) learn(id);
        else if (press('start') || press('throw')) { if ((lanes[id] ?? -1) < 0) { lanes[id] = 1; save(); setup(true); } else start(); } // a new pad joins and sees where
      }
    } else if (mode === 'play') { if (press('start')) pause(true); }
    else if (mode === 'pause') { if (press('start') || press('throw')) { if (!$('#sheet').hidden) how(false); else pause(false); } }
    else if (mode === 'ready') { if (press('start') || press('throw')) $('#first').click(); else if (press('dive')) attract(); }
    else if (again) { if (press('start') || press('throw') || press('dive')) endReplay(); }
    else if (mode === 'over' && !$('#end').hidden) { if (press('start') || press('throw')) start(); else if (press('dive')) attract(); }
    padPrev[id] = { ...i, side };
  }
}

// Full screen: a button where the browser allows it, else (iPhone) the Home Screen route.
const root = document.documentElement, goFull = root.requestFullscreen || root.webkitRequestFullscreen;
const fullEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const canFull = !!goFull && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const installed = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
document.querySelectorAll('.fs').forEach((b) => {
  b.hidden = !canFull || installed;
  b.onclick = async () => {
    try {
      if (fullEl()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { await goFull.call(root, { navigationUI: 'hide' }); if (In.touchFirst) await screen.orientation?.lock?.('landscape'); }
    } catch { /* refused, or this device cannot lock its rotation */ }
  };
});
for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, () => document.querySelectorAll('.fs').forEach((b) => (b.textContent = fullEl() ? 'Leave full screen' : 'Full screen')));
$('#homescreen').hidden = canFull || installed || !In.touchFirst || self !== top;

/* ---------- reactions: words, crowd, sound ---------- */

function pop(text, sub = '', color = '#fff', t = 1.5) {
  const el = $('#pop'); el.innerHTML = text + (sub ? `<small>${sub}</small>` : ''); el.style.setProperty('--c', color); el.style.setProperty('--t', t + 's');
  el.className = ''; void el.offsetWidth; el.className = 'go';
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const FEEL = { wet: ['Rain!', 'Long skids, slippery disc'], sand: ['Beach!', 'Slow running, short dives'] }; // said once, at the first pull
const pullPop = () => pop(...(game.score[0] + game.score[1] === 0 && FEEL[game.ground] || ['Pull!', `${TEAMS[game.pullTeam].name} throw it off`]), TEAMS[game.pullTeam].color, 1.6);
// Arrows at the edge of the screen for team-mates the camera can't show.
const marks = Array.from({ length: 8 }, () => { const b = document.createElement('b'); b.innerHTML = '<i></i><span></span>'; b.hidden = true; $('#edge').append(b); return b; });
function edgeArrows() {
  if (!view.edge.length && !marks.some((b) => !b.hidden)) return;
  const w = innerWidth, h = innerHeight;
  marks.forEach((b, i) => {
    const e = mode === 'play' && view.edge[i]; if (b.hidden === !!e) b.hidden = !e; if (!e) return;
    const x = Math.max(30, Math.min(w - 30, e.x * w)), y = Math.max(96, Math.min(h - 34, e.y * h));
    b.style.transform = `translate(${x}px,${y}px)`; b.style.setProperty('--c', `var(--${e.team ? 'b' : 'a'})`);
    b.firstChild.style.transform = `rotate(${Math.atan2(e.y * h - y, e.x * w - x)}rad)`; const t = `${e.far} m`; if (b.lastChild.textContent !== t) b.lastChild.textContent = t;
  });
}
const hype = (k) => { view.hype = Math.max(view.hype, k); Au.cheer(Math.min(1, k)); };
const WHY = { down: 'On the ground', out: 'Out of bounds', stall: 'Stalled out', interception: 'Intercepted' };

function react(e) {
  view.event(e); if (!drill && mode === 'play') tape.event(e, game);
  if (drill) {
    if (e.type === 'lesson') coach();
    if (e.type === 'lessonEnd') { coach(); if (e.win) hype(0.6); else Au.groan(0.5); }
    if (e.type === 'tutorialDone') ready();
    if (e.type === 'turnover' || e.type === 'pullSetup') return;
  }
  const live = mode === 'play' || mode === 'over', c = e.p && TEAMS[e.p.team].color;
  if (!live) { if (e.type === 'goal' || e.type.startsWith('layout')) view.hype = 1; return; }
  switch (e.type) {
    case 'throw': Au.sfx.throw(e.speed); break;
    case 'jump': Au.sfx.jump(); break;
    case 'fake': Au.sfx.fake(); break;
    case 'bite': if (e.by.human) { pop('', 'Faked out!', '#fff', 0.9); view.hype = Math.max(view.hype, 0.45); } break;
    case 'dive': Au.sfx.dive(); break;
    case 'thud': Au.sfx.thud(); break;
    case 'catch': Au.sfx.catch(); break;
    case 'stall': if (e.n >= STALL_MAX - 3) Au.sfx.tick(e.n >= STALL_MAX - 1); break;
    case 'pullSetup': pullPop(); Au.sfx.whistle(); break;
    // the point of the game: leave your feet and the park goes wild
    case 'layoutCatch': Au.sfx.catch(); hype(e.high ? 1.5 : 1.25); slow = calm ? 0 : 0.5; pop(e.high ? 'Superman!' : pick(['Layout!', 'Full extension!', 'What a grab!']), 'Diving catch', c, 1.7); break;
    case 'layoutD': Au.sfx.block(); hype(e.high ? 1.4 : 1.15); slow = calm ? 0 : 0.4; pop(pick(['Layout D!', 'Denied!', 'Horizontal!']), e.caught ? 'Diving interception' : 'Diving block', c, 1.6); break;
    case 'diveMiss': view.hype = Math.max(view.hype, 0.55); Au.groan(0.9); break;
    case 'sky': Au.sfx.catch(); hype(0.6); pop('Skyed!', '', c, 1); break;
    case 'block': Au.sfx.block(); hype(0.4); break;
    case 'interception': Au.sfx.catch(); hype(0.5); break;
    case 'tip': pop('Tipped!', 'Still in the air', '#fff', 0.7); break;
    case 'slip': Au.sfx.fake(); pop('Slipped!', 'Wet disc, still in the air', '#fff', 0.8); break;
    case 'turnover': if (e.reason === 'brick') pop('Brick', 'Pull went out: start from the mark', '#fff', 1.4); else { const cut = e.reason === 'interception'; pop(cut ? 'Intercepted!' : 'Turnover', `${cut ? '' : `${WHY[e.reason]}: `}${TEAMS[e.team].name} disc`, TEAMS[e.team].color, 1.4); if (e.reason !== 'interception') Au.groan(0.5); } break;
    case 'goal': hype(1.6); Au.sfx.horn(); pop(e.callahan ? 'Callahan!' : e.p.diveHit && /dive|slide/.test(e.p.st) ? 'Layout goal!' : 'Goal!', `${TEAMS[0].name} ${game.score[0]} – ${game.score[1]} ${TEAMS[1].name}`, TEAMS[e.team].color, 3); break;
    case 'over': finish(e.team); break;
  }
}
const who = (p) => `No. ${numberOf(p)}, ${TEAMS[p.team].name}`, many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function finish(team) {
  mode = 'over'; In.state.playing = false; resetTouch(); show('#touch', false); hype(1.6); if (tape.due) tape.cut();
  $('#end h2').textContent = `${TEAMS[team].name} win`; const r = (n, k) => `<tr><td>${game.stats[0][k]}</td><th>${n}</th><td>${game.stats[1][k]}</td></tr>`;
  const b = game.best(), did = [[b.did.goals, 'goal'], [b.did.assists, 'assist'], [b.did.dives, 'dive'], [b.did.blocks, 'block']].filter((q) => q[0]).map((q) => many(...q)).join(', ');
  $('#star').innerHTML = `<small>Player of the match</small><b style="color:${TEAMS[b.team].dark}">${who(b)}</b>${did}`;
  $('#end table').innerHTML = `<tr><th>${TEAMS[0].name}</th><th></th><th>${TEAMS[1].name}</th></tr><tr><td>${game.score[0]}</td><th>Points</th><td>${game.score[1]}</td></tr>` + r('Dives that paid off', 'layouts') + r('Passes caught', 'passes') + r('Blocks', 'blocks') + r('Turnovers', 'turnovers');
  $('#far').textContent = game.far ? `Longest pass: ${Math.round(game.far.m)} m by ${who(game.far.p)}` : '';
  if (opts.place === 'mix') view.prepare(nextPlace());
  // short delay so a button still held from the last play does not skip the replay or the result
  const g = game; setTimeout(() => {
    if (mode !== 'over' || game !== g) return; if (!tape.best || calm) return result();
    again = tape.ghost(game); $('#replay b').textContent = 'Dive of the match'; $('#replay span').textContent = who(again.star); $('#pop').className = ''; show('#hud', false); show('#replay', true); $('#replay').focus({ preventScroll: true }); view.trailPts = [];
  }, 1100);
}
function result() { show('#hud', true); show('#end', true); $('#again').focus({ preventScroll: true }); }
function endReplay() { if (!again) return; again = null; show('#replay', false); view.trailPts = []; setTimeout(() => { if (mode === 'over') result(); }, 60); }
$('#replay').onclick = endReplay;

/* ---------- HUD ---------- */

let hudKey = '', hintKey = {};
$('#stall').innerHTML = '<i></i>'.repeat(STALL_MAX);
document.querySelectorAll('.team span').forEach((s, i) => (s.textContent = TEAMS[i].name));
function hud() {
  const n = Math.floor(game.stall), d = game.disc, k = [game.score, game.dir, n, game.poss, game.phase, game.marked].join();
  if (k !== hudKey) {
    hudKey = k;
    document.querySelectorAll('.team b').forEach((b, i) => (b.textContent = game.score[i]));
    document.querySelectorAll('.team i').forEach((a, i) => (a.textContent = game.dir[i] > 0 ? '▶' : '◀'));
    document.querySelectorAll('#stall i').forEach((q, i) => (q.className = i < n ? 'on' : '')); $('#stall').className = n >= STALL_MAX - 2 ? 'hot' : '';
    $('#mid small').textContent = game.phase === 'pull' ? 'Pull' : game.phase === 'live' ? (n ? `Stalling ${n}` : 'Stall count') : `First to ${game.target}`;
  }
  const lv = drill && document.getElementById('live'); if (lv) lv.textContent = drill.lesson.live(drill);
  game.humans.forEach((h, i) => {
    const p = game.players[h.pid], l = In.labelsFor(h.id), b = (q) => `<kbd>${l[q]}</kbd>`, hold = d.holder === p;
    const s = game.phase === 'pull' ? (hold ? 'pull' : 'wait') : hold ? (p.kind ? 'charge' : 'hold') : p.team === game.poss || (d.state === 'air' && d.thrTeam === p.team) ? 'off' : 'def';
    if (hintKey[i] === s) return; hintKey[i] = s;
    if (isTouch(h.id)) { // the buttons label themselves; only the opening throw needs a word
      labelTouch($('#touch'), game.humans.filter((q) => isTouch(q.id)).indexOf(h), hold);
      const el = $('#hints').children[i]; el.hidden = s !== 'pull'; el.innerHTML = `<b>P${h.slot + 1}</b> Hold Throw, let go to pull`; return;
    }
    $('#hints').children[i].innerHTML = `<b>P${h.slot + 1}</b> ` + { pull: `${b('move')} aim ${b('throw')} hold, let go to pull`, wait: 'Get ready to receive', charge: `Let go on green, turn to bend it ${b('dive')} fake`, hold: `${b('move')} aim ${b('throw')} throw ${b('jump')} high throw ${b('dive')} fake`, off: `${b('move')} run ${b('jump')} jump ${b('dive')} dive`, def: `${b('move')} run ${b('jump')} jump ${b('dive')} dive ${b('throw')} switch` }[s];
  });
}

/* ---------- loop ---------- */

function tick(dt) {
  slow = Math.max(0, slow - dt); const sdt = dt * (slow > 0 ? 0.35 : drill?.status === 'play' && drill.lesson.speed || 1), n = Math.max(1, Math.ceil(sdt / (1 / 90)));
  const inp = {}; if (mode === 'play') for (const h of game.humans) inp[h.id] = In.read(h.id);
  for (let i = 0; i < n; i++) game.step(sdt / n, inp);
  if (mode === 'play' && !drill) tape.record(game);
  for (const e of game.drain()) react(e);
  const w = game.phase === 'goal' && game.phaseT > 3.8 && Math.max(...game.score) < game.target && mode !== 'menu';
  if (w !== wiping) { wiping = w; $('#wipe').className = w ? 'on' : ''; }
  return sdt;
}
// If a device cannot keep up, trade sharpness, then shadows, for smoothness.
let slowT = 0, frames = 0;
function pace(raw) {
  if (raw > 0.1) return; // tab was hidden, or one long hitch
  if (settle > 0) { settle -= raw; slowT = frames = 0; return; } // loading says nothing about how fast this phone is
  slowT += raw; if (++frames < 60) return;
  if (slowT / frames > 1 / 42) view.cheaper(); slowT = frames = 0;
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  pace((now - last) / 1000); const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
  padMenu(); let s = 0;
  if (again) {
    time += dt; if (again.play(dt)) { view.update(again, dt, time, { calm }); edgeArrows(); return; }
    endReplay();
  }
  if (mode !== 'pause') { time += dt; s = tick(dt); }
  if (mode !== 'menu') hud();
  view.update(game, s, time, { menu: mode === 'menu', calm, touch: mode !== 'menu' && !$('#touch').hidden });
  edgeArrows(); if (mode === 'play') { const c = view.cueing.join(); if (c !== drawn && !drill) { drawn = c; cueTouch($('#touch'), game.humans.filter((h) => isTouch(h.id)).map((h) => view.cueing.includes(h.id))); } }
}
attract(); requestAnimationFrame(frame);
window.__dts = { get again() { return again; }, get tape() { return tape; }, get game() { return game; }, get mode() { return mode; }, view, F }; // handy in the console and for tests
if (window.__tap) { const b = window.__tap; b.classList.remove('wait'); if (!b.classList.contains('fs')) b.click(); } // tapped while the game was still loading
