// Pure game simulation: rules, disc flight, movement and AI. No DOM, no Three.js,
// so it can run headless in Node (see test/). Units are metres and seconds.
// x runs along the pitch, z across it (+z is towards the camera), y is up.
// An angle a means the direction (cos a, sin a) in (x, z).

// The pitch grows with the team size: half length, goal line, half width, brick distance (m).
export const FIELDS = { 3: { L: 36, G: 25, W: 15, BRICK: 11 }, 4: { L: 40, G: 28, W: 16.5, BRICK: 12 }, 5: { L: 45, G: 32, W: 18, BRICK: 13 } };
export const F = { ...FIELDS[3] }; // the pitch in use, set by the running game
const GRAV = 9.8, RUN = 7.4, ACC = 24, BODY_G = 15;
const REACT = 0.12; // nobody on defence reacts faster than this (s)
// How far everybody reaches (m), attack and defence alike. The ring under your player shows it.
// What you play on. grip: how fast you stop and turn, speed and jump: share of normal,
// slide: braking after a dive, up: seconds to get back up, slip: chance that a fingertip catch slips away.
export const GROUND = {
  grass: { grip: 1, speed: 1, jump: 1, slide: 17, up: 0.42, slip: 0 },
  wet: { grip: 0.6, speed: 1, jump: 1, slide: 10.5, up: 0.42, slip: 0.35 },
  sand: { grip: 0.9, speed: 0.92, jump: 0.86, slide: 48, up: 0.25, slip: 0 },
};
const DIVE_EARLY = 0.35;
export const REACH = { run: 0.95, air: 1.05, dive: 1.15, ahead: 1.05 };
export const STALL_MAX = 7, MARK_R = 3;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = Math.hypot;
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
export const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// err: aim error, react: seconds before throwing, lag: how late they follow their opponent,
// nerve: how calm they stay while a person marks them (0 to 1),
// freeze: how often they find no pass at all for as long as that person stays on them,
// bite: how often a fake fools them, grab: extra reach on defence (m), rash: how badly they misjudge whether a pass is safe (m).
export const LEVELS = {
  veryeasy: { nerve: 0, freeze: 0.38, bite: 1, err: 0.12, react: 1.5, speed: 0.76, dive: 0.1, lag: 0.55, rash: 2.2, grab: -0.25, mark: 2.7 },
  // the people on your side when you play on very easy
  helper: { bite: 0.3, err: 0.015, react: 0.4, speed: 1.06, dive: 1, lag: 0, grab: 0.35 },
  // on easy and normal
  buddy: { nerve: 0.5, freeze: 0.2, bite: 0.5, err: 0.03, react: 0.5, speed: 1.01, dive: 0.9, lag: 0.04, grab: 0.15 },
  // on hard, and matches between computers
  mate: { nerve: 0.5, freeze: 0.25, bite: 0.65, err: 0.04, react: 0.6, speed: 0.95, dive: 0.7, lag: 0.08 },
  easy: { nerve: 0.15, freeze: 0.34, bite: 0.95, err: 0.11, react: 1.3, speed: 0.78, dive: 0.2, lag: 0.47, rash: 1.8, grab: -0.2, mark: 2.3 },
  normal: { nerve: 0.2, freeze: 0.32, bite: 0.9, err: 0.1, react: 1.2, speed: 0.8, dive: 0.28, lag: 0.43, rash: 1.7, grab: -0.15, mark: 2.2 },
  hard: { nerve: 0.75, freeze: 0.15, bite: 0.55, err: 0.02, react: 0.35, speed: 1, dive: 0.9, lag: 0.08 },
};

/* ---------- disc flight ---------- */

// Fast discs float, slow discs sink. curve in [-1, 1] bends the path.
export function flyStep(d, dt) {
  const vh = hyp(d.vx, d.vz);
  const lift = GRAV * Math.min(1.05, Math.pow(vh / 12, 1.4));
  d.vy += (lift - GRAV - 2.4 * d.vy) * dt;
  const k = Math.max(0, 1 - 0.02 * vh * dt);
  const w = d.curve * 0.95 * dt, c = Math.cos(w), s = Math.sin(w);
  const vx = d.vx * k, vz = d.vz * k;
  d.vx = vx * c - vz * s;
  d.vz = vx * s + vz * c;
  d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
}

const RELEASE_Y = 1.3, RELEASE_R = 0.8;
export const KINDS = {
  flat: { vy: 1.2, min: 9, max: 27 },
  lob: { vy: 8.5, y: 2, min: 7, max: 22 },
  pull: { vy: 5, min: 18, max: 34 },
};

export function pathOf(d, t0 = 0, step = 0.05) {
  const q = { ...d }, out = [];
  for (let t = t0; out.length < 160; t += step) {
    out.push({ x: q.x, y: q.y, z: q.z, t });
    if (q.y <= 0.05) break;
    flyStep(q, step / 2); flyStep(q, step / 2);
  }
  return out;
}

function launch(from, { ang, speed, vy, curve, kind }) { // the high throw leaves from overhead
  return {
    x: from.x + Math.cos(ang) * RELEASE_R, y: KINDS[kind]?.y || RELEASE_Y, z: from.z + Math.sin(ang) * RELEASE_R,
    vx: Math.cos(ang) * speed, vy, vz: Math.sin(ang) * speed, curve,
  };
}

const O = { x: 0, z: 0 };
// For each throw kind: speed -> distance at which the disc has come down to chest height.
const TABLE = {};
for (const [k, K] of Object.entries(KINDS)) {
  TABLE[k] = [];
  for (let s = K.min; s <= K.max; s += 0.5) {
    const p = pathOf(launch(O, { ang: 0, speed: s, vy: K.vy, curve: 0, kind: k }));
    const hit = p.find((q) => q.t > 0.15 && q.y < 1.15) || p[p.length - 1];
    TABLE[k].push({ s, range: hit.x });
  }
}
// Speed that brings the disc down to chest height after this distance.
function speedFor(kind, range) {
  const T = TABLE[kind], i = T.findIndex((r) => r.range >= range); if (i < 0) return T.at(-1).s; if (!i) return T[0].s;
  const a = T[i - 1], b = T[i]; return a.s + ((b.s - a.s) * (range - a.range)) / (b.range - a.range || 1);
}
// Holding the throw button: from near to far (m) in secs. TAP is the longest press that still counts as a tap.
export const HOLD = { flat: { near: 5, far: 38, secs: 1.6 }, lob: { near: 5, far: 32, secs: 1.5 } };
// A full pull always reaches just past the far end.
const holdOf = (kind) => (kind === 'pull' ? { near: F.G + 8, far: Math.min(76, F.G + F.L + 6), secs: 1.6 } : HOLD[kind]);
export const TAP = 0.2;
const LOCK = 3.5; // how far off (m) the power may be and still reach the team-mate
export const maxRange = (kind) => TABLE[kind].at(-1).range;

// Work out the throw that puts the disc at (tx, tz).
const FLIGHTS = new Map();
export function planThrow(from, tx, tz, kind = 'flat', curve = 0) {
  const d = hyp(tx - from.x, tz - from.z), want = kind === 'flat' ? d + 2 : d;
  const speed = (TABLE[kind].find((r) => r.range >= want) || TABLE[kind].at(-1)).s;
  const vy = KINDS[kind].vy;
  // the flight only depends on these, so each one is worked out once
  const key = `${kind}${speed}${curve}`; let p = FLIGHTS.get(key);
  if (!p) { if (FLIGHTS.size > 600) FLIGHTS.clear(); FLIGHTS.set(key, (p = pathOf(launch(O, { ang: 0, speed, vy, curve, kind })))); }
  const at = p.find((q) => hyp(q.x, q.z) >= d) || p[p.length - 1];
  const ang = Math.atan2(tz - from.z, tx - from.x) - Math.atan2(at.z, at.x);
  return { ang, speed, vy, curve, kind, time: at.t };
}

/* ---------- game ---------- */

