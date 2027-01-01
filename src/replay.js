// Remembers the last seconds of play and keeps the best dive, to show it again after the match.
const ST = ['run', 'air', 'dive', 'slide', 'getup'], STATE = ['held', 'air', 'ground'], P = 13, D = 9;
const BACK = 1.5, ON = 1.1; // seconds kept before and after the touch

export class Replay {
  constructor() { this.ring = []; this.n = 0; this.best = null; this.due = null; }

  record(g) {
    if (g.phase !== 'live' && g.phase !== 'goal') return;
    const N = g.players.length, f = (this.ring[this.n++ % 200] ||= new Float32Array(1 + D + P * N)), d = g.disc;
    f[0] = g.time; f.set([STATE.indexOf(d.state), d.x, d.y, d.z, d.vx, d.vz, d.curve, d.thrTeam || 0, d.holder ? d.holder.id : -1], 1);
    g.players.forEach((p, i) => f.set([p.x, p.y, p.z, p.vx, p.vy, p.vz, p.face, ST.indexOf(p.st), p.throwT, p.catchT, p.fakeT, p.tipT, g.marking(p) ? 1 : 0], 1 + D + i * P));
    if (this.due && g.time > this.due.at + ON) this.cut();
  }
  // The more spectacular, the better the chance to be shown
  event(e, g) {
    if (e.type === 'layoutCatch' || e.type === 'layoutD') {
      const s = (e.type === 'layoutD' ? 2 : 1.5) + (e.high ? 1 : 0) + (g.humans.some((h) => h.team === e.p.team) ? 1 : 0) + Math.random() * 0.3;
      if (!this.due || s > this.due.s) this.due = { at: g.time, s, p: e.p, dir: [...g.dir], poss: g.poss };
    }
    if (e.type === 'goal' && this.due?.p === e.p) this.due.s += 1.5;
  }
  cut() {
    const c = this.due; this.due = null; if (!c || (this.best && this.best.s >= c.s)) return;
    c.f = this.ring.filter((f) => f[0] >= c.at - BACK && f[0] <= c.at + ON).sort((a, b) => a[0] - b[0]).map((f) => f.slice());
    if (c.f.length > 20) this.best = c;
  }
  // A stand-in for the match that the view can draw like the real one
  ghost(g) {
    const c = this.best, none = () => false;
    const players = g.players.map((p) => ({ id: p.id, team: p.team, idx: p.idx, human: null, kind: null, charge: 0, aim: 0 }));
    const s = { players, dir: c.dir, poss: c.poss, phase: 'live', open: new Set(), star: players[c.p.id], marking: (p) => p.mk, inBounds: () => true, diveCue: none, disc: { pull: false, path: null }, t: 0 };
    const len = c.f.at(-1)[0] - c.f[0][0], t0 = c.f[0][0]; let i = 0;
    s.play = (dt) => { // false once it is over
      s.t += dt * (Math.abs(t0 + s.t - c.at) < 0.45 ? 0.3 : 0.75); if (s.t >= len) return false;
      while (i < c.f.length - 2 && c.f[i + 1][0] - t0 <= s.t) i++;
      const a = c.f[i], b = c.f[i + 1], k = Math.min(1, Math.max(0, (t0 + s.t - a[0]) / (b[0] - a[0] || 1))), mix = (q) => a[q] + (b[q] - a[q]) * k, d = s.disc;
      d.state = STATE[a[1]]; d.x = mix(2); d.y = mix(3); d.z = mix(4); d.vx = a[5]; d.vz = a[6]; d.curve = a[7]; d.thrTeam = a[8]; d.holder = a[9] < 0 ? null : players[a[9]]; d.path = [d];
      players.forEach((p, n) => {
        const o = 1 + D + n * P, turn = Math.atan2(Math.sin(b[o + 6] - a[o + 6]), Math.cos(b[o + 6] - a[o + 6]));
        Object.assign(p, { x: mix(o), y: mix(o + 1), z: mix(o + 2), vx: mix(o + 3), vy: mix(o + 4), vz: mix(o + 5), face: a[o + 6] + turn * k, st: ST[a[o + 7]], throwT: a[o + 8], catchT: a[o + 9], fakeT: a[o + 10], tipT: a[o + 11], mk: !!a[o + 12] });
      });
      return true;
    };
    s.play(0); return s;
  }
}
