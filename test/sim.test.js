import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, F, GROUND, planThrow } from '../src/sim.js';

const DT = 1 / 60;
const A = { id: 'a', team: 0, slot: 0 }, B = { id: 'b', team: 1, slot: 1 };
// A live game with everybody parked far away, player 0 (team 0, attacking +x) holding the disc.
function scene(humans = []) {
  const g = new Game({ size: 3, target: 3, humans });
  g.dir = [1, -1]; g.phase = 'live'; g.poss = 0;
  g.players.forEach((p, i) => Object.assign(p, { x: -30 + i, z: i % 2 ? 13 : -13, vx: 0, vz: 0 }));
  Object.assign(g.players[0], { x: 0, z: 0 });
  Object.assign(g.disc, { state: 'held', holder: g.players[0], pull: false, thrTeam: 0 });
  g.aiMove = g.aiHold = () => {}; // rules only
  g.drain(); return g;
}
function run(g, secs, inputs, until) {
  const ev = [];
  for (let t = 0; t < secs; t += DT) { g.step(DT, typeof inputs === 'function' ? inputs(t) : inputs); ev.push(...g.drain()); if (until && ev.some((e) => e.type === until)) break; }
  return ev;
}
const has = (ev, type, f = () => true) => ev.some((e) => e.type === type && f(e));

test('a completed pass keeps possession', () => {
  const g = scene(); Object.assign(g.players[1], { x: 12, z: 0 });
  g.release(g.players[0], planThrow(g.players[0], 12, 0));
  assert.ok(has(run(g, 4, {}, 'catch'), 'catch'));
  assert.equal(g.disc.holder, g.players[1]); assert.equal(g.poss, 0); assert.equal(g.stats[0].passes, 1);
});

test('a dropped disc is a turnover', () => {
  const g = scene(); g.release(g.players[0], planThrow(g.players[0], 12, 0));
  assert.ok(has(run(g, 5, {}), 'turnover', (e) => e.reason === 'down' && e.team === 1));
});

test('a disc landing out goes to the other team, on the line where it left', () => {
  const g = scene(); g.release(g.players[0], planThrow(g.players[0], 0, 24));
  assert.ok(has(run(g, 6, {}), 'turnover', (e) => e.reason === 'out' && e.team === 1));
  assert.ok(Math.abs(g.disc.z) < F.W && g.disc.z > F.W - 1);
});

test('a catch that lands out of bounds does not count', () => {
  const g = scene(); Object.assign(g.players[1], { x: 0, z: F.W + 0.4 });
  g.release(g.players[0], planThrow(g.players[0], 0, F.W + 0.4));
  assert.ok(has(run(g, 5, {}), 'turnover', (e) => e.reason === 'out')); assert.equal(g.poss, 1);
});

test('catching in the end zone scores, then teams swap ends and the scorers pull', () => {
  const g = scene(); Object.assign(g.players[1], { x: F.G + 4, z: 0 });
  g.release(g.players[0], planThrow(g.players[0], F.G + 4, 0));
  assert.ok(has(run(g, 5, {}, 'goal'), 'goal', (e) => e.team === 0 && !e.callahan));
  assert.deepEqual(g.score, [1, 0]);
  run(g, 5, {}, 'pullSetup'); assert.equal(g.phase, 'pull'); assert.equal(g.pullTeam, 0); assert.deepEqual(g.dir, [-1, 1]);
});

test('intercepting in the end zone you attack is a Callahan goal', () => {
  const g = scene(); g.players[0].x = -14; Object.assign(g.players[4], { x: -F.G - 3, z: 0 }); g.players[1].x = 10; g.players[2].x = 12;
  g.release(g.players[0], planThrow(g.players[0], -F.G - 3, 0)); g.disc.vy = 1;
  const real = g.reach.bind(g); g.reach = (p) => { const q = real(p); return q === null ? null : q * 0.1; }; // clean catch
  assert.ok(has(run(g, 4, {}, 'goal'), 'goal', (e) => e.callahan && e.team === 1));
});