export class Game {
  // humans: [{ id, team }]
  constructor({ size = 3, target = 5, level = 'normal', humans = [], ground = 'grass' } = {}) {
    Object.assign(this, { size, target, level, ground, on: GROUND[ground] }); Object.assign(F, FIELDS[size]);
    this.time = 0;
    this.score = [0, 0];
    this.dir = [1, -1]; // direction each team attacks
    this.stats = [0, 1].map(() => ({ passes: 0, layouts: 0, blocks: 0, turnovers: 0 }));
    this.events = [];
    this.far = null; this.open = new Set(); // longest pass so far; team-mates you could throw to now
    this.players = [];
    for (let team = 0; team < 2; team++)
      for (let i = 0; i < size; i++)
        this.players.push({
          id: this.players.length, team, idx: i, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
          face: 0, st: 'run', t: 0, human: null, aim: 0, charge: 0, kind: null, swing: 0,
          noTouch: 0, ai: {}, throwT: 9, catchT: 9, fakeT: 9, tipT: 9, fakes: 0,
          did: { goals: 0, assists: 0, blocks: 0, dives: 0 },
        });
    this.humans = humans.map((h) => ({ ...h, pid: -1, prev: {}, assist: false, grip: null }));
    for (const h of this.humans) {
      const p = this.players.find((q) => q.team === h.team && !q.human);
      if (p) { p.human = h; h.pid = p.id; }
    }
    this.humans = this.humans.filter((h) => h.pid >= 0);
    this.disc = { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, curve: 0, state: 'held', holder: null };
    this.setupPull(Math.random() < 0.5 ? 0 : 1);
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drain() { const e = this.events; this.events = []; return e; }
  skill(p) {
    const foe = this.humans.some((h) => h.team !== p.team), mate = this.humans.some((h) => h.team === p.team), very = this.level === 'veryeasy';
    if (foe) return LEVELS[mate && very ? 'easy' : this.level]; // humans on both sides: keep it even
    return LEVELS[mate ? { veryeasy: 'helper', easy: 'buddy', normal: 'buddy' }[this.level] || 'mate' : 'mate'];
  }
  mates(p) { return this.players.filter((q) => q.team === p.team && q !== p); }
  foes(p) { return this.players.filter((q) => q.team !== p.team); }
  inBounds(x, z) { return Math.abs(x) < F.L && Math.abs(z) < F.W; }

  assign(h, p) {
    if (!h || !p || p.human) return;
    const old = this.players[h.pid];
    if (old) { old.human = null; old.charge = 0; old.kind = null; old.ai = {}; }
    p.human = h; h.pid = p.id;
    this.emit('switch', { p });
  }

  setupPull(team) {
    this.phase = 'pull'; this.phaseT = 0;
    this.pullTeam = team; this.poss = team; this.stall = 0;
    for (const p of this.players) {
      const s = -this.dir[p.team];
      Object.assign(p, {
        x: s * (F.G + 0.6), z: (p.idx - (this.size - 1) / 2) * ((F.W * 1.3) / this.size), y: 0,
        vx: 0, vy: 0, vz: 0, st: 'run', t: 0, face: s > 0 ? Math.PI : 0, charge: 0, kind: null,
        swing: 0, ai: {}, noTouch: 0, pending: null, man: null,
      });
      p.aim = p.face;
    }
    const mine = this.players.filter((p) => p.team === team);
    const puller = mine.find((p) => p.human) || mine[Math.floor(this.size / 2)];
    Object.assign(this.disc, { state: 'held', holder: puller, pull: true, thrower: null, thrTeam: team });
    this.emit('pullSetup', { team });
  }

  /* ----- throwing ----- */

  release(p, th) {
    const d = this.disc;
    Object.assign(d, launch(p, th), {
      state: 'air', holder: null, thrower: p, thrTeam: p.team, age: 0, tipped: false, from: { x: p.x, z: p.z, p },
      lastIn: { x: p.x, z: p.z }, path: null, flight: (d.flight || 0) + 1,
    });
    this.newPath();
    p.aim = p.face = th.ang; p.throwT = 0; p.charge = 0; p.kind = null; p.swing = 0;
    if (this.phase === 'pull') { this.phase = 'live'; this.phaseT = 0; this.poss = 1 - p.team; }
    else d.pull = false;
    for (const q of this.players) q.ai.diveRoll = Math.random();
    this.emit('throw', { p, speed: th.speed });

    // Whoever threw takes over the receiver, so the same person can go and dive for it.
    if (p.human && !d.pull) {
      let r = th.to;
      if (!r) r = this.mates(p).map((q) => [q, this.intercept(q).slack]).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (r && !r.human) { const h = p.human; this.assign(h, r); h.assist = true; h.grip = hyp(h.prev.mx || 0, h.prev.mz || 0) > 0.2 ? Math.atan2(h.prev.mz, h.prev.mx) : null; }
    }
    if (d.pull) this.focusHumans(1 - p.team);
  }

  newPath() { const d = this.disc; d.path = pathOf(d, this.time); for (const p of this.players) p.ai.ic = null; }

  // Fastest turn while charging (rad/s): the target sweeps at a steady pace, near or far.
  turnRate(p, pull) {
    const H = holdOf(pull ? 'pull' : p.kind);
    return clamp(24 / (H.near + (H.far - H.near) * p.charge), 0.75, 2.6);
  }

  // The throw a human would make right now (also what the preview shows).
  // Holding the button moves the landing spot outwards. When it reaches a team-mate the throw
  // locks on: letting go anywhere in that window delivers the pass.
  humanThrow(p, pull = this.phase === 'pull') {
    const kind = pull ? 'pull' : p.kind || 'flat', H = holdOf(kind), vy = KINDS[kind].vy;
    const bend = clamp(p.swing, -1, 1);
    const curve = Math.abs(bend) < 0.6 ? 0 : bend;
    const dist = H.near + (H.far - H.near) * Math.min(1, p.charge);
    let ang = p.aim, to = null, mark = null;
    if (!pull && Math.abs(curve) < 0.85) { // a pass that is on beats a half-hearted bend
      let best = 0.24, s;
      for (const m of this.mates(p)) {
        const l = this.lead(p, m, kind), diff = Math.abs(angDiff(l.ang, p.aim));
        if (diff < best) { best = diff; s = l; to = m; }
      }
      if (s) {
        mark = hyp(s.tx - p.x, s.tz - p.z);
        if (Math.abs(dist - mark) < LOCK) return Object.assign(s, { lock: true, dist, mark });
        if (!curve) ang += angDiff(s.ang, p.aim) * 0.7;
      }
    }
    return { ang, speed: speedFor(kind, dist + (kind === 'flat' ? 2 : 0)), vy, curve, kind, to, lock: false, dist, mark };
  }
  // Everything the display needs: the path as far as catching height, the landing spot and the power.
  preview(p) {
    const t = this.humanThrow(p), full = pathOf(launch(p, t)), H = holdOf(t.kind);
    let n = full.findIndex((q) => hyp(q.x - p.x, q.z - p.z) >= t.dist || (q.t > 0.3 && q.y < 1)); if (n < 0) n = full.length - 1;
    const pct = (d) => clamp((d - H.near) / (H.far - H.near), 0, 1);
    return { path: full.slice(0, n + 1), spot: full[n], lock: t.lock, power: Math.min(1, p.charge), mark: t.mark === null ? null : pct(t.mark) };
  }

  lead(p, m, kind, curve = 0) {
    let x = m.x, z = m.z, th;
    for (let i = 0; i < 3; i++) {
      th = planThrow(p, x, z, kind, curve);
      const t = Math.min(th.time, 1.4) * 0.92;
      const q = this.willBe(m, t);
      x = clamp(q.x, -F.L + 1, F.L - 1);
      z = clamp(q.z, -F.W + 1, F.W - 1);
    }
    return Object.assign(th, { tx: x, tz: z, to: m });
  }
  // Where a team-mate will be in t seconds. On a planned run that is along the run, not where a fake is heading.
  willBe(m, t) {
    const r = !m.human && this.plan?.team === m.team && this.plan.runs.get(m);
    if (!r) return { x: m.x + m.vx * t, z: m.z + m.vz * t };
    const wait = Math.max(0, r.go - this.time), sp = RUN * this.on.speed * this.skill(m).speed, L = hyp(r.x - m.x, r.z - m.z) || 1, ux = (r.x - m.x) / L, uz = (r.z - m.z) / L;
    const turn = 0.5 * (1 - (m.vx * ux + m.vz * uz) / sp) * (sp / ACC) + wait * 1.4; // time lost faking and turning round
    const go = clamp((t - turn) * sp, 0, L + 1.5);
    return { x: m.x + ux * go, z: m.z + uz * go };
  }

  humanHold(p, inp, h, dt) {
    const pull = this.phase === 'pull';
    let ax = inp.ax || 0, az = inp.az || 0;
    if (hyp(ax, az) < 0.3) { ax = inp.mx; az = inp.mz; }
    let turned = 0;
    if (hyp(ax, az) > 0.3) {
      let want = Math.atan2(az, ax);
      if (pull) { const f = this.dir[p.team] > 0 ? 0 : Math.PI; want = f + clamp(angDiff(want, f), -0.6, 0.6); }
      // The further out the target, the slower the aim turns; it also eases in instead of snapping.
      const diff = angDiff(want, p.aim), slow = p.kind && p.held > TAP; // a point-and-tap stays quick
      const top = slow ? this.turnRate(p, pull) : 6.5, ease = slow ? 7 : 20;
      const rate = clamp(diff * ease, -top, top); turned = rate / top;
      p.aim += clamp(rate * dt, -Math.abs(diff), Math.abs(diff));
    }
    // Swing: -1 to 1, how firmly the arm is sweeping. Release mid-sweep to bend the disc.
    p.swing += (turned - p.swing) * Math.min(1, dt * 9);
    p.face = p.aim;

    const start = !p.kind && ((inp.throw && !h.prev.throw && 'flat') || (inp.jump && !h.prev.jump && 'lob'));
    if (!pull && inp.dive && !h.prev.dive) return this.fake(p);
    if (start) { p.kind = start; p.charge = 0; p.held = 0; p.swing = 0; p.back = false; p.peak = 0; }
    else if (p.kind) {
      const down = p.kind === 'flat' ? inp.throw : inp.jump;
      if (down) {
        p.held += dt;
        // the power lingers while it is right for a team-mate, so the moment is easy to hit
        const t = this.humanThrow(p), slow = t.lock && Math.abs(t.dist - t.mark) < 2.5 ? 0.3 : 1;
        const step = (dt * slow) / holdOf(t.kind).secs;
        // up to full, a short pause, back down, and round again for as long as the button is held
        if (p.back) { p.charge = Math.max(0, p.charge - step); if (!p.charge) p.back = false; }
        else if (p.charge < 1) { p.charge = Math.min(1, p.charge + step); p.peak = 0; }
        else if ((p.peak += dt) > 0.3) p.back = true;
        return;
      }
      let th;
      if (p.held < TAP && !pull) {
        // tap: quick pass to the team-mate you are pointing at
        const c = this.mates(p).map((m) => this.lead(p, m, p.kind))
          .map((t) => [t, Math.abs(angDiff(t.ang, p.aim)) + hyp(t.tx - p.x, t.tz - p.z) * 0.008])
          .sort((a, b) => a[1] - b[1])[0];
        if (c && c[1] < 1.2) th = this.level.endsWith('easy') && p.kind !== 'lob' ? this.around(p, c[0]) : c[0];
        else p.charge = 0.35;
      }
      if (pull) p.charge = Math.max(0.25, p.charge);
      this.release(p, th || this.humanThrow(p));
    }
  }

  // Pump fake: computer defenders near the thrower may jump at a throw that never comes.
  fake(p) {
    p.kind = null; p.charge = 0;
    if (p.fakeT < 0.7) return;
    p.fakeT = 0; this.emit('fake', { p });
    for (const q of this.foes(p)) {
      if (q.human || q.st !== 'run' || hyp(q.x - p.x, q.z - p.z) > 4) continue;
      if (Math.random() >= this.skill(q).bite * 0.6 ** p.fakes) continue; // the same trick wears off
      // They hop sideways to where you are looking, which leaves the other side open.
      const at = Math.atan2(q.z - p.z, q.x - p.x), off = angDiff(p.aim, at), look = angDiff(p.aim, this.dir[p.team] > 0 ? 0 : Math.PI);
      let side = Math.sign(Math.abs(off) > 0.4 ? off : look); // a defender who already leans with you still goes the way you look
      if (Math.abs(off) <= 0.4 && Math.abs(look) < 0.12) { // looking straight ahead: away from the team-mate nearest to that line
        const m = this.mates(p).map((o) => angDiff(Math.atan2(o.z - p.z, o.x - p.x), at)).sort((a, b) => Math.abs(a) - Math.abs(b))[0]; side = m > 0 ? -1 : 1;
      }
      q.ai.bite = { until: this.time + 1.35, jump: this.time + 0.1, dir: at + side * 1.75 };
      this.emit('bite', { p: q, by: p });
    }
    p.fakes++;
  }

  // Easier levels: a quick pass finds its own way round, or over, the defender.
  around(p, th) {
    const ways = [[th.kind, 0, 0.5], ['flat', 0.6, 0], ['flat', -0.6, 0], ['flat', 1, 0], ['flat', -1, 0], ['lob', 0, 0]];
    return ways.map(([kind, curve, bonus]) => { const t = this.lead(p, th.to, kind, curve); return [t, Math.min(1.5, this.safety(p, t)) + bonus]; })
      .sort((a, b) => b[1] - a[1])[0][0];
  }

  /* ----- main step ----- */

  step(dt, inputs = {}) {
    this.time += dt; this.phaseT += dt;
    const d = this.disc;

    if (this.phase === 'goal' && this.phaseT > 4.2) {
      if (Math.max(...this.score) >= this.target) { this.phase = 'over'; this.phaseT = 0; this.emit('over', { team: this.score[0] > this.score[1] ? 0 : 1 }); }
      else { this.dir.reverse(); this.setupPull(this.scorer); }
    }
    if (this.phase === 'live') this.matchUp();

    for (const p of this.players) {
      (p.trail ||= []).unshift({ t: this.time, x: p.x, z: p.z, vx: p.vx, vz: p.vz }); if (p.trail.length > 90) p.trail.pop();
      p.throwT += dt; p.tipT += dt; p.catchT += dt; p.fakeT += dt; p.noTouch = Math.max(0, p.noTouch - dt);
      const cmd = { mx: 0, mz: 0, jump: false, dive: false };
      const h = p.human, inp = h && (inputs[h.id] || {});
      if (h) {
        for (const k of ['mx', 'mz']) inp[k] = inp[k] || 0;
        const m = hyp(inp.mx, inp.mz); if (m > 1) { inp.mx /= m; inp.mz /= m; }
      }
      const playing = this.phase === 'live' || (this.phase === 'pull' && d.holder === p);
      if (playing) {
        if (h) {
          const lost = this.phase === 'pull' && this.phaseT > 12; // nobody at the keys
          if (d.holder === p && !p.pending && !lost) this.humanHold(p, inp, h, dt);
          else if (lost) this.aiHold(p, dt);
          else if (d.holder !== p) {
            const m = hyp(inp.mx, inp.mz);
            // still holding the direction you threw in? That was aiming, not steering the receiver.
            if (m <= 0.2 || (h.grip !== null && Math.abs(angDiff(Math.atan2(inp.mz, inp.mx), h.grip)) > 0.7)) h.grip = null;
            if (m > 0.2 && h.grip === null) h.assist = false;
            if (h.assist && d.state === 'air') this.aiMove(p, cmd);
            else { cmd.mx = inp.mx; cmd.mz = inp.mz; }
            cmd.jump = inp.jump && !h.prev.jump;
            cmd.dive = inp.dive && !h.prev.dive;
            if (inp.throw && !h.prev.throw) h.wantSwitch = true;
          }
        } else if (d.holder === p) { if (!p.pending) this.aiHold(p, dt); }
        else this.aiMove(p, cmd, dt);
      } else if (this.phase !== 'pull') this.partyMove(p, cmd);
      this.move(p, cmd, dt);
    }
    for (const h of this.humans) {
      h.prev = { ...(inputs[h.id] || {}) };
      if (h.wantSwitch) { h.wantSwitch = false; this.manualSwitch(h); }
    }

    this.separate();
    this.stepDisc(dt);
    if (this.phase === 'live') this.stepStall(dt);
    this.lookOpen();
  }

  manualSwitch(h) {
    const cur = this.players[h.pid], d = this.disc;
    let gx = d.x, gz = d.z;
    if (d.state === 'air') { const e = d.path.at(-1); gx = e.x; gz = e.z; }
    const c = this.mates(cur).filter((p) => !p.human && d.holder !== p)
      .sort((a, b) => hyp(a.x - gx, a.z - gz) - hyp(b.x - gx, b.z - gz));
    this.assign(h, c[0]);
  }

  // After a change of possession, give a human on the team the man nearest the disc.
  focusHumans(team) {
    const hs = this.humans.filter((h) => h.team === team); if (!hs.length) return;
    const e = this.disc.state === 'air' ? this.disc.path.at(-1) : this.disc;
    const near = this.players.filter((p) => p.team === team).sort((a, b) => hyp(a.x - e.x, a.z - e.z) - hyp(b.x - e.x, b.z - e.z))[0];
    if (near.human) return;
    hs.sort((a, b) => { const f = (h) => hyp(this.players[h.pid].x - e.x, this.players[h.pid].z - e.z); return f(a) - f(b); });
    this.assign(hs[0], near);
  }

  /* ----- movement ----- */

  move(p, cmd, dt) {
    const d = this.disc, holding = d.holder === p, on = this.on, sp = (p.human ? 1 : this.skill(p).speed) * on.speed;
    p.t += dt;
    if (p.st === 'run') {
      let tx = cmd.mx * RUN * sp, tz = cmd.mz * RUN * sp, acc = ACC;
      if (holding) { tx = tz = 0; acc = 17; } // no running with the disc: skid to a stop, then pivot
      if (!p.human && p.team === this.poss && this.plan?.runs.has(p)) acc = 32; // a cutter plants the foot and turns on the spot
      acc *= on.grip;
      const ex = tx - p.vx, ez = tz - p.vz, e = hyp(ex, ez), m = Math.min(e, acc * dt);
      if (e > 1e-6) { p.vx += (ex / e) * m; p.vz += (ez / e) * m; }
      const v = hyp(p.vx, p.vz);
      if (!holding && this.marking(p)) p.face += angDiff(Math.atan2(d.z - p.z, d.x - p.x), p.face) * Math.min(1, dt * 12); // square up to the thrower
      else if (!holding && v > 0.6) p.face += angDiff(Math.atan2(p.vz, p.vx), p.face) * Math.min(1, dt * 12);
      else if (!holding && this.phase === 'live') p.face += angDiff(Math.atan2(d.z - p.z, d.x - p.x), p.face) * Math.min(1, dt * 8);
      if (!holding && p.human && this.timeDive(p, cmd, dt)) { /* in the air */ }
      else if (!holding && !p.human && cmd.dive) this.startDive(p, cmd);
      else if (!holding && cmd.jump) { p.st = 'air'; p.t = 0; p.vy = 6.4 * on.jump; this.emit('jump', { p }); }
    } else if (p.st === 'air') {
      p.vx += cmd.mx * 6 * dt; p.vz += cmd.mz * 6 * dt;
      p.vy -= BODY_G * dt; p.y += p.vy * dt;
      if (cmd.dive && !holding) this.startDive(p, cmd);
      else if (p.y <= 0) { p.y = 0; p.vy = 0; p.st = 'run'; p.t = 0; this.land(p); }
    } else if (p.st === 'dive') {
      p.vy -= BODY_G * dt; p.y += p.vy * dt;
      if (p.y <= 0) { p.y = 0; p.vy = 0; p.st = 'slide'; p.t = 0; this.emit('thud', { p }); this.land(p); }
    } else if (p.st === 'slide') {
      const v = hyp(p.vx, p.vz), n = Math.max(0, v - on.slide * dt), k = v ? n / v : 0;
      p.vx *= k; p.vz *= k;
      if (n < 1.2) { p.st = 'getup'; p.t = 0; this.endDive(p); }
    } else if (p.st === 'getup') {
      p.vx *= 1 - Math.min(1, 8 * dt); p.vz *= 1 - Math.min(1, 8 * dt);
      if (p.t > on.up) { p.st = 'run'; p.t = 0; }
    }
    p.x += p.vx * dt; p.z += p.vz * dt;
    p.x = clamp(p.x, -F.L - 3, F.L + 3); p.z = clamp(p.z, -F.W - 2.2, F.W + 2.2);
    if (holding && !p.pending && this.phase === 'live') {
      // Caught in play: momentum may not carry you out, nor over the goal line for a cheap goal.
      p.x = clamp(p.x, -F.L + 0.3, F.L - 0.3); p.z = clamp(p.z, -F.W + 0.3, F.W - 0.3);
      const s = this.dir[p.team]; if (p.x * s > F.G - 0.2) p.x = s * (F.G - 0.2);
    }
  }

  startDive(p, cmd) {
    const m = hyp(cmd.mx, cmd.mz), a = m > 0.3 ? Math.atan2(cmd.mz, cmd.mx) : p.face;
    const v = clamp(hyp(p.vx, p.vz) + 3.6, 7, 11), high = p.st === 'air';
    Object.assign(p, { st: 'dive', t: 0, face: a, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: high ? Math.max(p.vy, 0) + 1.6 : 3.1, high, diveMin: 99, diveHit: false });
    this.emit('dive', { p });
  }
  endDive(p) {
    if (!p.diveHit && p.diveMin < 1.3) this.emit('diveMiss', { p });
  }
  // Which way to dive, leaving the ground in `wait` seconds, to get both hands on the disc. Null if it cannot work.
  // way: only dives that go roughly in this direction.
  diveAim(p, wait = 0, way = null) {
    const d = this.disc; if (d.state !== 'air' || d.pull) return null;
    const x = p.x + p.vx * wait, z = p.z + p.vz * wait, v = clamp(hyp(p.vx, p.vz) + 3.6, 7, 11), up = p.st === 'air' ? Math.max(p.vy, 0) + 1.6 : 3.1;
    let best = null;
    for (let tau = 0.06; tau < 0.5; tau += 0.03) {
      const q = this.discAt(this.time + wait + tau); if (!q || q.y < 0.05) break;
      const y = p.y + up * tau - (BODY_G / 2) * tau * tau; if (y < 0 && tau > 0.2) break;
      if (q.y > y + 1.45 || !this.inBounds(q.x, q.z)) continue;
      if (way !== null && Math.abs(angDiff(Math.atan2(q.z - z, q.x - x), way)) > 0.9) continue;
      const off = Math.abs(hyp(q.x - x, q.z - z) - v * tau - REACH.ahead);
      if (off < 0.9 && (!best || off < best.off)) best = { a: Math.atan2(q.z - z, q.x - x), off, tau };
    }
    return best;
  }
  // The moment to dive: running would be too late, or an opponent is there too and a dive gets there clearly first.
  diveOn(p, wait = 0) {
    const d = this.disc; if (d.state !== 'air' || d.pull || this.phase !== 'live' || p.st !== 'run' || p.noTouch > 0 || (p === d.thrower && !d.tipped)) return null;
    // A person on the run is judged by the course they are on, bots by the best they could do.
    const course = p.human && hyp(p.vx, p.vz) > 4, f = this.diveAim(p, wait, course ? Math.atan2(p.vz, p.vx) : null); if (!f) return null;
    let on = 9; // when running gets you there
    for (let t = 0; t < (course ? 2.5 : 0.8); t += 0.05) {
      const q = this.discAt(this.time + t); if (!q || q.y > 2.3) continue;
      if (hyp(q.x - p.x - p.vx * 0.05, q.z - p.z - p.vz * 0.05) < 0.9 + RUN * this.on.speed * t * 0.92 && (!course || hyp(q.x - p.x - p.vx * t, q.z - p.z - p.vz * t) < 0.9 + 1.5 * t * t)) { on = t; break; }
    }
    if (on === 9) return !course && p.team === d.thrTeam && this.intercept(p).slack > 0.05 ? null : f;
    if (on < wait + f.tau + 0.1) return null;
    const q = this.discAt(this.time + wait + f.tau);
    return this.foes(p).some((o) => hyp(o.x + o.vx * f.tau - q.x, o.z + o.vz * f.tau - q.z) < 2) ? f : null;
  }
  // Shown to people a moment early, because they need time to react. Pressed then, the dive waits for the right step.
  diveCue(p) {
    if (this.time < (p.cueAt || 0)) return p.cue; p.cueAt = this.time + 0.04;
    let on = !!this.diveOn(p);
    for (let w = 0.1; !on && w < DIVE_EARLY; w += 0.1) on = !!this.diveOn(p, w);
    if (on && !p.cue) p.cueTill = this.time + 0.25; // no flicker
    return (p.cue = on || (this.time < (p.cueTill || 0) && this.disc.state === 'air' && p.st === 'run'));
  }
  // A person's dive goes for the disc when they roughly aim at it. Pressed a touch too early, it waits for the right step.
  timeDive(p, cmd, dt) {
    if (cmd.dive) p.diveWant = DIVE_EARLY;
    if (!(p.diveWant > 0)) return false;
    const way = hyp(cmd.mx, cmd.mz) < 0.3 ? null : Math.atan2(cmd.mz, cmd.mx), now = this.diveAim(p, 0, way); let later = false;
    if (!now) for (let w = 0.04; w < p.diveWant; w += 0.04) if (this.diveAim(p, w, way)) { later = true; break; }
    p.diveWant -= dt;
    if (later) return false;
    p.diveWant = 0; this.startDive(p, now ? { mx: Math.cos(now.a), mz: Math.sin(now.a) } : cmd);
    return true;
  }

  separate() {
    const P = this.players, holder = this.disc.holder;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j], dx = b.x - a.x, dz = b.z - a.z, r = hyp(dx, dz) || 0.01;
      const hold = a === holder || b === holder;
      const min = hold && a.team !== b.team ? 1.15 : 0.75; // disc space: no hugging the thrower
      if (r >= min || Math.abs(a.y - b.y) > 1.4) continue;
      const push = min - r, wa = a === holder ? 0 : b === holder ? 1 : 0.5;
      a.x -= (dx / r) * push * wa; a.z -= (dz / r) * push * wa;
      b.x += (dx / r) * push * (1 - wa); b.z += (dz / r) * push * (1 - wa);
    }
  }

  /* ----- disc and rules ----- */

  stepDisc(dt) {
    const d = this.disc;
    if (d.state === 'held') {
      const p = d.holder; d.x = p.x + Math.cos(p.face) * 0.5; d.z = p.z + Math.sin(p.face) * 0.5; d.y = 1.1 + p.y; d.vx = p.vx; d.vz = p.vz;
      return;
    }
    if (d.state === 'ground') {
      d.groundT += dt;
      if (this.phase !== 'live') return;
      const v = hyp(d.vx, d.vz);
      if (v > 0.1) { const k = Math.max(0, v - 16 * dt) / v; d.vx *= k; d.vz *= k; d.x += d.vx * dt; d.z += d.vz * dt; }
      if (d.dead) { // came to rest: put it where the rules say play restarts
        if (this.inBounds(d.x, d.z)) d.lastIn = { x: d.x, z: d.z };
        if (d.groundT > 0.7) {
          const s = this.dir[this.poss];
          if (d.brick) { d.x = -s * (F.G - F.BRICK); d.z = 0; }
          else { d.x = clamp(d.lastIn.x, -F.G + 0.3, F.G - 0.3); d.z = clamp(d.lastIn.z, -F.W + 0.4, F.W - 0.4); }
          d.vx = d.vz = 0; d.dead = false; d.y = 0.05;
        }
        return;
      }
      for (const p of this.players)
        if (p.team === this.poss && p.st === 'run' && hyp(p.x - d.x, p.z - d.z) < 1.1) { this.take(p, false); this.emit('pickup', { p }); break; }
      return;
    }

    // in the air
    d.age += dt;
    flyStep(d, dt);
    if (this.phase !== 'live') { if (d.y < 0.05) { d.y = 0.05; d.state = 'ground'; d.groundT = 0; d.vx = d.vz = 0; } return; }
    if (this.inBounds(d.x, d.z)) d.lastIn = { x: d.x, z: d.z };
    let best = null, bd = 9;
    for (const p of this.players) {
      if (p.noTouch > 0 || (p === d.thrower && !d.tipped)) continue;
      const r = this.reach(p); if (r === null) continue;
      // Decided where the disc comes closest, not at the edge of the reach: still getting nearer? Then wait.
      // A challenged receiver does not wait: they snatch it as soon as they are the closer one.
      const mine = hyp(d.x - p.x, d.z - p.z), rival = p.team === d.thrTeam ? Math.min(9, ...this.foes(p).filter((q) => q.st !== 'getup' && q.st !== 'slide').map((q) => hyp(d.x - q.x, d.z - q.z))) : 9;
      const snatch = rival < 1.8 && mine < rival + 0.3;
      if (r > 0.3 && !snatch) { const next = this.reach(p, dt); if (next !== null && next < r) continue; }
      if (r < bd) { bd = r; best = p; }
    }
    if (best) { this.touch(best, bd); if (d.state !== 'air') return; }
    if (d.y <= 0.05) this.grounded();
  }

  // Normalised distance (0..1) if the player can touch the disc now, else null.
  // ahead: the same question a moment (s) from now.
  reach(p, ahead = 0) {
    const d = this.disc, def = p.team !== d.thrTeam;
    let x = p.x + p.vx * ahead, z = p.z + p.vz * ahead, r, lo, hi;
    const py = Math.max(0, p.y + p.vy * ahead * 1.5); // a diver sinks: the disc must not slip over their hands while we wait for the perfect moment
    if (p.st === 'run') { r = def && d.age < 0.35 ? (p.human ? 0.7 : 0.55) : REACH.run; lo = 0.05; hi = 2.3; } // right at the release there is no time to react
    else if (p.st === 'air') { r = REACH.air; lo = py + 0.5; hi = py + 2.6; }
    else if (p.st === 'dive' || (p.st === 'slide' && p.t < 0.12)) {
      x += Math.cos(p.face) * REACH.ahead; z += Math.sin(p.face) * REACH.ahead; r = REACH.dive; lo = 0; hi = py + 1.5;
    } else return null;
    if (def && !p.human && d.age >= 0.35) r += this.skill(p).grab || 0;
    const q = hyp(d.x + d.vx * ahead - x, d.z + d.vz * ahead - z), y = d.y + d.vy * ahead;
    if (p.st === 'dive' && !ahead) p.diveMin = Math.min(p.diveMin, Math.max(0, q - r) + Math.max(0, d.y - hi));
    return q < r && y >= lo && y <= hi ? q / r : null;
  }

  // Only tipped: the disc pops loose and anybody may catch it.
  spill(p) {
    const d = this.disc, a = Math.atan2(d.vz, d.vx) + rnd(-0.9, 0.9), v = rnd(1, 3.5);
    Object.assign(d, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(-3, 1.6), curve: 0, tipped: true });
    p.noTouch = 0.6; p.tipT = 0; this.newPath();
    for (const o of this.foes(p)) o.noTouch = Math.max(o.noTouch, o === d.thrower ? 0.8 : 0.3); // reaction time
  }
  // Player of the match: whoever did most, and the winners' player if it is level.
  best() {
    const won = this.score[0] > this.score[1] ? 0 : 1, v = (p) => p.did.goals * 3 + p.did.assists * 3 + p.did.blocks * 2 + p.did.dives * 2 + (p.team === won ? 1.5 : 0);
    return [...this.players].sort((a, b) => v(b) - v(a))[0];
  }
  touch(p, q) {
    const d = this.disc, def = p.team !== d.thrTeam, diving = p.st === 'dive' || p.st === 'slide';
    if (diving) { p.diveHit = true; p.did.dives++; }
    if (def && !d.pull) {
      this.stats[p.team].blocks++; p.did.blocks++;
      const clean = d.age > 0.35 && q < (diving ? 0.5 : 0.65); // well within reach: caught. Only fingertips: tipped
      if (diving) { this.stats[p.team].layouts++; this.emit('layoutD', { p, caught: clean, high: p.high }); }
      else this.emit(clean ? 'interception' : 'block', { p });
      if (!clean) { // tipped: still live, anybody may catch it
        this.spill(p); return this.emit('tip', { p });
      }
    } else if (!d.pull && q > 0.65 && Math.random() < this.on.slip) { // wet disc, only the fingertips on it
      if (diving) { p.diveHit = false; p.did.dives--; }
      this.spill(p); d.vy = rnd(0.5, 2.2); this.newPath(); return this.emit('slip', { p });
    } else if (diving) { this.stats[p.team].layouts++; this.emit('layoutCatch', { p, high: p.high }); }
    else if (p.st === 'air' && d.y > 2.4) this.emit('sky', { p });
    else this.emit('catch', { p });
    this.take(p, true);
  }

  take(p, caught) {
    const d = this.disc;
    d.state = 'held'; d.holder = p; p.catchT = 0; p.fakes = 0; p.charge = 0; p.kind = null; p.swing = 0; p.aim = p.face; p.ai = {};
    if (!caught) p.aim = p.face = this.dir[p.team] > 0 ? 0 : Math.PI;
    if (!p.human) { // the disc carrier belongs to a human if the team has one
      const hs = this.humans.filter((h) => h.team === p.team);
      const f = (h) => hyp(this.players[h.pid].x - p.x, this.players[h.pid].z - p.z) - (h.pid === d.thrower?.id ? 100 : 0);
      this.assign(hs.sort((a, b) => f(a) - f(b))[0], p);
    }
    if (caught) { if (p.y > 0) p.pending = true; else this.judge(p); }
    else { this.stall = 0; d.thrower = null; }
  }
  land(p) { if (p.pending) { p.pending = null; if (this.disc.holder === p && this.phase === 'live') this.judge(p); } }

  // A catch counts where the catcher first touches the ground.
  judge(p) {
    const d = this.disc, was = d.thrTeam, pull = d.pull;
    if (!this.inBounds(p.x, p.z)) {
      d.holder = null; d.x = p.x; d.z = p.z; d.y = 0.05; d.vx = d.vz = 0;
      return this.dead(pull ? 'brick' : 'out');
    }
    this.stall = 0; d.pull = false;
    const s = this.dir[p.team], callahan = p.team !== was;
    if (!pull && !callahan) {
      this.stats[p.team].passes++;
      const m = d.from ? hyp(p.x - d.from.x, p.z - d.from.z) : 0; if (m > (this.far?.m || 0)) this.far = { m, p: d.from.p };
    }
    if (!pull && callahan) { this.stats[was].turnovers++; }
    this.poss = p.team;
    const lead = p.st === 'dive' || p.st === 'slide' ? Math.cos(p.face) * 1.2 : 0; // in a layout the hands land first
    if (!pull && Math.max(p.x * s, (p.x + lead) * s) > F.G) {
      this.score[p.team]++; p.did.goals++; if (!callahan && d.thrower) d.thrower.did.assists++; this.scorer = p.team; this.phase = 'goal'; this.phaseT = 0;
      this.emit('goal', { p, team: p.team, callahan });
    } else if (callahan && !pull) this.emit('turnover', { reason: 'interception', team: p.team });
  }

  grounded() {
    const d = this.disc; d.y = 0.05; d.vy = 0;
    const out = !this.inBounds(d.x, d.z);
    if (d.pull) {
      if (out) return this.dead('brick');
      Object.assign(d, { state: 'ground', groundT: 0, dead: true, brick: false, pull: false });
      d.vx *= 0.5; d.vz *= 0.5;
      return this.focusHumans(this.poss);
    }
    this.dead(out ? 'out' : 'down');
  }

  // Play stops here; the other team restarts with the disc on the ground.
  dead(reason) {
    const d = this.disc, brick = reason === 'brick';
    d.state = 'ground'; d.groundT = 0; d.dead = true; d.brick = brick; d.pull = false; d.holder = null; this.stall = 0;
    d.vx *= 0.5; d.vz *= 0.5;
    if (!brick) { this.stats[d.thrTeam].turnovers++; this.poss = 1 - d.thrTeam; }
    this.emit('turnover', { reason, team: this.poss });
    this.focusHumans(this.poss);
  }

  stepStall(dt) {
    const d = this.disc, p = d.holder; this.marked = false;
    if (!p || p.pending) return;
    const near = this.foes(p).filter((q) => hyp(q.x - p.x, q.z - p.z) < MARK_R && q.y < 0.1).length;
    if (near !== 1) return; // nobody marking, or an illegal double team: the count waits
    this.marked = true;
    const before = Math.floor(this.stall); this.stall += dt;
    if (Math.floor(this.stall) > before) this.emit('stall', { n: Math.floor(this.stall) });
    if (this.stall >= STALL_MAX) {
      d.thrTeam = p.team; d.lastIn = { x: p.x, z: p.z }; d.vx = d.vz = 0; d.x = p.x + Math.cos(p.face) * 0.6; d.z = p.z + Math.sin(p.face) * 0.6; d.y = 0.05;
      p.kind = null; p.charge = 0;
      this.dead('stall');
    }
  }

  /* ----- AI ----- */

  // Where can this player meet the flying disc? slack > 0 means in time without diving.
  intercept(p) {
    const d = this.disc, c = p.ai.ic;
    if (c && c.flight === d.flight && this.time - c.at < 0.12) return c;
    let best = null; const x = p.x + p.vx * 0.12, z = p.z + p.vz * 0.12;
    const sp = RUN * this.on.speed * (p.human ? 1 : this.skill(p).speed);
    for (const s of d.path) {
      const left = s.t - this.time; if (left < 0) continue;
      if (s.y > 3.5) continue;
      const slack = left - (Math.max(0, hyp(s.x - x, s.z - z) - 0.7) / sp + 0.12) - (s.y > 2.2 ? 0.25 : 0) - (Math.abs(s.x) > F.L - 0.3 || Math.abs(s.z) > F.W - 0.3 ? 1 : 0);
      if (!best || slack > best.slack) best = { x: s.x, z: s.z, y: s.y, t: s.t, slack };
      if (slack > 0.05) break;
    }
    best ||= { x: d.x, z: d.z, y: 0, t: this.time, slack: -9 };
    best.flight = d.flight; best.at = this.time;
    return (p.ai.ic = best);
  }

  discAt(t) { // interpolated from the predicted path
    const P = this.disc.path, i = (t - P[0].t) / 0.05, a = P[Math.floor(i)], b = P[Math.floor(i) + 1];
    if (!a || !b) return null;
    const f = i - Math.floor(i);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  }

  go(p, cmd, x, z, slow = 0.8) {
    const dx = x - p.x, dz = z - p.z, r = hyp(dx, dz); if (r < 0.12) return;
    const k = Math.min(1, r / slow); cmd.mx = (dx / r) * k; cmd.mz = (dz / r) * k;
  }

  aiMove(p, cmd) {
    const d = this.disc, b = p.ai.bite;
    if (b && this.time < b.until) { // fooled: lunge at the fake, then a moment to recover
      if (b.jump && this.time > b.jump && p.st === 'run') {
        b.jump = 0; p.st = 'air'; p.t = 0; p.vy = 4.4; p.vx = Math.cos(b.dir) * 5; p.vz = Math.sin(b.dir) * 5; this.emit('jump', { p });
      }
      return;
    }
    if (d.state === 'air') return this.aiChase(p, cmd);
    if (d.state === 'ground' && p.team === this.poss) {
      const spot = d.dead ? (d.brick ? { x: -this.dir[p.team] * (F.G - F.BRICK), z: 0 } : d.lastIn) : d;
      const near = this.players.filter((q) => q.team === p.team && (!q.human || d.groundT < 3))
        .sort((a, b) => hyp(a.x - spot.x, a.z - spot.z) - hyp(b.x - spot.x, b.z - spot.z))[0];
      if (near === p) return this.go(p, cmd, clamp(spot.x, -F.G, F.G), clamp(spot.z, -F.W, F.W), 0.3);
    }
    if (p.team === this.poss) this.aiCut(p, cmd); else this.aiDefend(p, cmd);
  }

  aiChase(p, cmd) {
    const d = this.disc, ic = this.intercept(p), off = p.team === d.thrTeam && !d.pull;
    const mates = this.mates(p), first = mates.every((m) => this.intercept(m).slack <= ic.slack);
    if (d.pull) {
      if (p.team === d.thrTeam) return this.aiDefend(p, cmd);
      const e = d.path.at(-1);
      if (first && Math.abs(e.x) < F.L && Math.abs(e.z) < F.W) return this.go(p, cmd, ic.x, ic.z, 0.4);
      return this.aiCut(p, cmd);
    }
    if (p === d.thrower && !d.tipped) return p.human ? undefined : this.aiCut(p, cmd);
    // defenders need a moment to read the throw before they break on the disc
    if (!off && !p.human && !d.tipped && d.age < 0.3 + this.skill(p).lag * 0.7) return this.aiDefend(p, cmd);
    const manFirst = !off && p.man && this.intercept(p.man).slack > -0.3;
    // Only the best placed go for it (plus the receiver's own defender); the rest keep their own space.
    const ahead = mates.filter((m) => !m.human && m !== d.thrower && this.intercept(m).slack > ic.slack).length;
    if (!(first || (ic.slack > 0 && !ahead) || (manFirst && ic.slack > -1.2))) return off ? this.aiCut(p, cmd) : this.aiDefend(p, cmd);
    this.go(p, cmd, ic.x, ic.z, 0.5);

    if (d.age < 0.3 && !off) return; // nobody reacts instantly
    if (p.human) return; // steering help only: jumping and diving is the human's call
    const nerve = p.ai.diveRoll < this.skill(p).dive * (d.tipped ? 0.4 : off ? 1.3 : 0.55);
    for (let tau = 0.08; tau <= 0.5; tau += 0.07) {
      const q = this.discAt(this.time + tau); if (!q) break;
      const dx = q.x - p.x, dz = q.z - p.z, r = hyp(dx, dz);
      if (q.y > 2.35 && q.y < 3.6 * (0.5 + this.on.jump / 2) && r < 0.8 + hyp(p.vx, p.vz) * tau && tau > 0.12 && tau < 0.32 && p.st === 'run') { cmd.jump = true; return; }
    }
    if (!nerve || p.st !== 'run') return;
    const f = this.diveOn(p); if (!f || f.off > 0.7) return;
    const q = this.discAt(this.time + f.tau); // only leave your feet if nobody on your side has it covered
    if (mates.some((m) => hyp(m.x - q.x, m.z - q.z) < 1)) return;
    cmd.mx = Math.cos(f.a); cmd.mz = Math.sin(f.a); cmd.dive = true;
  }

  // Attack plan: one player stays near the thrower as the easy pass, the others wait in a
  // line (side by side when there are several) and take turns: fake one way, sprint the other, then clear out.
  flow() {
    const d = this.disc, team = this.poss, s = this.dir[team];
    let f = this.plan;
    if (!f || f.team !== team) f = this.plan = { team, reset: null, runs: new Map(), last: new Map(), next: 0, side: 1, at: -1 };
    if (f.at === this.time) return f;
    f.at = this.time;
    // while the disc flies, already play from where it comes down
    const e = d.state === 'air' && !d.dead ? d.path.at(-1) : d;
    f.x = clamp(e.x, -F.L + 1, F.L - 1); f.z = clamp(e.z, -F.W + 1, F.W - 1);
    const all = this.players.filter((p) => p.team === team && p !== d.holder && (!this.active || this.active.has(p.id)));
    const bots = all.filter((p) => !p.human);
    // the easy pass: whoever is closest to that job, without swapping all the time
    if (Math.abs(f.z) > 3) f.side = -Math.sign(f.z);
    f.rx = clamp(f.x + s, -F.L + 1.5, F.L - 1.5); f.rz = clamp(f.z + f.side * 9.5, -F.W + 1.5, F.W - 1.5);
    const away = (p) => { const r = f.runs.get(p); return !!r && hyp(r.x - f.x, r.z - f.z) > 11; };
    const cost = (p) => hyp(p.x - f.rx, p.z - f.rz) - (p === f.reset ? 5 : 0) + (away(p) ? 6 : 0);
    f.reset = bots.length > 1 ? bots.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : null;
    if (f.reset && away(f.reset)) f.runs.delete(f.reset); // whoever has this job stays near
    f.stack = bots.filter((p) => p !== f.reset).sort((a, b) => a.x * s - b.x * s);
    const across = [...f.stack].sort((a, b) => a.z - b.z); f.slot = (p) => Math.max(0, across.indexOf(p)); // places from left to right
    for (const [p, r] of f.runs) if (!bots.includes(p) || this.time > r.end || (this.time > r.go && hyp(r.x - p.x, r.z - p.z) < 1)) { f.runs.delete(p); f.last.set(p, this.time); }
    if (this.phase !== 'live' || d.state === 'ground') return f;
    // give and go: straight after a pass the thrower takes off up the line
    if (d.state === 'air' && d.thrower && bots.includes(d.thrower) && f.gone !== d.flight && !d.tipped && d.thrower.throwT > 0.12) {
      const q = d.thrower; f.gone = d.flight;
      let best = null, bv = -1e9;
      for (let k = 0; k < 8; k++) { const x = clamp(Math.max(f.x * s, q.x * s) + rnd(3, 13), -F.L + 2, F.L - 2) * s, z = rnd(-F.W + 2, F.W - 2), v = this.space(q, x, z, f, all); if (v > bv) { bv = v; best = { x, z }; } }
      const go = this.time, run = hyp(best.x - q.x, best.z - q.z); if (bv > 0.5) f.runs.set(q, { ...best, go, fx: 0, fz: 0, end: go + 0.3 + run / (RUN * this.skill(q).speed) });
    }
    for (const [p, r] of f.runs) if (p !== f.reset) this.turnRun(p, r, f, all);
    // next cutter goes as the one before finishes
    const cutting = f.stack.filter((p) => f.runs.has(p));
    if (this.time > f.next && cutting.every((p) => f.runs.get(p).end - this.time < 1.2)) {
      let best = null, bv = -1e9;
      for (const p of f.stack) {
        if (f.runs.has(p) || p.st !== 'run') continue;
        const rest = Math.min(4, this.time - (f.last.get(p) ?? -9));
        for (let k = 0; k < 9; k++) {
          const deep = k % 3 === 2, side = k % 2 ? 1 : -1;
          const x = clamp(f.x + s * (deep ? rnd(17, 25) : rnd(8, 18)), -F.L + 2, F.L - 2), z = side * rnd(deep ? 3 : 6, F.W - 2);
          const v = this.space(p, x, z, f, all) + rest * 0.5; if (v > bv) { bv = v; best = { p, x, z }; }
        }
      }
      if (best) { this.cut(best.p, best.x, best.z); f.next = this.time + 0.3; }
    }
    // the outlet shakes off a tight defender: across, up the line or further back
    const r = f.reset, h = d.holder;
    if (r && h && r.st === 'run' && !f.runs.has(r) && this.time - (f.last.get(r) ?? 0) > 0.8 && hyp(r.x - f.rx, r.z - f.rz) < 4 && this.foes(r).some((q) => hyp(q.x - r.x, q.z - r.z) < 2.6)) {
      let best = null, bv = -1e9;
      for (const [dx, dz] of [[-6, 3], [-4, -7], [4, 8], [5, -8], [0, 10], [-8, 0]]) {
        const x = clamp(f.x + s * dx, -F.L + 1.5, F.L - 1.5), z = clamp(f.z + f.side * dz, -F.W + 1.5, F.W - 1.5);
        const v = this.space(r, x, z, f, all); if (v > bv) { bv = v; best = { x, z }; }
      }
      this.cut(r, best.x, best.z);
    }
    return f;
  }

  // How good is this spot to run into? Space, a head start on the defenders, a clear line, not too far to throw.
  space(p, x, z, f, all) {
    const s = this.dir[p.team], run = hyp(x - p.x, z - p.z), pass = hyp(x - f.x, z - f.z), h = this.disc.holder;
    let v = rnd(0, 1.2) + (x - f.x) * s * 0.15 + (x * s > F.G + 0.5 ? 1.6 : 0) - Math.abs(run - 9) * 0.12 - (pass < 7 ? 3 : 0) - Math.max(0, pass - 24) * 0.4;
    for (const q of this.foes(p)) {
      v += Math.min(0, hyp(q.x - x, q.z - z) - run + 1.5) * 0.5 + Math.min(0, hyp(q.x - x, q.z - z) - 6) * 0.35; // closer to it than me, or already there
      const t = clamp(((q.x - f.x) * (x - f.x) + (q.z - f.z) * (z - f.z)) / (pass * pass || 1), 0, 1);
      if (hyp(f.x + (x - f.x) * t - q.x, f.z + (z - f.z) * t - q.z) < 1.6) v -= h ? 1.6 : 0.6; // standing in the throwing line
    }
    for (const m of all) if (m !== p) { const r = f.runs.get(m) || m; v += Math.min(0, hyp(r.x - x, r.z - z) - 9) * 0.5; }
    return v;
  }

  // Defender still there? Plant and go another way, sharply. At most twice per run.
  turnRun(p, r, f, all) {
    if (r.turns >= 2 || this.time < r.go + 0.5 || this.time < (r.turned || 0) + 0.55 || hyp(r.x - p.x, r.z - p.z) < 2.5) return;
    const h = this.disc.holder; if (!h || (h.human && h.kind)) return; // never while you are lining up a throw
    const q = this.foes(p).sort((a, b) => hyp(a.x - p.x, a.z - p.z) - hyp(b.x - p.x, b.z - p.z))[0];
    if (!q || hyp(q.x - p.x, q.z - p.z) > 2.4) return;
    const v = Math.atan2(p.vz, p.vx); const s = this.dir[p.team]; let best = null, bv = this.space(p, r.x, r.z, f, all) + 0.8; // only for something clearly better
    for (let k = 0; k < 14; k++) {
      const a = v + (k % 2 ? 1 : -1) * rnd(1.5, 2.6), L = rnd(6, 11), x = p.x + Math.cos(a) * L, z = p.z + Math.sin(a) * L;
      if (Math.abs(x) > F.L - 2 || Math.abs(z) > F.W - 1.5 || (x - f.x) * s < 6) continue; // stay ahead of the disc
      const w = this.space(p, x, z, f, all); if (w > bv) { bv = w; best = { x, z, L }; }
    }
    if (best) Object.assign(r, { x: best.x, z: best.z, turned: this.time, turns: (r.turns || 0) + 1, end: this.time + 0.7 + best.L / (RUN * this.skill(p).speed) });
  }

  // Fake away from the target, plant, then sprint.
  cut(p, x, z) {
    const r = hyp(x - p.x, z - p.z) || 1, go = this.time + rnd(0.28, 0.42);
    this.plan.runs.set(p, { x, z, go, fx: p.x - ((x - p.x) / r) * 5, fz: p.z - ((z - p.z) / r) * 5, end: go + 0.45 + r / (RUN * this.skill(p).speed) });
  }

  aiCut(p, cmd) {
    const f = this.flow(), s = this.dir[p.team], r = f.runs.get(p);
    if (r) return this.time < r.go ? this.go(p, cmd, r.fx, r.fz) : this.go(p, cmd, r.x, r.z, 0.5);
    let x = f.rx, z = f.rz;
    if (p !== f.reset) {
      const n = f.stack.length, i = f.slot(p);
      x = clamp(Math.min(f.x * s + 9 + (i % 2) * 3, F.L - 4 - (1 - (i % 2)) * 3), -F.L + 2, F.L - 2) * s; z = n > 1 ? (f.slot(p) / (n - 1) - 0.5) * 2 * (F.W - 4) : clamp(-f.z * 0.25, -3, 3);
    }
    const far = hyp(x - p.x, z - p.z); // stroll into place, hurry only when far away
    this.go(p, cmd, x, z, far > 6 ? 0.8 : 5);
  }

  // Person defence. Humans count as guarding whoever they are closest to.
  matchUp() {
    if (this.time < (this.nextMatch || 0)) return; this.nextMatch = this.time + 0.25;
    const off = this.players.filter((p) => p.team === this.poss), free = new Set(off);
    const def = this.players.filter((p) => p.team !== this.poss).sort((a, b) => !!b.human - !!a.human);
    for (const p of def) {
      const c = [...free].sort((a, b) => cost(a) - cost(b));
      function cost(o) { return hyp(o.x - p.x, o.z - p.z) - (p.man === o ? 4 : 0); }
      p.man = c[0]; free.delete(c[0]);
    }
    const h = this.disc.holder; // someone has to mark the thrower
    if (h && h.team === this.poss) {
      const m = def.find((p) => p.man === h);
      if (m && m.human && hyp(m.x - h.x, m.z - h.z) > 7) {
        const c = def.filter((p) => !p.human).sort((a, b) => hyp(a.x - h.x, a.z - h.z) - hyp(b.x - h.x, b.z - h.z))[0];
        if (c) { m.man = c.man; c.man = h; }
      }
    }
  }

  seen(m, ago) { return m.trail?.find((q) => q.t <= this.time - ago) || m; }

  aiDefend(p, cmd) {
    const m = p.man, d = this.disc; if (!m || m.team === p.team) return;
    const s = this.dir[m.team], a = p.ai, sk = this.skill(p);
    if (m === d.holder) {
      const base = s > 0 ? 0 : Math.PI, off = clamp(angDiff(m.aim, base), -1.1, 1.1);
      a.force ??= Math.random() < 0.5 ? 0.45 : -0.45;
      a.mk = (a.mk ?? a.force) + clamp(off * 0.75 + a.force * 0.4 - (a.mk ?? a.force), -0.03, 0.03) * (1 - sk.lag);
      const gap = sk.mark || 1.9; // how close to stand to the thrower
      return this.go(p, cmd, m.x + Math.cos(base + a.mk) * gap, m.z + Math.sin(base + a.mk) * gap, 0.6);
    }
    // They react to what they saw a moment ago, so a fake and a sharp cut can shake them off.
    const lag = sk.lag + REACT, o = this.seen(m, lag), ahead = lag * 0.5 + 0.12, mx = o.x + o.vx * ahead, mz = o.z + o.vz * ahead;
    const dx = d.x - mx, dz = d.z - mz, r = hyp(dx, dz) || 1, deep = mx * s > F.G ? 0.2 : 1.1;
    this.go(p, cmd, mx + s * deep + (dx / r) * 0.9, mz + (dz / r) * 0.9, 0.7);
  }

  // How safe is this throw? Smallest gap (m) any defender has to the disc before it arrives.
  // Easier levels point out who a straight throw would reach right now.
  lookOpen() {
    if (this.time < (this.nextOpen || 0)) return; this.nextOpen = this.time + 0.12;
    const d = this.disc, p = d.state === 'held' && d.holder, was = this.open; this.open = new Set();
    if (!p?.human || p.pending || this.phase !== 'live' || !/easy/.test(this.level)) return;
    for (const m of this.mates(p)) {
      const th = this.lead(p, m, 'flat'), far = hyp(th.tx - p.x, th.tz - p.z);
      if (far > 4 && far < 26 && this.safety(p, th) > (was.has(m) ? 0.1 : 0.45)) this.open.add(m);
    }
  }
  safety(p, th) {
    const path = pathOf(launch(p, th)), foes = this.foes(p);
    let gap = 9;
    for (const q of path) {
      if (q.t > th.time + 0.05) break;
      if (q.y > 2.7) continue;
      for (const f of foes) {
        const t = Math.min(q.t, 0.35);
        const g = hyp(f.x + f.vx * t - q.x, f.z + f.vz * t - q.z) - 0.95 - Math.max(0, q.t - 0.35) * RUN * 0.8;
        if (g < gap) gap = g;
      }
    }
    return gap;
  }

  // Is this player marking the thrower: close, on their feet, on the other team?
  marking(q) {
    const h = this.disc.holder;
    return !!h && this.phase === 'live' && q.team !== h.team && (q.st === 'run' || q.st === 'air') && hyp(q.x - h.x, q.z - h.z) < MARK_R;
  }

  aiHold(p, dt) {
    const a = p.ai, sk = this.skill(p), s = this.dir[p.team];
    // A person in their face closes the lanes behind them and makes the bot hesitate.
    const mk = this.foes(p).find((q) => q.human && this.marking(q) && hyp(q.x - p.x, q.z - p.z) < 2.6), press = mk ? 1 - (sk.nerve || 0) : 0;
    const shut = (th) => (mk ? Math.max(0, 1 - Math.abs(angDiff(th.ang, Math.atan2(mk.z - p.z, mk.x - p.x))) / 1.3) : 0);
    a.hold = (a.hold || 0) + dt;
    if (mk) a.froze ??= Math.random() < (sk.freeze || 0);
    a.nerves ??= Math.random() < 0.75; const panic = mk && a.nerves && this.stall > STALL_MAX - 2.4; // most would rather throw it away than be counted out
    if (this.phase === 'pull') {
      p.charge = clamp((this.phaseT - 1.2) / 0.9, 0, 1); p.kind = p.charge > 0 ? 'flat' : null;
      if (p.charge >= 1) this.release(p, planThrow(p, s * rnd(F.G - 5, F.G + 3), rnd(-7, 7), 'pull', rnd(-0.3, 0.3)));
      return;
    }
    if (a.th) { // winding up
      p.charge = Math.min(1, p.charge + dt * 4); p.aim += angDiff(a.th.ang, p.aim) * Math.min(1, dt * 14); p.face = p.aim;
      if ((a.wind -= dt) <= 0) {
        const th = this.lead(p, a.th.to, a.th.kind, a.th.curve); a.th = null;
        // you moved into the way during the wind-up: pull it back
        if (mk && !panic && shut(th) > 0.55 && Math.random() < 0.2 + press * 0.2) { p.fakeT = 0; a.next = this.time + 0.35; return; }
        if (this.stall < STALL_MAX - 2 && !sk.rash && this.safety(p, th) < -0.35) { a.next = this.time + 0.1; return; } // lane closed: hold on to it
        th.ang += (rnd(-1, 1) + rnd(-1, 1)) * sk.err * (panic ? 2.5 : this.stall > STALL_MAX - 2.5 ? 1.6 : 1) * (1 + press); th.speed *= 1 + rnd(-1, 1) * sk.err;
        this.release(p, th);
      }
      return;
    }
    p.kind = null; p.charge = 0;
    if (hyp(p.vx, p.vz) < 1) { p.face += angDiff((s > 0 ? 0 : Math.PI) + Math.sin(this.time * 2.2) * 0.8, p.face) * Math.min(1, dt * 6); p.aim = p.face; }
    if (a.hold < sk.react || p.st !== 'run' || (a.next || 0) > this.time) return;
    a.next = this.time + 0.18;
    if (mk && a.froze && !panic) { // nothing on: looks around and pumps, but keeps the disc until you leave
      if (Math.random() < 0.13) p.fakeT = 0;
      return;
    }
    let best = null, bv = -1e9;
    for (const m of this.mates(p)) {
      if (m.st === 'getup' || m.st === 'slide') continue;
      for (const [kind, curve] of [['flat', 0], ['flat', 0.6], ['flat', -0.6], ['lob', 0]]) {
        const th = this.lead(p, m, kind, curve), dist = hyp(th.tx - p.x, th.tz - p.z);
        if (dist < 3.5 || dist > 30) continue;
        const gap = this.safety(p, th) + rnd(0, sk.rash || 0), prog = (th.tx - p.x) * s;
        let v = Math.min(gap, 1.5) * 1.3 + prog * 0.07 - dist * 0.03 - (kind === 'lob' ? 0.4 : 0);
        if (th.tx * s > F.G + 0.5 && gap > -0.8) v += 1.6;
        if (gap < -0.2) v -= this.stall > STALL_MAX - 2.2 ? 0.5 : 2.5;
        v -= shut(th) * (kind === 'lob' ? 0.6 : 1) * (1 + press);
        if (v > bv) { bv = v; best = th; }
      }
    }
    const hurry = Math.max(a.hold * 0.8 - 1, (this.stall - 1) * 1.4) * 0.42;
    if (best && (panic || bv > 1.1 + press * 0.3 - hurry)) { a.th = best; a.wind = 0.22; p.kind = 'flat'; }
  }

  partyMove(p, cmd) {
    if (p.team !== this.scorer || p === this.disc.holder) return;
    const h = this.disc.holder; if (!h) return;
    const a = p.id * 2.1, x = h.x + Math.cos(a) * 1.4, z = h.z + Math.sin(a) * 1.4;
    this.go(p, cmd, x, z);
    if (hyp(p.x - x, p.z - z) < 1 && Math.random() < 0.03) cmd.jump = true;
  }
}
