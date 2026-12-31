// All sound is synthesised: no audio files. Crowd = filtered noise + a choir of shouting voices.
let ctx, out, crowdGain, noise;
export let muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC(); ctx.resume?.().catch(() => {});
  const comp = ctx.createDynamicsCompressor(); out = ctx.createGain(); out.gain.value = muted ? 0 : 0.7; out.connect(comp).connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noise.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { b = b * 0.94 + (Math.random() * 2 - 1) * 0.3; d[i] = b; }
  const src = loop(), bp = filter('bandpass', 750, 0.6); crowdGain = ctx.createGain(); crowdGain.gain.value = 0;
  src.connect(bp).connect(crowdGain).connect(out); src.start();
  prepare();
}
const loop = () => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; return s; };
const filter = (type, f, q = 1) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
function env(vol, a, h, r, t = ctx.currentTime) {
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.setValueAtTime(vol, t + a + h); g.gain.exponentialRampToValueAtTime(0.0001, t + a + h + r); g.connect(out); return g;
}
export function setMuted(m) { muted = m; if (out) out.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.05); }
export function ambience(level) { if (ctx) crowdGain.gain.setTargetAtTime(level, ctx.currentTime, 0.25); }

function hiss(vol, f0, f1, len, q = 1) {
  if (!ctx) return; const t = ctx.currentTime, s = loop(), f = filter('bandpass', f0, q); f.frequency.exponentialRampToValueAtTime(f1, t + len);
  s.connect(f).connect(env(vol, 0.01, 0, len)); s.start(t, Math.random() * 2); s.stop(t + len + 0.1);
}
function tone(type, f0, f1, vol, len, at = 0) {
  if (!ctx) return; const t = ctx.currentTime + at, o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  o.connect(env(vol, 0.008, len * 0.4, len * 0.6, t)); o.start(t); o.stop(t + len + 0.1);
}
// up = true: "yeaah!"  up = false: "ohhh..."
function voices(n, vol, len, up) {
  const t = ctx.currentTime;
  for (let i = 0; i < n; i++) {
    const o = ctx.createOscillator(), f = 170 + Math.random() * 330, st = Math.random() * 0.25, d = len * (0.6 + Math.random() * 0.5); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * (up ? 0.8 : 1.1), t + st); o.frequency.linearRampToValueAtTime(f * (up ? 1.25 : 1), t + st + 0.2); o.frequency.linearRampToValueAtTime(f * (up ? 0.95 : 0.65), t + st + d);
    const a = filter('bandpass', up ? 950 + Math.random() * 300 : 520, 2.2); o.connect(a).connect(env(vol * (0.5 + Math.random() * 0.5), 0.08, d * 0.45, d * 0.5, t + st)); o.start(t + st); o.stop(t + st + d + 0.2);
  }
}
function crowdUp(k) { // k: 0..1
  const t = ctx.currentTime, len = 1.2 + k * 2.4;
  const s = loop(), f = filter('bandpass', 1300, 0.5); s.connect(f).connect(env(0.9 * k, 0.12, len * 0.4, len * 0.7)); s.start(t, Math.random()); s.stop(t + len * 1.3);
  voices(Math.round(6 + k * 16), 0.05 + k * 0.05, len, true);
  for (let i = 0; i < 45 * k; i++) { const at = t + 0.3 + Math.random() * len, c = loop(), h = filter('bandpass', 1500 + Math.random() * 1500, 1.5); c.connect(h).connect(env(0.35, 0.002, 0.005, 0.05, at)); c.start(at, Math.random() * 2); c.stop(at + 0.1); }
  if (k > 0.8) for (let i = 0; i < 3; i++) { tone('sine', 1500, 2700, 0.06, 0.25, 0.4 + i * 0.5); tone('sine', 2700, 1700, 0.06, 0.35, 0.65 + i * 0.5); }
}
const crowdDown = (k) => voices(Math.round(12 * k), 0.09, 1.1, false);

/* ----- recordings: big sounds are mixed once in the background, then played back as a single sound ----- */

const LEVELS = [0.4, 0.6, 1], shelf = {};
function record(secs, build) {
  const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OC) return Promise.reject(new Error('no offline audio'));
  const off = new OC(1, Math.ceil(secs * 24000), 24000), live = [ctx, out];
  try { ctx = off; out = off.createGain(); out.connect(off.destination); build(); } finally { [ctx, out] = live; } // the builders above write to whichever is current
  return new Promise((ok, no) => { off.oncomplete = (e) => ok(e.renderedBuffer); off.startRendering()?.catch?.(no); });
}
async function prepare() {
  try {
    if (wantMusic) await tuneReady();
    for (const k of LEVELS) shelf[`up${k}`] = await record((1.2 + k * 2.4) * 1.3 + 0.2, () => crowdUp(k));
    for (const k of [0.5, 0.9]) shelf[`down${k}`] = await record(1.8, () => crowdDown(k));
  } catch { /* old browser: cheers are made live */ }
}
function playback(key) {
  const b = shelf[key]; if (!b) return false;
  const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = 0.95 + Math.random() * 0.1; s.connect(out); s.start(); return true;
}
const nearest = (list, k) => list.reduce((a, b) => (Math.abs(b - k) < Math.abs(a - k) ? b : a));
export function cheer(k) { if (ctx && !muted && !playback(`up${nearest(LEVELS, k)}`)) crowdUp(k); }
export function groan(k = 0.6) { if (ctx && !muted && !playback(`down${nearest([0.5, 0.9], k)}`)) crowdDown(k); }

/* ----- menu tune: eight sunny bars, plucked strings, bass, marimba and a shaker ----- */