test('stall count runs out after seven seconds, and only while exactly one defender marks', () => {
  const g = scene(); run(g, 3, {}); assert.equal(g.stall, 0);
  Object.assign(g.players[3], { x: 2, z: 0 }); Object.assign(g.players[4], { x: -2, z: 0 });
  run(g, 3, {}); assert.equal(g.stall, 0, 'double team');
  g.players[4].x = -20;
  assert.ok(has(run(g, 7.2, {}), 'turnover', (e) => e.reason === 'stall' && e.team === 1));
});

test('you cannot run with the disc', () => {
  const g = scene([{ id: 'a', team: 0, slot: 0 }]);
  run(g, 2, { a: { mx: 1, mz: 0 } }); assert.ok(Math.hypot(g.players[0].x, g.players[0].z) < 0.05);
});

test('running momentum cannot carry a catch over the goal line', () => {
  const g = scene(); Object.assign(g.players[0], { x: F.G - 0.5, vx: 7.4 });
  run(g, 1, {}); assert.ok(g.players[0].x <= F.G); assert.deepEqual(g.score, [0, 0]);
});

test('a dive reaches a disc that running does not, and is announced as a layout', () => {
  const go = (dive) => {
    const g = scene([{ id: 'a', team: 0, slot: 0 }]); const me = g.players[0], th = g.players[1];
    Object.assign(me, { x: 0, z: 0, vx: 7.4, face: 0 }); Object.assign(th, { x: -30, z: 0 });
    Object.assign(g.disc, { state: 'air', holder: null, thrower: th, thrTeam: 0, age: 1, x: 6.6, y: 1.45, z: 0, vx: 0, vz: 0, vy: 0, curve: 0, lastIn: { x: 0, z: 0 } });
    g.newPath(); let first = true;
    return run(g, 1.5, () => { const i = { a: { mx: 1, mz: 0, dive: dive && !first } }; first = false; return i; });
  };
  assert.ok(has(go(true), 'layoutCatch')); const ev = go(false); assert.ok(!has(ev, 'layoutCatch') && !has(ev, 'catch'));
});

test('tapping throw passes to a team-mate and hands you the receiver', () => {
  const g = scene([{ id: 'a', team: 0, slot: 0 }]); Object.assign(g.players[1], { x: 12, z: 0 });
  run(g, 0.1, { a: { mx: 1 } }); run(g, 0.05, { a: { mx: 1, throw: true } });
  assert.ok(has(run(g, 0.1, { a: {} }), 'throw')); assert.equal(g.players[1].human?.id, 'a'); assert.equal(g.players[0].human, null);
});

test('on very easy a quick pass gets past the defender in front of you', () => {
  const g = scene([A]); g.level = 'veryeasy'; Object.assign(g.players[1], { x: 12, z: 0 }); Object.assign(g.players[3], { x: 1.9, z: 0 });
  run(g, 0.1, { a: { mx: 1 } }); run(g, 0.05, { a: { mx: 1, throw: true } });
  const ev = run(g, 3, { a: {} }, 'catch'); assert.ok(has(ev, 'catch') && !has(ev, 'block'));
});

test('a fake keeps the disc, fools the computer defender and leaves humans alone', () => {
  const go = (humans) => {
    const g = scene(humans); g.level = 'veryeasy'; delete g.aiMove; Object.assign(g.players[3], { x: 2, z: 0 }); g.players[0].aim = 0;
    const ev = run(g, 0.05, { a: { dive: true } }); ev.push(...run(g, 0.4, { a: {} }));
    assert.equal(g.disc.holder, g.players[0]); assert.ok(has(ev, 'fake')); return [has(ev, 'bite'), g.players[3].y > 0];
  };
  assert.deepEqual(go([A]), [true, true]); assert.deepEqual(go([A, B]), [false, false]);
});

