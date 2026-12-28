// Playable lessons. Drill is the real game with a staged scene, so everything learnt here carries over.
// Texts use {move} {throw} {switch} {jump} {high} {dive} {fake}; main.js fills in the player's own keys.
import { STALL_MAX, F, Game, planThrow, TAP } from './sim.js';

const by = (ev, type) => ev.find((e) => e.type === type);
const caught = (ev) => ev.find((e) => ['catch', 'sky', 'layoutCatch', 'goal'].includes(e.type) && e.p.team === 0);
const lost = (ev) => by(ev, 'turnover') || ev.find((e) => ['block', 'interception', 'layoutD'].includes(e.type));

// Player 3 marks you, shading to the side away from the open team-mate.
const guard = (g, force) => { g.players[3].man = g.players[0]; g.players[3].ai.force = force; };

// at: who stands where (0-2 are your team, 0 is you; 3-5 the opponents). Anyone not listed waits off the pitch.
// check returns 'win', a tip (try again) or nothing (carry on).
export const LESSONS = [
  {
    title: 'Run', button: '', text: 'Use {move} to run into the ring.', at: { 0: [-6, 3], 1: [9, 0] }, holder: 1,
    setup: (g) => { g.marker = { x: 3, z: -3, r: 1.5 }; g.n = 0; },
    check: (g) => {
      const p = g.me(), m = g.marker; if (Math.hypot(p.x - m.x, p.z - m.z) > m.r) return;
      if (g.n++) return 'win'; g.marker = { x: -3, z: 6, r: 1.5 };
    },
  },
  {
    title: 'Quick pass', button: 'throw', text: 'You can\'t run with the disc, so pass it. Point at your team-mate with {move} and tap {throw}.', at: { 0: [-5, 0], 1: [5, 4] }, holder: 0,
    check: (g, ev) => (caught(ev) ? 'win' : lost(ev) && 'Missed. Point at your team-mate first, then tap.'),
  },
  {
    title: 'Set the power', button: 'throw', text: 'Your team-mate is far away. Point at them and hold {throw}: the target moves outwards. Let go when it turns green.', at: { 0: [-9, 3], 1: [13, -3] }, holder: 0,
    check: (g, ev) => {
      if (caught(ev)) return g.last.held >= TAP ? 'win' : 'That was a quick tap. This time hold the button, then let go.';
      if (lost(ev)) return g.last.charge > 0.6 ? 'Too far. Let go on green. If you miss it, keep holding: the target comes back.' : 'Too short. Hold until the target turns green.';
    },
  },
  {
    title: 'High throw', button: 'jump', text: 'A defender is in the way. Point at your team-mate and tap {high} to throw over the top.', at: { 0: [-5, 0], 1: [7, 0], 3: [-3, 0] }, holder: 0,
    check: (g, ev) => (caught(ev) ? (g.last.kind === 'lob' ? 'win' : 'Good pass, but try the high one: {high}.') : lost(ev) && 'Point straight at your team-mate and tap {high}.'),
  },
  {
    title: 'Bend it', button: 'throw', text: 'Hold {throw}, sweep your aim round with {move} and let go while it is still turning. The disc curves that way.', at: { 0: [-6, 0], 1: [9, 2], 3: [0, 0] }, holder: 0,
    check: (g, ev) => { if (by(ev, 'throw')) return Math.abs(g.last.curve) > 0.25 ? 'win' : 'That one flew straight. Let go while your aim is still moving.'; },
  },
  {
    title: 'Fake', button: 'dive', text: 'Look to one side with {move} and press {fake}. The defender hops that way, so the other side is open: pass to your team-mate there.', at: { 0: [-5, 0], 1: [5, 6], 3: [-3.1, 0] }, holder: 0, ai: [3],
    setup: (g) => { guard(g, -0.45); g.n = 0; },
    check: (g, ev) => {
      if (by(ev, 'bite')) g.n = 1;
      if (caught(ev)) return g.n ? 'win' : 'It worked, but fake first: press {fake}, then throw.';
      if (lost(ev)) return 'Fake, turn to your team-mate, then throw while the defender is off balance.';
    },
  },
  {
    title: 'Jump', button: 'jump', speed: 0.7, text: 'A high disc is coming to you. Stay in the ring and press {jump} as it arrives.', at: { 0: [6, 0], 1: [-10, 0] }, holder: 1,
    setup: (g) => { g.marker = { x: 6, z: 0, r: 1.3 }; },
    run: (g) => { if (g.t > 1.3 && g.disc.holder) g.release(g.players[1], { ang: 0, speed: 16, vy: 4.2, curve: 0 }); },
    check: (g, ev) => {
      const c = caught(ev); if (c) return c.p.st === 'air' ? 'win' : 'Stay in the ring and jump for it.';
      if (lost(ev) || (g.disc.state === 'air' && g.disc.x > g.me().x + 4)) return 'Over your head! Jump just before the disc reaches you.';
    },
  },
  {
    title: 'Dive', button: 'dive', speed: 0.6, text: 'Now the good part. Run right with {move}. When the disc crosses just out of reach, press {dive}!', at: { 0: [-10, 2], 1: [8, 11] }, holder: 1,
    setup: (g) => { g.marker = null; g.n = 0; },
    run: (g) => { // thrown so that it always comes down a step too far away for a runner
      const p = g.me(), m = g.players[1]; if (!g.disc.holder || p.x < -6 || p.vx < 5) return;
      let th = planThrow(m, p.x + 8, p.z); for (let i = 0; i < 5; i++) th = planThrow(m, p.x + p.vx * th.time + 2.1, p.z + p.vz * th.time);
      g.release(m, th);
    },
    check: (g, ev) => {
      if (by(ev, 'layoutCatch')) return 'win'; if (by(ev, 'dive')) g.n = 1;
      if (caught(ev)) return 'Caught it standing up! Go again and dive for it.';
      if (lost(ev)) return g.n ? 'So close! Keep running at the disc and dive when it is just ahead of you.' : 'Press {dive} when the disc is just ahead of you.';
      if (g.me().x > 20) return 'Run to the right to start.';
    },
  },
  {
    title: 'Switch player', button: 'throw', text: 'The other team has the disc and you are far away. Tap {switch} to take over the team-mate closest to it.', at: { 0: [-9, 8], 1: [6, 3], 3: [9, 0] }, holder: 3,
    check: (g, ev) => { if (ev.some((e) => e.type === 'switch' && e.p.id === 1)) return 'win'; },
  },
  {
    title: 'Win it back', button: '', text: `Stay inside the ring. When the count reaches ${STALL_MAX}, the thrower loses the disc.`, at: { 0: [-6, 3], 3: [2, 0] }, holder: 3, stall: 2,
    setup: (g) => { g.marker = { x: 2, z: 0, r: 3 }; },
    live: (g) => `Count: ${Math.floor(g.stall)}`,
    check: (g, ev) => { const e = by(ev, 'turnover'); if (e) return e.team === 0 ? 'win' : 'Try that again.'; },
  },
  {
    title: 'Score!', button: 'throw', text: 'Put it together: get a pass past the defender to your team-mate in the blue end zone.', at: { 0: [16, 0], 1: [29, 5], 3: [17.9, 0] }, holder: 0, ai: [3], zone: true,
    setup: (g) => { guard(g, -0.45); },
    check: (g, ev) => (by(ev, 'goal') ? 'win' : (lost(ev) || caught(ev)) && 'Turnover. Fake, bend it or throw it high to get past the defender.'),
  },
];