const BEAT = 60 / 116, BARS = 8, TUNE = BEAT * 4 * BARS, hz = (n) => 440 * 2 ** ((n - 69) / 12);
let wantMusic = false, tune, tuneGain, tuneSrc;
function note(type, n, at, vol, len, cut) {
  const o = ctx.createOscillator(), g = ctx.createGain(), f = filter('lowpass', cut, 0.7); o.type = type; o.frequency.value = hz(n);
  g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(f).connect(g).connect(out); o.start(at); o.stop(at + len + 0.02);
}
function compose() {
  const C = [60, 64, 67, 72], G = [59, 62, 67, 71], Am = [57, 64, 69, 72], Fm = [57, 60, 65, 69], bars = [C, G, Am, Fm, C, G, Fm, G], bass = [36, 43, 45, 41, 36, 43, 41, 43];
  // melody: [beat, note, length] per bar
  const mel = [
    [[0, 76, 1], [1, 79, 0.5], [1.5, 76, 0.5], [2.5, 74, 0.5], [3, 72, 1]], [[0.5, 74, 0.5], [1, 74, 0.5], [1.5, 79, 1], [3, 74, 1]],
    [[0, 76, 1], [1, 81, 0.5], [1.5, 79, 0.5], [2.5, 76, 0.5], [3, 72, 1]], [[0.5, 72, 0.5], [1, 74, 0.5], [1.5, 77, 1], [3, 76, 0.5], [3.5, 74, 0.5]],
    [[0, 76, 1], [1, 79, 0.5], [1.5, 84, 1], [3, 79, 1]], [[0.5, 83, 0.5], [1, 81, 0.5], [1.5, 79, 1], [3, 74, 1]],
    [[0, 77, 0.5], [0.5, 76, 0.5], [1, 74, 0.5], [1.5, 72, 1], [3, 74, 0.5], [3.5, 76, 0.5]], [[0, 74, 1.5], [2, 67, 0.5], [2.5, 71, 0.5], [3, 74, 1]],
  ];
  bars.forEach((chord, b) => {
    const t = b * 4 * BEAT;
    for (const at of [0, 1.5, 2, 3, 3.5]) chord.forEach((n, i) => note('triangle', n, t + at * BEAT + i * 0.012, at % 1 ? 0.045 : 0.07, 0.35, 2400));
    for (const [at, up] of [[0, 0], [1.5, 0], [2, 7], [3, 0]]) note('triangle', bass[b] + up, t + at * BEAT, 0.3, 0.42, 700);
    for (const [at, n, len] of mel[b]) { note('sine', n, t + at * BEAT, 0.2, 0.25 + len * BEAT, 6000); note('sine', n + 24, t + at * BEAT, 0.035, 0.12, 9000); }
    for (let i = 0; i < 8; i++) { const at = t + i * 0.5 * BEAT, s = loop(), g = ctx.createGain(); g.gain.setValueAtTime(i % 2 ? 0.09 : 0.045, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.06); s.connect(filter('highpass', 5200)).connect(g).connect(out); s.start(at, (i * 0.31) % 2); s.stop(at + 0.08); }
  });
}
async function tuneReady() {
  if (tune) return; const tail = 1, raw = await record(TUNE + tail, compose), all = raw.getChannelData(0), n = Math.round(TUNE * raw.sampleRate);
  const b = ctx.createBuffer(1, n, raw.sampleRate), d = b.getChannelData(0); d.set(all.subarray(0, n));
  for (let i = n; i < all.length; i++) d[i - n] += all[i]; // what rings on at the end belongs to the next round
  tune = b; if (wantMusic) startTune();
}
function startTune() {
  if (!tuneGain) { tuneGain = ctx.createGain(); tuneGain.gain.value = 0; tuneGain.connect(out); }
  if (!tuneSrc) { tuneSrc = ctx.createBufferSource(); tuneSrc.buffer = tune; tuneSrc.loop = true; tuneSrc.connect(tuneGain); tuneSrc.start(); }
  tuneGain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.25);
}
export function music(on) {
  wantMusic = on; if (!ctx) return;
  if (on) { if (tune) startTune(); else tuneReady().catch(() => {}); return; }
  if (tuneSrc) { const s = tuneSrc; tuneSrc = null; tuneGain.gain.setTargetAtTime(0, ctx.currentTime, 0.12); s.stop(ctx.currentTime + 0.8); }
}
export function hush(on) { if (ctx) (on ? ctx.suspend() : ctx.resume()).catch?.(() => {}); }

export const sfx = {
  throw: (v) => hiss(0.5, 700 + v * 30, 2600, 0.3, 1.5), catch: () => { tone('triangle', 260, 120, 0.4, 0.09); hiss(0.5, 1800, 700, 0.08); },
  fake: () => hiss(0.3, 500, 1500, 0.16, 1.5),
  block: () => { tone('square', 200, 70, 0.22, 0.12); hiss(0.8, 1200, 300, 0.15); }, jump: () => tone('sine', 220, 420, 0.12, 0.14), dive: () => hiss(0.4, 400, 1500, 0.35),
  thud: () => { tone('sine', 120, 42, 0.7, 0.2); hiss(0.5, 500, 150, 0.4); }, tick: (last) => tone('square', last ? 950 : 620, last ? 900 : 600, last ? 0.09 : 0.035, last ? 0.12 : 0.07),
  whistle: () => { for (const a of [0, 0.2]) { tone('sine', 2350, 2420, 0.13, a ? 0.4 : 0.13, a); tone('sine', 2480, 2540, 0.09, a ? 0.4 : 0.13, a); } },
  horn: () => { for (const f of [233, 294, 349]) tone('sawtooth', f, f * 0.99, 0.12, 1.1); }, ui: () => tone('triangle', 520, 700, 0.18, 0.07),
};