test('holding your aim after a throw does not send the receiver away', () => {
  const g = scene([A]); delete g.aiMove; Object.assign(g.players[1], { x: 12, z: 0 });
  run(g, 0.1, { a: { mx: 1 } }); run(g, 0.05, { a: { mx: 1, throw: true } });
  assert.ok(has(run(g, 3, { a: { mx: 1 } }, 'catch'), 'catch'));
});

test('a high throw clears a defender standing right in front', () => {
  for (const level of ['veryeasy', 'normal', 'hard']) {
    const g = scene([A]); g.level = level; Object.assign(g.players[1], { x: 12, z: 0 }); Object.assign(g.players[3], { x: 1.9, z: 0 });
    run(g, 0.1, { a: { mx: 1 } }); run(g, 0.05, { a: { mx: 1, jump: true } });
    const ev = run(g, 4, { a: {} }, 'catch'); assert.ok(has(ev, 'catch') && !has(ev, 'block'), level);
  }
});

test('holding the throw gives a generous moment to let go, and any of it delivers the pass', () => {
  const at = (secs) => {
    const g = scene([A]); Object.assign(g.players[1], { x: 18, z: 0 }); g.players[0].aim = 0;
    run(g, secs, { a: { throw: true } }); const lock = g.humanThrow(g.players[0]).lock;
    return [lock, has(run(g, 4, { a: {} }, 'catch'), 'catch')];
  };
  const good = []; for (let s = 0.3; s < 2.4; s += 0.05) { const [lock, ok] = at(s); if (lock) { assert.ok(ok, `locked but missed at ${s.toFixed(2)} s`); good.push(s); } }
  assert.ok(good.length * 0.05 > 0.7, `window only ${(good.length * 0.05).toFixed(2)} s`);
});

test('good marking by a person makes a bot hold the disc much longer', () => {
  const held = (dist) => {
    let sum = 0;
    for (let k = 0; k < 120; k++) {
      const g = new Game({ level: 'easy', humans: [B] }); g.dir = [1, -1]; g.phase = 'live'; g.poss = 0; g.disc.pull = false;
      g.players.forEach((p, i) => Object.assign(p, { x: [0, 9, -7, 1.6, 10, -8][i], z: [0, 6, -5, 0, 5, -4][i], human: null, ai: {} }));
      const h = g.humans[0], me = g.players[3]; h.pid = 3; me.human = h; Object.assign(g.disc, { holder: g.players[0], thrTeam: 0 }); g.drain();
      let t = 0; for (; t < 11; t += DT) { const p = g.players[0]; if (g.disc.holder !== p) break; if (dist) Object.assign(me, { x: p.x + Math.cos(p.aim) * dist, z: p.z + Math.sin(p.aim) * dist, vx: 0, vz: 0 }); else me.x = 25; g.step(DT, { b: {} }); }
      sum += t;
    }
    return sum / 120;
  };
  const marked = held(1.6), alone = held(0); assert.ok(marked > alone * 1.8, `marked ${marked.toFixed(1)} s, alone ${alone.toFixed(1)} s`);
});

test('team-mates take turns: fake one way, then sprint the other, while one stays near', () => {
  for (const size of [3, 4, 5]) {
    const g = new Game({ size }); let runs = 0, turned = 0, near = 0, held = 0, n = 0, busy = 0, who = null, since = 0; const seen = new Map();
    for (let i = 0; i < 60 * 600; i++) {
      g.step(DT); g.drain(); const f = g.plan, h = g.disc.holder; if (g.phase !== 'live' || !h || !f || f.team !== h.team || f.at !== g.time) { seen.clear(); continue; }
      n++; busy += f.stack.filter((p) => f.runs.has(p)).length;
      if (h !== who) { who = h; since = g.time; }
      if (g.time - since > 2) { held++; if (g.mates(h).some((m) => Math.hypot(m.x - h.x, m.z - h.z) < 13)) near++; } // they need a moment to run up after a catch
      for (const [p, r] of f.runs) {
        const v = p.vx * (r.x - p.x) + p.vz * (r.z - p.z);
        if (g.time < r.go && r.go - g.time < 0.05 && v < 0) seen.set(p, r);
        if (g.time > r.go + 0.3 && seen.get(p) === r) { runs++; if (v > 0) turned++; seen.delete(p); }
      }
    }
    assert.ok(runs > 5, `${size}: ${runs} fakes`); assert.ok(turned / runs > 0.85, `${size}: ${turned}/${runs} turned`);
    assert.ok(near / held > 0.9, `${size}: near ${near / held}`); assert.ok(busy / n < 2.2, `${size}: ${busy / n} at once`);
  }
});