export class Drill extends Game {
  constructor(human) {
    super({ size: 3, target: 5, level: 'veryeasy', humans: [human] });
    this.dir = [1, -1]; this.index = 0; this.stage();
  }
  get lesson() { return LESSONS[this.index]; }
  me() { return this.players[this.humans[0].pid]; }

  stage() {
    const L = this.lesson, h = this.humans[0];
    this.active = new Set(Object.keys(L.at).map(Number));
    this.players.forEach((p, i) => {
      const [x, z] = L.at[i] || [-15 + i * 6, -15.8], face = !L.at[i] ? Math.PI / 2 : p.team ? Math.PI : 0;
      Object.assign(p, { x, z, y: 0, vx: 0, vy: 0, vz: 0, face, aim: face, st: 'run', t: 0, human: null, charge: 0, kind: null, held: 0, swing: 0, noTouch: 0, ai: {}, man: null, pending: null, fakes: 0, fakeT: 9, throwT: 9 });
    });
    this.players[0].human = h; Object.assign(h, { pid: 0, assist: false, grip: null });
    const p = this.players[L.holder];
    Object.assign(this.disc, { state: 'held', holder: p, pull: false, dead: false, thrower: null, thrTeam: p.team, tipped: false });
    Object.assign(this, { phase: 'live', phaseT: 0, poss: p.team, stall: L.stall || 0, score: [0, 0], marker: null, t: 0, status: 'play', tip: '', last: {} });
    L.setup?.(this);
  }
  goTo(i) { this.index = Math.max(0, Math.min(LESSONS.length - 1, i)); this.stage(); this.emit('lesson'); }

  step(dt, inputs) {
    const n = this.events.length, L = this.lesson; this.t += dt;
    super.step(dt, inputs);
    if (this.status === 'play') {
      L.run?.(this);
      const r = L.check(this, this.events.slice(n));
      if (r) { this.status = r === 'win' ? 'win' : 'fail'; this.tip = r === 'win' ? '' : r; this.t = 0; this.emit('lessonEnd', { win: r === 'win' }); }
    } else if (this.status === 'win' && this.t > 2.2) {
      if (this.index === LESSONS.length - 1) { this.status = 'done'; this.emit('tutorialDone'); } else this.goTo(this.index + 1);
    } else if (this.status === 'fail' && this.t > 2) { const tip = this.tip; this.stage(); this.tip = tip; this.emit('lesson'); }
  }

  // Only the people in the scene take part.
  mates(p) { return super.mates(p).filter((q) => this.active?.has(q.id)); }
  foes(p) { return super.foes(p).filter((q) => this.active?.has(q.id)); }
  matchUp() {}
  focusHumans() {}
  aiHold() {}
  aiMove(p, cmd) {
    if (!this.active.has(p.id)) return;
    if (this.lesson.ai?.includes(p.id) || (this.disc.state === 'air' && p.team === 0)) super.aiMove(p, cmd);
    if (this.lesson.zone && p.team === 0 && p.x < F.G + 1.5 && cmd.mx < 0) cmd.mx = 0; // wait in the end zone
  }
  stepStall(dt) { if (this.lesson.stall) super.stepStall(dt); }
  release(p, th) { this.last = { held: p.held || 0, kind: p.kind, charge: p.charge, curve: th.curve }; super.release(p, th); }
}
