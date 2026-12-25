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
export function cheer(k) { // k: 0..1
  if (!ctx || muted) return; const t = ctx.currentTime, len = 1.2 + k * 2.4;
  const s = loop(), f = filter('bandpass', 1300, 0.5); s.connect(f).connect(env(0.9 * k, 0.12, len * 0.4, len * 0.7)); s.start(t, Math.random()); s.stop(t + len * 1.3);
  voices(Math.round(6 + k * 16), 0.05 + k * 0.05, len, true);
  for (let i = 0; i < 45 * k; i++) { const at = t + 0.3 + Math.random() * len, c = loop(), h = filter('bandpass', 1500 + Math.random() * 1500, 1.5); c.connect(h).connect(env(0.35, 0.002, 0.005, 0.05, at)); c.start(at, Math.random() * 2); c.stop(at + 0.1); }
  if (k > 0.8) for (let i = 0; i < 3; i++) { tone('sine', 1500, 2700, 0.06, 0.25, 0.4 + i * 0.5); tone('sine', 2700, 1700, 0.06, 0.35, 0.65 + i * 0.5); }
}
export function groan(k = 0.6) { if (ctx && !muted) voices(Math.round(12 * k), 0.09, 1.1, false); }
export const sfx = {
  throw: (v) => hiss(0.5, 700 + v * 30, 2600, 0.3, 1.5), catch: () => { tone('triangle', 260, 120, 0.4, 0.09); hiss(0.5, 1800, 700, 0.08); },
  fake: () => hiss(0.3, 500, 1500, 0.16, 1.5),
  block: () => { tone('square', 200, 70, 0.22, 0.12); hiss(0.8, 1200, 300, 0.15); }, jump: () => tone('sine', 220, 420, 0.12, 0.14), dive: () => hiss(0.4, 400, 1500, 0.35),
  thud: () => { tone('sine', 120, 42, 0.7, 0.2); hiss(0.5, 500, 150, 0.4); }, tick: (n) => tone('square', n > 7 ? 950 : 620, n > 7 ? 900 : 600, n > 7 ? 0.09 : 0.035, 0.07),
  whistle: () => { for (const a of [0, 0.2]) { tone('sine', 2350, 2420, 0.13, a ? 0.4 : 0.13, a); tone('sine', 2480, 2540, 0.09, a ? 0.4 : 0.13, a); } },
  horn: () => { for (const f of [233, 294, 349]) tone('sawtooth', f, f * 0.99, 0.12, 1.1); }, ui: () => tone('triangle', 520, 700, 0.18, 0.07),
};