test('a pass to a team-mate in the middle of a fake goes where they will really run', () => {
  const g = scene([A]), m = g.players[1]; Object.assign(m, { x: 10, z: 0, vx: 0, vz: -5 });
  g.plan = { team: 0, runs: new Map([[m, { x: 10, z: 9, go: g.time + 0.1, end: g.time + 3 }]]) };
  assert.ok(g.lead(g.players[0], m, 'flat').tz > 0);
});

test('the pitch grows with the team size and a full pull crosses it', () => {
  let last = 0;
  for (const size of [3, 4, 5]) {
    const g = new Game({ size, humans: [A] }); assert.ok(F.L > last); last = F.L; if (g.pullTeam !== 0) { g.setupPull(0); } g.drain();
    const p = g.disc.holder; p.aim = p.face; p.charge = 1; assert.ok(g.humanThrow(p, true).dist > F.G * 2);
    for (const q of g.players) assert.ok(g.inBounds(q.x, q.z));
  }
  new Game();
});

test('a fooled defender hops to the side you look at and opens the other one', () => {
  for (const side of [1, -1]) for (const lean of [0, 0.5, 0.75]) { // even if they already lean the way you look
    const g = scene([A]); g.dir = [1, -1]; g.level = 'veryeasy'; delete g.aiMove; const p = g.players[0], q = g.players[3];
    Object.assign(q, { x: 2 * Math.cos(lean), z: side * 2 * Math.sin(lean) }); p.aim = side * 0.6; q.man = p; g.fake(p); let up = 0;
    run(g, 0.8, () => { up = Math.max(up, q.y); return {}; });
    assert.ok(up > 0.3, 'leaves the ground'); assert.ok(q.z * side > 1.2, `ended at ${q.z.toFixed(1)}`);
  }
});

test('one clear rule for reach: close is caught, the edge is a tip, outside is past, for both teams', () => {
  const pass = (team, off) => {
    const g = scene([B]), p = g.players[team ? 3 : 1]; Object.assign(p, { x: 10, z: off, face: Math.PI });
    g.release(g.players[0], planThrow(g.players[0], 20, 0)); const ev = run(g, 1.1, { b: {} });
    return ['interception', 'catch', 'block'].find((k) => has(ev, k, (e) => e.p === p)) || 'past';
  };
  assert.deepEqual([0, 0.5, 0.8, 1.1].map((o) => pass(1, o)), ['interception', 'interception', 'block', 'past']);
  assert.deepEqual([0, 0.5, 0.8, 1.1].map((o) => pass(0, o)), ['catch', 'catch', 'catch', 'past']);
});

test('the dive cue can be trusted: react to it and you catch the disc, even a touch early', () => {
  let n = 0, ok = 0;
  for (let k = 0; k < 60; k++) {
    const g = scene([A]), [a, b] = g.players, h = g.humans[0], off = (k % 5) * 0.5 - 1, far = 1.6 + (k % 7) * 0.15;
    a.human = null; a.x = -10; b.human = h; h.pid = 1; Object.assign(b, { x: 0, z: 5, vx: 7 });
    let th = planThrow(a, 8, 5); for (let i = 0; i < 5; i++) th = planThrow(a, 7.4 * th.time + far, 5 + off);
    g.release(a, th); h.assist = false; let cue = null, got = false, went = false;
    for (let t = 0; t < 4.5 && !got; t += DT) {
      if (cue === null && g.diveCue(b)) cue = t;
      const dive = cue !== null && t > cue + 0.2 && !went; went ||= dive; g.step(DT, { a: { mx: 1, dive } }); got = has(g.drain(), 'layoutCatch');
    }
    if (went) { n++; ok += got; }
  }
  assert.ok(n > 30, `${n} dives`); assert.ok(ok / n > 0.9, `${ok} of ${n} caught`);
});

