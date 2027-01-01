import test from 'node:test';
import assert from 'node:assert/strict';
import { Drill, LESSONS } from '../src/tutorial.js';

const DT = 1 / 60;
// Aim helper and one scripted pupil per lesson: (g, t) => input
const to = (g, q) => { const p = g.me(), a = Math.atan2(q.z - p.z, q.x - p.x); return { mx: Math.cos(a), mz: Math.sin(a) }; };
const mate = (g) => (g.me().id === 0 ? to(g, g.players[1]) : {});
const tap = (t, a) => t > a && t < a + 0.08;
const PUPIL = {
  Run: (g) => to(g, g.marker),
  'Quick pass': (g, t) => ({ ...mate(g), throw: tap(t, 0.5) }),
  'Set the power': (g, t) => ({ ...mate(g), throw: t > 0.5 && !(t > 0.8 && g.humanThrow(g.me()).lock) }),
  'High throw': (g, t) => ({ ...mate(g), jump: tap(t, 0.5) }),
  'Bend it': (g, t) => (t < 0.7 ? { mx: 1, throw: t > 0.3 } : { mz: 1, throw: t < 1 }),
  Fake: (g, t) => ({ ...(t > 0.7 ? mate(g) : { mx: 1 }), dive: tap(t, 0.4), throw: tap(t, 1.1) }),
  Jump: (g) => ({ jump: g.disc.state === 'air' && g.me().x - g.disc.x < 5 }),
  Dive: (g) => ({ mx: 1, dive: g.disc.state === 'air' && Math.hypot(g.disc.x - g.me().x, g.disc.z - g.me().z) < 4.5 }),
  'Switch player': (g, t) => ({ throw: tap(t, 0.5) }),
  'Win it back': (g) => (Math.hypot(g.me().x - 2, g.me().z) > 2.2 ? to(g, g.players[3]) : {}),
  'Score!': (g, t) => ({ ...(t > 0.7 ? mate(g) : { mx: 1 }), dive: tap(t, 0.4), throw: tap(t, 1.1) }),
};
function play(i, pupil, secs = 14) {
  const g = new Drill({ id: 'a', team: 0, slot: 0 }); g.goTo(i); g.drain();
  for (let s = 0; s < secs; s += DT) {
    const now = g.status === 'play'; g.step(DT, { a: now ? pupil(g, g.t) : {} });
    const end = g.drain().find((e) => e.type === 'lessonEnd'); if (end) return { win: end.win, tip: g.tip, g };
  }
  return { win: null, g };
}

LESSONS.forEach((L, i) => {
  test(`lesson "${L.title}" can be completed`, () => { for (let k = 0; k < 10; k++) { const r = play(i, PUPIL[L.title]); assert.equal(r.win, true, r.tip || 'nothing happened'); } });
  test(`lesson "${L.title}" is not won by standing still`, () => assert.notEqual(play(i, () => ({})).win, true));
});

test('a failed try restarts the same scene and keeps the tip', () => {
  const i = LESSONS.findIndex((l) => l.title === 'Jump'), { g, win } = play(i, () => ({})); assert.equal(win, false);
  for (let s = 0; s < 2.2; s += DT) g.step(DT, {}); assert.equal(g.status, 'play'); assert.equal(g.index, i); assert.ok(g.tip); assert.equal(g.me().id, 0);
});

test('the whole tutorial runs from the first lesson to the end', () => {
  const g = new Drill({ id: 'a', team: 0, slot: 0 }); let done = false;
  for (let i = 0; i < 60 * 240 && !done; i++) { g.step(DT, { a: g.status === 'play' ? PUPIL[g.lesson.title](g, g.t) : {} }); done = g.drain().some((e) => e.type === 'tutorialDone'); }
  assert.ok(done, `stopped at ${g.lesson.title}`);
});

test('reacting to the "Dive!" cue wins the dive lesson', () => {
  for (const lag of [0.1, 0.2, 0.3]) {
    const g = new Drill({ id: 'a', team: 0, slot: 0 }); g.goTo(LESSONS.findIndex((l) => l.title === 'Dive')); let cue = null, sent = false;
    for (let t = 0; t < 6 && g.status === 'play'; t += 1 / 60) {
      if (cue === null && g.diveCue(g.me())) cue = t; const dive = cue !== null && !sent && t > cue + lag; sent ||= dive; g.step(1 / 60, { a: { mx: 1, mz: 0, dive } });
    }
    assert.equal(g.status, 'win', `after ${lag} s`);
  }
});
