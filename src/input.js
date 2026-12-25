import { readTouch, isTouch } from './touch.js';

// Maps keyboard halves, gamepads and on-screen controls to one common shape: { mx, mz, ax, az, throw, jump, dive }.
const keys = new Set();
export const KB = {
  kb1: { name: 'Keyboard left', up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', throw: ['KeyF', 'Space'], jump: ['KeyG'], dive: ['KeyH'], label: { move: 'WASD', throw: 'F', jump: 'G', dive: 'H' } },
  kb2: { name: 'Keyboard right', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', throw: ['Comma'], jump: ['Period'], dive: ['Slash'], label: { move: 'Arrows', throw: ',', jump: '.', dive: '/' } },
};
const PAD_LABEL = { move: 'Left stick', throw: 'A', jump: 'X', dive: 'B' };
const TOUCH_LABEL = { move: 'Stick', throw: 'Throw', jump: 'Jump', dive: 'Dive' };
export const touchFirst = matchMedia('(pointer: coarse)').matches; // phones and tablets
const canTouch = touchFirst || navigator.maxTouchPoints > 0;
let sawKeys = !touchFirst; // on a tablet, offer the keyboard once one is used
const GAME = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Comma', 'Period']);
export const state = { playing: false, onKey: () => {} };

// Show what is printed on this person's keys (the "/" position is "-" on a German keyboard).
navigator.keyboard?.getLayoutMap?.().then((m) => {
  for (const k of Object.values(KB)) for (const b of ['throw', 'jump', 'dive']) { const c = m.get(k[b][0]); if (c) k.label[b] = c.toUpperCase(); }
  const w = ['up', 'left', 'down', 'right'].map((q) => m.get(KB.kb1[q])); if (w.every(Boolean)) KB.kb1.label.move = w.join('').toUpperCase();
}).catch(() => {});

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey) return;
  if (/^(Key|Arrow)/.test(e.code)) sawKeys = true;
  if (state.playing && GAME.has(e.code)) e.preventDefault();
  if (!e.repeat) { keys.add(e.code); state.onKey(e); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

export function pads() { try { return [...(navigator.getGamepads?.() || [])].filter((p) => p && p.connected); } catch { return []; } }
export const labelsFor = (id) => KB[id]?.label || (isTouch(id) ? TOUCH_LABEL : PAD_LABEL);
export const nameOf = (id) => KB[id]?.name || (isTouch(id) ? (id === 'touch1' ? 'Touch' : 'Touch 2') : null) || `Gamepad ${+id.slice(3) + 1}`;
export function devices() { return [...(touchFirst ? ['touch1', 'touch2'] : []), ...(sawKeys ? ['kb1', 'kb2'] : []), ...(canTouch && !touchFirst ? ['touch1', 'touch2'] : []), ...pads().map((p) => `pad${p.index}`)]; }

export function read(id) {
  if (isTouch(id)) return readTouch(id);
  const k = KB[id], on = (c) => keys.has(c);
  if (k) return { mx: on(k.right) - on(k.left), mz: on(k.down) - on(k.up), throw: k.throw.some(on), jump: k.jump.some(on), dive: k.dive.some(on) };
  const p = pads().find((q) => `pad${q.index}` === id); if (!p) return {};
  const b = (i) => !!p.buttons[i]?.pressed, dz = (x, y) => { const m = Math.hypot(x, y); return m < 0.22 ? [0, 0] : [x, y]; };
  let [mx, mz] = dz(p.axes[0] || 0, p.axes[1] || 0); const [ax, az] = dz(p.axes[2] || 0, p.axes[3] || 0);
  if (b(14) || b(15) || b(12) || b(13)) { mx = b(15) - b(14); mz = b(13) - b(12); }
  return { mx, mz, ax, az, throw: b(0) || b(7), jump: b(2) || b(3) || b(4), dive: b(1) || b(5), start: b(9) };
}