test('the match remembers who did what and the longest pass', () => {
  const g = scene(); Object.assign(g.players[1], { x: F.G + 4, z: 0 }); g.release(g.players[0], planThrow(g.players[0], F.G + 4, 0)); run(g, 5, {}, 'goal');
  assert.equal(g.players[1].did.goals, 1); assert.equal(g.players[0].did.assists, 1); assert.ok(g.far.m > F.G && g.far.p === g.players[0]); assert.equal(g.best().team, 0);
});

test('open team-mates are pointed out on the easier levels only', () => {
  for (const [level, n] of [['veryeasy', 1], ['easy', 1], ['normal', 0], ['hard', 0]]) {
    const g = scene([A]); g.level = level; Object.assign(g.players[1], { x: 10, z: 0 }); Object.assign(g.players[2], { x: 0, z: 10 }); Object.assign(g.players[3], { x: 0, z: 5 });
    run(g, 0.3, { a: {} }); assert.equal(g.open.size, n, level); if (n) assert.ok(g.open.has(g.players[1]));
  }
});

test('the best dive can be shown again', async () => {
  const { Replay } = await import('../src/replay.js'), g = new Game({ size: 3, target: 99 }), r = new Replay();
  for (let i = 0; !r.best && i < 60 * 900; i++) { g.step(DT); for (const e of g.drain()) r.event(e, g); r.record(g); }
  const s = r.ghost(g); let t = 0, dived = false; while (s.play(DT)) { t += DT; dived ||= s.star.st === 'dive'; assert.ok(s.players.every((p) => Number.isFinite(p.x + p.face))); }
  assert.ok(dived); assert.ok(t > 2.5 && t < 8, `${t} s`);
});

test('the ground changes how it plays: wet skids and slips, sand is slow with short dives', () => {
  const on = (ground) => {
    const g = scene([A]); g.ground = ground; g.on = GROUND[ground]; const a = g.players[0]; g.disc.holder = g.players[1]; Object.assign(a, { x: 0, z: 0 });
    run(g, 1.5, { a: { mx: 1 } }); const fast = a.vx, x = a.x; run(g, 1.2, { a: {} }); const skid = a.x - x;
    run(g, 1.5, { a: { mx: -1 } }); let y = 0; g.step(DT, { a: { mx: -1, jump: true } }); for (let i = 0; i < 60; i++) { g.step(DT, { a: {} }); y = Math.max(y, a.y); }
    run(g, 1, { a: {} }); const x1 = a.x; g.step(DT, { a: { dive: true } }); let t = 0; for (; a.st !== 'run' && t < 4; t += DT) g.step(DT, { a: {} });
    return { fast, skid, y, slid: Math.abs(a.x - x1), t };
  };
  const g = on('grass'), w = on('wet'), s = on('sand');
  assert.ok(w.skid > g.skid * 1.4 && w.slid > g.slid * 1.15, JSON.stringify([g, w])); assert.ok(Math.abs(w.fast - g.fast) < 0.1);
  assert.ok(s.fast < g.fast * 0.95 && s.y < g.y * 0.8 && s.slid < g.slid * 0.85 && s.t < g.t, JSON.stringify([g, s]));
});

test('only a fingertip catch can slip, and only in the rain', () => {
  const slips = (ground, off) => { let n = 0; for (let k = 0; k < 60; k++) {
    const g = scene(); g.on = GROUND[ground]; Object.assign(g.players[1], { x: 10, z: off, face: Math.PI }); g.release(g.players[0], planThrow(g.players[0], 20, 0)); n += has(run(g, 1.2, {}), 'slip');
  } return n; };
  assert.equal(slips('grass', 0.8), 0); assert.equal(slips('wet', 0.2), 0); const n = slips('wet', 0.8); assert.ok(n > 8 && n < 36, `${n} of 60`);
});

test('missing the moment is fine: the power comes back down and turns green again', () => {
  const g = scene([A]); Object.assign(g.players[1], { x: 14, z: 0 }); g.players[0].aim = 0; const seen = []; let top = 0;
  run(g, 7, () => { const p = g.players[0]; top = Math.max(top, p.charge); const l = p.kind && g.humanThrow(p).lock; if (seen.at(-1) !== !!l) seen.push(!!l); return { a: { throw: true } }; });
  assert.equal(top, 1); assert.ok(seen.filter(Boolean).length >= 2, String(seen));
  run(g, 5, (() => { let done = false; return () => { done ||= g.players[0].kind && g.humanThrow(g.players[0]).lock; return { a: { throw: !done } }; }; })()); assert.equal(g.stats[0].passes, 1);
});

test('aiming is steady when the target is far away', () => {
  const nudge = (secs) => { const g = scene([A]); const p = g.players[0]; p.aim = 0; run(g, secs, { a: { throw: true } }); const from = p.aim; run(g, 0.1, { a: { mz: 1, throw: true } }); return p.aim - from; };
  assert.ok(nudge(1.7) < 0.1, `moved ${nudge(1.7)}`); assert.ok(nudge(0.25) > nudge(1.7));
});

test('releasing while turning bends the disc', () => {
  const g = scene([{ id: 'a', team: 0, slot: 0 }]); g.players[0].aim = 0;
  run(g, 0.3, { a: { mx: 1, throw: true } }); run(g, 0.3, { a: { mz: 1, throw: true } }); run(g, 0.03, { a: { mz: 1 } });
  assert.equal(g.disc.state, 'air'); assert.ok(g.disc.curve > 0.3);
});

test('a layout scores if the hands come down in the end zone', () => {
  const g = scene(), p = g.players[0];
  Object.assign(p, { x: F.G - 0.6, face: 0, st: 'slide' }); g.judge(p); assert.deepEqual(g.score, [1, 0]);
});

for (const [name, humans] of [['computer only', []], ['two button-mashers', [A, B]], ['two humans on one team', [A, { ...B, team: 0 }]]])
  test(`twenty minutes of play never breaks or hangs: ${name}`, () => {
    const g = new Game({ size: 3, target: 999, humans }), inp = {}; let since = 0, was = '';
    for (let i = 0; i < 60 * 1200; i++) {
      if (i % 20 === 0) for (const h of humans) inp[h.id] = { mx: Math.random() * 2 - 1, mz: Math.random() * 2 - 1, throw: Math.random() < 0.4, jump: Math.random() < 0.1, dive: Math.random() < 0.08 };
      g.step(DT, inp); g.drain();
      const d = g.disc, now = [g.phase, d.state, d.holder?.id, d.flight].join();
      if (now !== was) { was = now; since = i; }
      assert.ok(i - since < 60 * 40, `nothing happened for 40 s: ${now}`);
      assert.ok([d.x, d.y, d.z, ...g.players.flatMap((p) => [p.x, p.y, p.z])].every(Number.isFinite));
      for (const h of g.humans) assert.equal(g.players[h.pid].human, h);
      assert.equal(d.state === 'held', !!d.holder);
    }
  });

test('very easy: strong team-mates and weak opponents, but level when humans face each other', () => {
  const skills = (humans) => { const g = new Game({ level: 'veryeasy', humans }); return [g.skill(g.players[1]), g.skill(g.players[4])]; };
  const [mate, foe] = skills([A]); assert.ok(mate.speed > foe.speed && mate.grab > foe.grab && mate.err < foe.err);
  const [a, b] = skills([A, B]); assert.equal(a, b);
});

test('a computer match reaches the target score and ends', () => {
  const g = new Game({ size: 3, target: 3 }); for (let i = 0; g.phase !== 'over' && i < 60 * 1800; i++) g.step(DT);
  assert.equal(g.phase, 'over'); assert.equal(Math.max(...g.score), 3);
});
