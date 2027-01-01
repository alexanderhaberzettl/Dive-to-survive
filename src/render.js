// Three.js view of the simulation: cartoon look (toon shading + ink outlines), broadcast camera.
import * as T from '../vendor/three.module.js';
import { F, REACH } from './sim.js';

export const TEAMS = [
  { name: 'Treasure Divers', color: '#1398d6', dark: '#0b3f66', trim: '#fff1cf' },
  { name: 'Flying Flamingos', color: '#ff4fa3', dark: '#8a1457', trim: '#fff0f7' },
];
const NUM = [7, 23, 4, 88, 11, 42, 9, 31];
export const numberOf = (p) => NUM[(p.team * 4 + p.idx) % 8];
// The places to play. tint colours the ground, sky runs from top to horizon, ground decides how it plays (GROUND in sim.js).
// stands: seats all round; otherwise people sit on benches and blankets. turf: which ground to paint.
export const PLACES = {
  park: { sky: ['#2f8fd8', '#9bdcf2', '#ffeec2'], fog: '#c9ebdf', sun: ['#ffe9bd', 2.5, -16, 34, 20], air: ['#dff3ff', '#6d8a4a', 1.9], tint: '#ffffff', far: '#4c9f45', cloud: '#ffffff' },
  stadium: { stands: true, turf: 'stadium', sky: ['#2877c9', '#7fc8ee', '#dff3f5'], fog: '#cfe6ea', sun: ['#fff4dc', 2.6, -12, 38, 18], air: ['#eaf5ff', '#6d8a4a', 2], tint: '#ffffff', far: '#468f45', cloud: '#ffffff' },
  rain: { ground: 'wet', sky: ['#5f7482', '#8ea3ad', '#b9c7c9'], fog: '#a3b5b6', sun: ['#e6eef5', 1.5, -8, 36, 14], air: ['#dbe8f0', '#6d8475', 2.3], tint: '#dbeae2', far: '#3f7f52', cloud: '#7d8d98', rain: true },
  evening: { stands: true, lights: true, turf: 'stadium', sky: ['#3a3f8f', '#e0708a', '#ffc27a'], fog: '#e8a08c', sun: ['#ffbe85', 2.9, -30, 22, 12], air: ['#e6d8ff', '#8a7a68', 1.9], tint: '#ffffff', far: '#4f8a46', cloud: '#ffc4ae' },
  beach: { ground: 'sand', turf: 'sand', sky: ['#1b8fe0', '#8fe0f5', '#f3fbe8'], fog: '#d5f0ee', sun: ['#fff3e0', 2.1, -14, 36, 18], air: ['#f2f8ff', '#b99c72', 1.6], tint: '#fbeedd', far: '#dfc08c', cloud: '#ffffff', beach: true },
};
export const PCOL = ['#ffe14a', '#5cf2c8', '#ff8a2b', '#ffffff'];

const lerp = (a, b, k) => a + (b - a) * k;
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const INK = 0x1d1a2b;

const ramp = new T.DataTexture(new Uint8Array([120, 120, 120, 255, 205, 205, 205, 255, 255, 255, 255, 255]), 3, 1);
ramp.minFilter = ramp.magFilter = T.NearestFilter; ramp.needsUpdate = true;
const toonCache = {};
const toon = (color, extra) => extra
  ? new T.MeshToonMaterial({ color, gradientMap: ramp, ...extra })
  : (toonCache[color] ||= new T.MeshToonMaterial({ color, gradientMap: ramp }));

// Ink outline: the same shape again, inflated along its normals and drawn inside out.
const ink = new T.MeshBasicMaterial({ color: INK, side: T.BackSide });
ink.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * 0.032;');
};

function part(geo, color, parent, x = 0, y = 0, z = 0, outline = true) {
  const m = new T.Mesh(geo, typeof color === 'object' ? color : toon(color));
  m.position.set(x, y, z); m.castShadow = true;
  if (outline) m.add(new T.Mesh(geo, ink));
  parent.add(m);
  return m;
}
function group(parent, x = 0, y = 0, z = 0) { const g = new T.Group(); g.position.set(x, y, z); parent.add(g); return g; }

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Scenery that never moves: join everything of one material into a single mesh, which is far cheaper to draw.
function bake(root) {
  root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), sets = new Map(), gone = [];
  root.traverse((m) => {
    if (!m.isMesh || m.isInstancedMesh || m.material.map || m.userData.moves) return;
    const k = [m.material.uuid, m.castShadow, m.receiveShadow].join(); if (!sets.has(k)) sets.set(k, []); sets.get(k).push(m); gone.push(m);
  });
  const v = new T.Vector3(), nm = new T.Matrix3(), mat = new T.Matrix4(), made = [];
  for (const list of sets.values()) {
    let n = 0, c = 0; for (const { geometry: g } of list) { n += g.attributes.position.count; c += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = n > 65535 ? new Uint32Array(c) : new Uint16Array(c); let a = 0, b = 0;
    for (const m of list) {
      const g = m.geometry, P = g.attributes.position, N = g.attributes.normal, I = g.index; mat.multiplyMatrices(inv, m.matrixWorld); nm.getNormalMatrix(mat);
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(mat).toArray(pos, (a + i) * 3); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nor, (a + i) * 3); }
      const q = I ? I.count : P.count; for (let i = 0; i < q; i++) idx[b + i] = a + (I ? I.getX(i) : i); a += P.count; b += q;
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
    const m = new T.Mesh(g, list[0].material); m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; made.push(m);
  }
  const used = new Set(gone.map((m) => m.geometry)); used.forEach((g) => g.dispose());
  for (const m of gone) { const kids = m.children.filter((k) => !gone.includes(k)); m.removeFromParent(); kids.forEach((k) => root.attach(k)); }
  root.add(...made);
}

/* ---------- characters ---------- */

const limb = (r, l) => new T.CapsuleGeometry(r, l, 4, 10).translate(0, -l / 2, 0);
const G = {
  torso: (() => { const g = new T.CapsuleGeometry(0.27, 0.36, 6, 14); g.scale(0.82, 1, 1.22); g.computeVertexNormals(); return g; })(),
  hips: (() => { const g = new T.SphereGeometry(0.27, 14, 10); g.scale(0.85, 0.75, 1.1); g.computeVertexNormals(); return g; })(),
  head: (() => { const g = new T.SphereGeometry(0.27, 18, 14); g.scale(0.95, 1.1, 0.92); g.computeVertexNormals(); return g; })(),
  nose: new T.SphereGeometry(0.075, 10, 8), eye: new T.SphereGeometry(0.052, 8, 8), pupil: new T.SphereGeometry(0.027, 6, 6),
  ear: new T.SphereGeometry(0.06, 8, 6),
  uarm: limb(0.085, 0.34), farm: limb(0.075, 0.34), hand: new T.SphereGeometry(0.1, 10, 8),
  sleeve: limb(0.125, 0.14), thigh: limb(0.13, 0.28), short: limb(0.175, 0.2), shin: limb(0.095, 0.3), sock: limb(0.112, 0.12),
  shoe: (() => { const g = new T.CapsuleGeometry(0.095, 0.17, 4, 10); g.rotateZ(Math.PI / 2); return g; })(),
  hair: new T.SphereGeometry(0.295, 16, 10, 0, 7, 0, 1.45), brim: new T.CylinderGeometry(0.22, 0.22, 0.035, 16),
  band: new T.CylinderGeometry(0.302, 0.308, 0.09, 22), bun: new T.SphereGeometry(0.13, 10, 8), spike: new T.ConeGeometry(0.09, 0.24, 7),
  beard: new T.SphereGeometry(0.2, 12, 8), tail: limb(0.075, 0.3), brow: new T.BoxGeometry(0.03, 0.03, 0.12),
};
const SKIN = ['#f3c29b', '#8a5233', '#d99a6c', '#5e3823', '#ffd7b8', '#b8764a'];
const HAIR = ['#2a1c18', '#d8922f', '#7a3b1d', '#1b1b24', '#c9462c', '#e9d28b'];

function disc3d() {
  const pts = [[0, 0.055], [0.2, 0.055], [0.29, 0.03], [0.33, -0.02], [0.32, -0.05], [0.28, -0.03], [0.2, 0.01], [0, 0.012]].map(([x, y]) => new T.Vector2(x, y));
  const geo = new T.LatheGeometry(pts, 28), g = new T.Group();
  const m = new T.Mesh(geo, new T.MeshToonMaterial({ color: '#ffffff', gradientMap: ramp, side: T.DoubleSide, emissive: '#666666' }));
  m.castShadow = true; m.add(new T.Mesh(geo, ink)); g.add(m);
  const star = new T.Mesh(new T.CircleGeometry(0.17, 5).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#ff3d6e' }));
  star.position.y = 0.064; g.add(star);
  return g;
}

const FREE = new T.RingGeometry(0.62, 0.9, 32).rotateX(-Math.PI / 2), FREE_EDGE = new T.RingGeometry(0.55, 0.98, 32).rotateX(-Math.PI / 2).translate(0, -0.005, 0);
const RING_EDGE = new T.RingGeometry(0.67, 0.97, 36).rotateX(-Math.PI / 2).translate(0, -0.005, 0);
const freeMat = new T.MeshBasicMaterial({ color: '#8dff5a', transparent: true, depthWrite: false }), edgeMat = new T.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.55, depthWrite: false });

class Actor {
  constructor(scene, p) {
    const t = TEAMS[p.team], n = p.team * 4 + p.idx, skin = SKIN[(n * 5 + p.team) % 6], hair = HAIR[(n * 7 + 2) % 6];
    this.root = group(scene); this.root.scale.setScalar(1.36);
    this.body = group(this.root, 0, 0.86, 0);
    part(G.hips, t.dark, this.body);
    this.chest = group(this.body, 0, 0.06, 0);
    part(G.torso, t.color, this.chest, 0, 0.36, 0);
    const num = new T.MeshToonMaterial({
      gradientMap: ramp, transparent: true, polygonOffset: true, polygonOffsetFactor: -2,
      map: canvasTex(96, 96, (c) => {
        c.font = '900 84px "Lilita One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.lineWidth = 12; c.strokeStyle = t.dark; c.fillStyle = t.trim;
        const s = String(NUM[n % 8]); c.strokeText(s, 48, 52); c.fillText(s, 48, 52);
      }),
    });
    for (const s of [1, -1]) {
      const q = new T.Mesh(new T.PlaneGeometry(0.4, 0.4), num); q.rotation.y = (s * Math.PI) / 2; q.position.set(s * 0.232, 0.4, 0); this.chest.add(q);
    }
    // head
    this.head = group(this.chest, 0.03, 0.98, 0);
    part(G.head, skin, this.head);
    part(G.nose, skin, this.head, 0.27, -0.02, 0);
    for (const s of [1, -1]) {
      part(G.eye, '#ffffff', this.head, 0.215, 0.07, s * 0.095, false);
      part(G.pupil, '#15131f', this.head, 0.255, 0.07, s * 0.09, false);
      part(G.brow, hair, this.head, 0.235, 0.155, s * 0.1, false).rotation.x = s * -0.25;
      part(G.ear, skin, this.head, 0, 0, s * 0.255);
    }
    const style = n % 6;
    const cap = () => { const m = part(G.hair, style === 1 ? t.trim : hair, this.head, -0.02, 0.04, 0); m.rotation.z = 0.28; return m; };
    if (style === 0) { cap(); part(G.band, t.trim, this.head, 0, 0.13, 0); }
    if (style === 1) { cap(); part(G.brim, t.dark, this.head, 0.26, 0.15, 0); }
    if (style === 2) { cap(); this.tail = group(this.head, -0.27, 0.1, 0); part(G.tail, hair, this.tail); }
    if (style === 3) for (let i = 0; i < 4; i++) part(G.spike, hair, this.head, 0.17 - i * 0.12, 0.3 - Math.abs(i - 1.2) * 0.035, 0).rotation.z = 0.15 + i * 0.25;
    if (style === 4) { cap(); part(G.bun, hair, this.head, -0.12, 0.36, 0); }
    if (style === 5) { part(G.band, t.dark, this.head, 0, 0.13, 0); part(G.beard, hair, this.head, 0.1, -0.15, 0); }
    // limbs: +z is the right-hand side
    this.arm = []; this.leg = [];
    for (const s of [1, -1]) {
      const a = group(this.chest, 0, 0.62, s * 0.34);
      part(G.uarm, skin, a); part(G.sleeve, t.color, a);
      const f = group(a, 0, -0.38, 0); part(G.farm, skin, f);
      const h = part(G.hand, skin, f, 0, -0.43, 0); this.arm.push({ a, f, h });
      const l = group(this.body, 0, -0.06, s * 0.15);
      part(G.thigh, skin, l); part(G.short, t.dark, l);
      const k = group(l, 0, -0.36, 0); part(G.shin, skin, k); part(G.sock, t.trim, k, 0, -0.17, 0);
      part(G.shoe, '#22202e', k, 0.06, -0.41, 0); this.leg.push({ l, k });
    }
    // marker for human players
    this.ring = new T.Mesh(new T.RingGeometry(0.72, 0.92, 36).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.ring.renderOrder = 2; this.ring.add(new T.Mesh(RING_EDGE, edgeMat)); scene.add(this.ring);
    this.arrow = new T.Mesh(new T.ConeGeometry(0.24, 0.42, 4).rotateX(Math.PI), new T.MeshBasicMaterial());
    this.arrow.add(new T.Mesh(this.arrow.geometry, ink)); scene.add(this.arrow);
    // easier levels: this team-mate is free
    this.free = new T.Mesh(FREE, freeMat); this.free.add(new T.Mesh(FREE_EDGE, edgeMat)); this.free.renderOrder = 2; this.free.visible = false; scene.add(this.free);
    this.phase = Math.random() * 6; this.j = {};
  }

  pose(p, g, dt, time) {
    const v = Math.hypot(p.vx, p.vz), J = this.j, holding = g.disc.holder === p;
    this.phase += dt * (3 + v * 1.55);
    const s = Math.sin(this.phase), k = Math.min(1, v / 6), breathe = Math.sin(time * 2.6 + this.phase * 0.02);
    // target pose; angles are forward-positive
    const o = { pitch: k * 0.24, y: 0.86 - 0.05 * k + Math.abs(Math.cos(this.phase)) * 0.09 * k, twist: s * 0.2 * k, head: -0.12 * k,
      a0: s * 1.05 * k + 0.12, a1: -s * 1.05 * k + 0.12, f0: 0.35 + k * 1.1, f1: 0.35 + k * 1.1, o0: 0.18, o1: 0.18,
      l0: -s * 0.95 * k, l1: s * 0.95 * k, k0: -0.12 - k * (0.55 + Math.cos(this.phase) * 0.65), k1: -0.12 - k * (0.55 - Math.cos(this.phase) * 0.65), roll: 0 };
    let rate = 16;
    if (k < 0.15) { o.y -= 0.05 + breathe * 0.012; o.l0 = 0.28; o.l1 = -0.12; o.k0 = -0.4; o.k1 = -0.3; }
    if (p.st === 'run' && !holding && k < 0.3 && g.phase === 'live' && p.team !== g.poss) { o.a0 = o.a1 = 0.5; o.o0 = o.o1 = 1.15; o.f0 = o.f1 = 0.4; o.y = 0.74; o.k0 = o.k1 = -0.8; o.l0 = o.l1 = 0.5; o.pitch = 0.2; }
    const mark = p.st === 'run' && g.marking(p);
    if (mark) { // wide stance, arms out, one hand high and one low, swapping
      const w = Math.sin(time * 7.5 + p.id); o.a0 = o.a1 = 0.35; o.f0 = o.f1 = 0.12; o.o0 = 1.5 + w * 0.8; o.o1 = 1.5 - w * 0.8;
      o.pitch = 0.12; o.twist = 0; o.head = 0; o.roll = w * 0.06; o.l0 = 0.45 + s * 0.3 * k; o.l1 = 0.45 - s * 0.3 * k; o.k0 = o.k1 = -0.85; o.w = 0.3; rate = 20;
    }
    if (p.st === 'air') { o.a0 = 3; o.a1 = 2.7; o.f0 = o.f1 = 0.1; o.l0 = 0.5; o.l1 = -0.5; o.k0 = -1.1; o.k1 = -0.5; o.pitch = 0; o.head = 0.35; o.y = 0.92; rate = 22; }
    if (p.st === 'dive' || p.st === 'slide') {
      o.pitch = p.st === 'dive' ? 1.32 + Math.min(0.3, Math.max(-0.3, -p.vy * 0.07)) : 1.52;
      o.a0 = 3.05; o.a1 = 2.85; o.f0 = o.f1 = 0.05; o.o0 = 0.05; o.o1 = 0.12; o.l0 = -0.2; o.l1 = 0.05; o.k0 = -0.35; o.k1 = -0.6; o.head = 0.75;
      o.y = p.st === 'dive' ? 0.6 : 0.3; o.twist = 0; rate = 26;
    }
    if (p.st === 'getup') { o.pitch = 0.75; o.y = 0.55; o.a0 = o.a1 = 0.7; o.f0 = o.f1 = 0.1; o.l0 = 1.1; o.l1 = -0.3; o.k0 = -1.6; o.k1 = -1.3; rate = 9; }
    if (holding && p.st === 'run' && k < 0.5 && g.phase !== 'goal') {
      const c = p.kind ? 0.35 + p.charge * 0.65 : 0;
      o.y = 0.78; o.l0 = 0.75; o.k0 = -0.85; o.l1 = -0.35; o.k1 = -0.35; o.pitch = 0.16;
      o.twist = 0.35 + c * 0.85; o.a0 = 1.25; o.f0 = 0.75 - c * 0.3; o.a1 = 0.4; o.f1 = 0.9; o.head = 0;
      o.x0 = 0.5 + c * 0.6; // backhand: arm across the body
    }
    if (p.throwT < 0.35) { o.twist = -0.85; o.a0 = 1.5; o.f0 = 0.05; o.x0 = -0.5; o.pitch = 0.25; o.l0 = 0.8; o.k0 = -0.7; rate = 30; }
    if (holding && p.fakeT < 0.42) { // pump fake: big wind-up, sharp jab, disc stays in the hand
      const jab = p.fakeT > 0.14; o.twist = jab ? -0.55 : 1.25; o.x0 = jab ? -0.35 : 1.1; o.a0 = 1.45; o.f0 = jab ? 0.05 : 0.6; o.pitch = 0.34; o.l0 = 1; o.k0 = -0.9; o.y = 0.72; rate = 30;
    }
    if (g.phase === 'goal' && p.st === 'run') {
      if (p.team === g.scorer) { o.a0 = 2.9 + Math.sin(time * 14 + p.id) * 0.25; o.a1 = 2.9 - Math.sin(time * 14 + p.id) * 0.25; o.f0 = o.f1 = 0.15; o.head = 0.2; o.o0 = o.o1 = 0.4; }
      else if (k < 0.2) { o.pitch = 0.45; o.a0 = o.a1 = 0.55; o.head = -0.4; }
    }
    // hands go to the disc when it comes near
    const d = g.disc;
    if (d.state === 'air' && !d.pull && g.phase === 'live' && p.st !== 'getup' && p.st !== 'slide' && p.throwT > 0.4) {
      const dx = d.x - p.x, dz = d.z - p.z, far = Math.hypot(dx, dz), y = d.y - p.y - 1.45;
      if (far < 3 && d.y - p.y < 3 && dx * (d.vx - p.vx) + dz * (d.vz - p.vz) < 0.5) {
        const yaw = Math.max(-2, Math.min(2, Math.atan2(Math.sin(Math.atan2(dz, dx) - p.face), Math.cos(Math.atan2(dz, dx) - p.face)))), lift = 1.57 + Math.atan2(y, Math.max(0.4, far));
        o.a0 = o.a1 = p.st === 'dive' ? 3 : lift; o.f0 = o.f1 = 0.05; o.o0 = o.o1 = 0.05; o.twist = p.st === 'dive' ? 0 : -yaw * 0.35; o.x0 = -yaw * 0.65 - 0.12; o.x1 = -yaw * 0.65 + 0.12; rate = 28;
      }
    }
    o.x0 ??= 0; o.x1 ??= 0; o.w ??= 0;
    const m = Math.min(1, dt * rate);
    for (const q in o) J[q] = J[q] === undefined ? o[q] : lerp(J[q], o[q], m);
    this.root.position.set(p.x, p.y, p.z); this.root.rotation.y = -p.face;
    const lean = Math.max(-0.35, Math.min(0.35, (p.vx * Math.sin(p.face) - p.vz * Math.cos(p.face)) * -0.06));
    this.body.rotation.set(lean + J.roll, 0, -J.pitch);
    // stand on the grass, not in it: lift the body until the lower sole touches the ground
    const sole = (hip, knee) => { const a = hip - J.pitch, b = a + knee; return -0.06 * Math.cos(J.pitch) - 0.36 * Math.cos(a) * Math.cos(J.w) + (0.06 * Math.sin(b) - 0.41 * Math.cos(b)) * Math.cos(J.w) - 0.125 - 0.09 * Math.abs(Math.sin(b)); };
    const low = Math.min(sole(J.l0, J.k0), sole(J.l1, J.k1)), up = p.st === 'run' || p.st === 'getup' || p.st === 'air';
    this.body.position.y = !up ? J.y : k < 0.15 || mark ? -low : Math.max(J.y, -low);
    this.chest.rotation.y = J.twist; this.head.rotation.set(0, -J.twist * 0.8, J.head);
    const [A, B] = this.arm, [L, R] = this.leg;
    A.a.rotation.set(-J.o0, J.x0, J.a0, 'YXZ'); B.a.rotation.set(J.o1, J.x1, J.a1, 'YXZ'); A.f.rotation.z = J.f0; B.f.rotation.z = J.f1;
    L.l.rotation.set(-J.w, 0, J.l0, 'XYZ'); R.l.rotation.set(J.w, 0, J.l1, 'XYZ'); L.k.rotation.z = J.k0; R.k.rotation.z = J.k1;
    if (this.tail) this.tail.rotation.z = -0.4 - k * 0.7 + s * 0.15;

    const open = g.open.has(p); this.free.visible = open; if (open) { this.free.position.set(p.x, 0.05, p.z); this.free.scale.setScalar(1 + Math.sin(time * 7) * 0.08); }
    const h = p.human; this.ring.visible = this.arrow.visible = !!h; this.cue = !!h && g.diveCue(p);
    if (h) {
      this.ring.material.color.set(this.cue ? '#ff5a1f' : PCOL[h.slot]); this.arrow.material.color.set(PCOL[h.slot]);
      // while the disc flies the ring is exactly your reach: disc shadow inside the ring means you can touch it
      const fly = g.disc.state === 'air', dive = p.st === 'dive', want = !fly ? 1 : (dive ? REACH.dive : p.st === 'air' ? REACH.air : REACH.run) / 0.92, a = dive ? REACH.ahead : 0;
      this.size = lerp(this.size || 1, want, Math.min(1, dt * 18)); this.ring.scale.setScalar(this.size * (this.cue ? 1.25 + Math.sin(time * 24) * 0.1 : 1));
      this.ring.position.set(p.x + Math.cos(p.face) * a, 0.05, p.z + Math.sin(p.face) * a);
      this.arrow.position.set(p.x, p.y + (p.st === 'dive' || p.st === 'slide' ? 1.9 : 3.2) + Math.sin(time * 5) * 0.08, p.z); this.arrow.rotation.y = time * 2;
    }
  }
  dispose(scene) { scene.remove(this.root, this.ring, this.arrow, this.free); this.root.traverse((m) => m.material?.map?.dispose()); }
}

/* ---------- the park ---------- */

function pitchTexture(kind) {
  const sand = kind === 'sand', lush = kind === 'stadium';
  const W = 2 * F.L + 24, H = 2 * F.W + 24, S = Math.min(32, Math.floor(3200 / W)), n = Math.round(F.L / 2), w4 = (2 * F.L) / n;
  return canvasTex(W * S, H * S, (c, w, h) => {
    c.fillStyle = sand ? '#edcf94' : '#4fa646'; c.fillRect(0, 0, w, h);
    const X = (x) => (x + W / 2) * S, Z = (z) => (z + H / 2) * S;
    for (let i = 0; i < n; i++) { c.fillStyle = sand ? (i % 2 ? '#f6dda6' : '#f1d498') : lush ? (i % 2 ? '#62b84f' : '#4fa544') : i % 2 ? '#60b54e' : '#5bb04b'; c.fillRect(X(-F.L + i * w4), Z(-F.W), w4 * S + 1, 2 * F.W * S); }
    // the stadium is mown in squares, the park hardly at all
    if (lush) { c.fillStyle = '#ffffff17'; const q = F.W / 3; for (let k = 0; k < 6; k += 2) c.fillRect(X(-F.L), Z(-F.W + k * q), 2 * F.L * S, q * S); }
    for (let i = 0; i < 15000; i++) { // brushy grass strokes
      c.strokeStyle = (sand ? ['#ffffff30', '#b98a4a26', '#a8783a1f'] : ['#ffffff14', '#1c5a2f1c', '#e6ff8a18'])[i % 3]; c.lineWidth = rnd(1.5, 4);
      const x = rnd(0, w), y = rnd(0, h); c.beginPath(); c.moveTo(x, y); if (sand) c.quadraticCurveTo(x + 8, y - 4, x + rnd(12, 22), y); else c.lineTo(x + rnd(-5, 5), y - rnd(8, 24)); c.stroke();
    }
    c.strokeStyle = sand ? '#2b6cb0' : '#fdfdf2'; c.lineWidth = 6; c.lineJoin = 'round';
    c.strokeRect(X(-F.L), Z(-F.W), 2 * F.L * S, 2 * F.W * S);
    c.beginPath(); for (const s of [1, -1]) { c.moveTo(X(s * F.G), Z(-F.W)); c.lineTo(X(s * F.G), Z(F.W)); } c.stroke();
    for (const s of [1, -1]) { const x = X(s * (F.G - F.BRICK)), z = Z(0); c.beginPath(); c.moveTo(x - 14, z - 14); c.lineTo(x + 14, z + 14); c.moveTo(x + 14, z - 14); c.lineTo(x - 14, z + 14); c.stroke(); }
  });
}

const board = (text, bg, fg) => new T.MeshBasicMaterial({
  map: canvasTex(768, 96, (c, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = fg; c.font = '62px "Lilita One", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 4, w - 40);
  }),
});

export class View {
  constructor(canvas) {
    const r = (this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    const small = matchMedia('(pointer: coarse)').matches;
    this.ratio = Math.min(devicePixelRatio, small ? 1.5 : 2); r.setPixelRatio(this.ratio); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
    const s = (this.scene = new T.Scene());
    s.fog = new T.Fog('#c9ebdf', 60, 150); this.skies = {};
    this.cam = new T.PerspectiveCamera(30, 1, 1, 260); this.focus = { x: 0, z: 0, d: 40 };
    s.add((this.air = new T.HemisphereLight('#dff3ff', '#6d8a4a', 1.9)));
    const sun = (this.sun = new T.DirectionalLight('#ffe9bd', 2.5)); sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 24, bottom: -24, near: 5, far: 90 }); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03;
    s.add(sun, sun.target);
    this.actors = []; this.hype = 0; this.shake = 0;
    this.placeName = 'park'; this.place = PLACES.park; this.buildPark(); this.buildFx(); this.setPlace('park');
    this.resize(); new ResizeObserver(() => this.resize()).observe(canvas);
  }

  cheaper() {
    if (this.ratio > 0.8) { this.ratio = Math.max(0.75, this.ratio * 0.8); this.r.setPixelRatio(this.ratio); this.resize(); }
    else this.sun.castShadow = false;
  }

  resize() { const c = this.r.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }

  buildPark() {
    // built again whenever the pitch size changes
    const old = this.park, s = (this.park = new T.Group()); this.scene.add(s); this.built = F.L;
    const far = new T.Mesh(new T.PlaneGeometry(400, 300).rotateX(-Math.PI / 2), toon('#4c9f45', {})); far.position.y = -0.06; far.receiveShadow = true;
    const pitch = new T.Mesh(new T.PlaneGeometry(2 * F.L + 24, 2 * F.W + 24).rotateX(-Math.PI / 2), new T.MeshToonMaterial({ gradientMap: ramp })); pitch.receiveShadow = true;
    Object.values(this.grounds || {}).forEach((t) => t.dispose()); this.grounds = {}; this.far = far; this.pitch = pitch; this.wood = group(s); this.shore = group(s);
    pitch.material.map = this.ground();
    s.add(far, pitch);
    // End zones are tinted in the colour of the team that scores there.
    this.zones = [1, -1].map((d) => {
      const m = new T.Mesh(new T.PlaneGeometry(F.L - F.G, 2 * F.W).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, opacity: 0.62, depthWrite: false }));
      m.position.set((d * (F.L + F.G)) / 2, 0.02, 0); m.renderOrder = 1; s.add(m); return m;
    });
    const cone = new T.ConeGeometry(0.28, 0.7, 12);
    for (const x of [-F.L, -F.G, F.G, F.L]) for (const z of [-F.W, F.W]) part(cone, '#ff7a1a', s, x, 0.35, z);

    // stands along the far side and behind both end zones
    const seats = [], lawn = [], arena = (this.arena = group(s)), green = (this.green = group(s)); this.brolly = group(s); this.near = group(s); this.coast = group(s);
    const stand = (cx, cz, rot, len, rows) => {
      const g = group(arena, cx, 0, cz); g.rotation.y = rot;
      for (let r = 0; r < rows; r++) {
        const h = 0.9 + r * 0.75, b = part(new T.BoxGeometry(len, h, 1.3), r % 2 ? '#c9a26b' : '#dbb77f', g, 0, h / 2, -r * 1.3, false); b.receiveShadow = true;
        for (let x = -len / 2 + 0.6; x < len / 2 - 0.4; x += 0.95) if (Math.random() < 0.86) {
          const v = new T.Vector3(x + rnd(-0.15, 0.15), h, -r * 1.3).applyAxisAngle(new T.Vector3(0, 1, 0), rot); seats.push([v.x + cx, v.y, v.z + cz, rot]);
        }
      }
      const names = [['LAYOUT OR GO HOME', '#ffd23e', '#1d1a2b'], ['SPIRIT OF THE GAME', '#1d1a2b', '#ffffff'], ['GRASS STAINS LAUNDRY', '#ff4f79', '#ffffff'], ['UP! UP! UP!', '#22b8a0', '#ffffff']];
      const n = Math.round(len / 9);
      for (let i = 0; i < n; i++) {
        const b = new T.Mesh(new T.BoxGeometry(len / n - 0.15, 1.05, 0.15), board(...names[(i + (rot ? 1 : 0)) % 4])); b.position.set(-len / 2 + (i + 0.5) * (len / n), 0.53, 1.6); b.castShadow = true; g.add(b);
      }
    };
    stand(0, -F.W - 6.5, 0, 2 * F.L - 2, 6); for (const q of [-1, 1]) stand(q * (F.L + 7.5), -1, (-q * Math.PI) / 2, 2 * F.W - 2, 4);

    // stadium: floodlight masts that glow in the evening, and a big screen
    const mast = new T.CylinderGeometry(0.22, 0.34, 17, 7), frame = new T.BoxGeometry(5, 2.6, 0.4), bulb = new T.CircleGeometry(0.42, 10); this.bulbs = new T.MeshBasicMaterial({ color: '#ffffff', fog: false });
    for (const x of [-F.L - 2, -F.L / 3, F.L / 3, F.L + 2]) {
      const m = group(arena, x, 0, -F.W - 15.5); part(mast, '#5d6478', m, 0, 8.5, 0, false); const f = group(m, 0, 17.5, 0.3); f.rotation.x = 0.35; part(frame, '#3c4154', f);
      for (let i = 0; i < 8; i++) { const b = new T.Mesh(bulb, this.bulbs); b.position.set(-1.8 + (i % 4) * 1.2, i < 4 ? 0.6 : -0.6, 0.23); f.add(b); }
    }
    const big = group(arena, 0, 0, -F.W - 16); part(new T.BoxGeometry(17, 5.6, 0.6), '#1d1a2b', big, 0, 9.6, 0); for (const x of [-6, 6]) part(mast, '#5d6478', big, x, 2, 0, false);
    const face = new T.Mesh(new T.PlaneGeometry(16, 4.7), new T.MeshBasicMaterial({ fog: false, map: canvasTex(1024, 300, (c, w, h) => { c.fillStyle = '#123a5c'; c.fillRect(0, 0, w, h); c.fillStyle = TEAMS[0].color; c.fillRect(0, 0, w / 2, h); c.fillStyle = TEAMS[1].color; c.fillRect(w / 2, 0, w / 2, h); c.fillStyle = '#fff'; c.font = '66px "Lilita One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; ['Treasure', 'Divers'].forEach((t, i) => c.fillText(t, w / 4, h / 2 - 36 + i * 74)); ['Flying', 'Flamingos'].forEach((t, i) => c.fillText(t, (3 * w) / 4, h / 2 - 36 + i * 74)); }) })); face.position.set(0, 9.6, 0.32); big.add(face);

    // park and beach: people on blankets and benches along the line, trees or palms right behind them
    const cloth = new T.BoxGeometry(2.7, 0.06, 1.9), bench = new T.BoxGeometry(2.8, 0.14, 0.7), foot = new T.BoxGeometry(0.16, 0.5, 0.6), dome = new T.SphereGeometry(1.35, 10, 5, 0, 7, 0, 1.25), stick = new T.CylinderGeometry(0.05, 0.05, 1.5, 5), wash = ['#ff4f79', '#ffd23e', '#22b8a0', '#7c4dff', '#ffffff', '#ff8a5c'];
    const spot = (x, z, rot, k) => {
      const g = group(this.near, x, 0, z); g.rotation.y = rot; const sit = k % 3 === 2, n = sit ? 3 : 2 + (k % 2);
      if (sit) { part(bench, '#b98250', g, 0, 0.5, 0); for (const q of [-1.1, 1.1]) part(foot, '#6e4527', g, q, 0.25, 0, false); } else part(cloth, wash[k % 6], g, 0, 0.04, 0, false).receiveShadow = true;
      for (let i = 0; i < n; i++) { const v = new T.Vector3((i - (n - 1) / 2) * 0.88 + rnd(-0.08, 0.08), sit ? 0.56 : 0.08, sit ? 0 : rnd(-0.35, 0.35)).applyAxisAngle(new T.Vector3(0, 1, 0), rot); lawn.push([x + v.x, v.y, z + v.z, rot]); }
      if (k % 4 < 2) { const b = group(this.brolly, x, 0, z); part(dome, wash[(k + 2) % 6], b, 0, 2.15, 0); part(stick, '#3c4154', b, 0, 1.9, 0, false); }
    };
    let k = 0;
    for (const [row, step] of [[3.6, 4.6], [6.8, 5.4]]) for (let x = -F.L + 1; x < F.L; x += step) spot(x + rnd(-0.6, 0.6), -F.W - row - rnd(0, 0.6), rnd(-0.15, 0.15), k++);
    for (const q of [-1, 1]) for (let z = -F.W + 1; z < F.W - 4; z += 6) spot(q * (F.L + 5 + rnd(0, 1)), z + rnd(-0.8, 0.8), (-q * Math.PI) / 2, k++);
    const crown = new T.IcosahedronGeometry(2.3, 1), bole = new T.CylinderGeometry(0.3, 0.45, 3.4, 8), bush = new T.IcosahedronGeometry(1, 1);
    const tree = (x, z, i) => { const t = group(green, x, 0, z); t.scale.setScalar(rnd(0.85, 1.35)); t.rotation.y = rnd(0, 6); part(bole, '#6e4527', t, 0, 1.7, 0, false); part(crown, ['#3b9d4a', '#5bb04b', '#2f8a4a', '#8cc152'][i % 4], t, 0, 4.9, 0); part(crown, ['#4cab4e', '#73b53f'][i % 2], t, 1.5, 4, 0.5).scale.setScalar(0.6); };
    for (let i = 0; i < 13; i++) { const x = -F.L - 8 + (i / 12) * (2 * F.L + 16); tree(x + rnd(-1.5, 1.5), -F.W - 11.5 - rnd(0, 4), i); if (i % 2) part(bush, '#4cab4e', green, x + 3, 0.5, -F.W - 9.6).scale.set(1.5, 0.9, 1); }
    for (const q of [-1, 1]) for (let i = 0; i < 4; i++) tree(q * (F.L + 11 + rnd(0, 3)), -F.W + 3 + i * 9, i + 1);

    // crowd: three instanced meshes, animated by how excited they are
    this.seats = { arena: seats, lawn };
    const N = Math.max(seats.length, lawn.length), m = toon('#ffffff', {});
    this.crowd = { seats, body: new T.InstancedMesh(new T.CapsuleGeometry(0.27, 0.4, 3, 8), m, N), head: new T.InstancedMesh(new T.SphereGeometry(0.23, 10, 8), m, N), arms: new T.InstancedMesh(new T.CapsuleGeometry(0.065, 0.6, 2, 6).translate(0, 0.35, 0), m, N * 2) };
    const c = new T.Color(), shirts = [TEAMS[0].color, TEAMS[1].color, '#ffd23e', '#ffffff', '#ff4f79', '#22b8a0', '#7c4dff'];
    for (const list of [seats, lawn]) for (const q of list) q.push(rnd(0, 6.28), rnd(0.7, 1.3), Math.random(), Math.cos(q[3]), -Math.sin(q[3]));
    for (let i = 0; i < N; i++) {
      this.crowd.body.setColorAt(i, c.set(shirts[Math.floor(rnd(0, 7))])); c.set(SKIN[i % 6]);
      this.crowd.head.setColorAt(i, c); this.crowd.arms.setColorAt(i * 2, c); this.crowd.arms.setColorAt(i * 2 + 1, c);
    }
    for (const k of ['body', 'head', 'arms']) { this.crowd[k].frustumCulled = false; s.add(this.crowd[k]); }

    // trees, hills, clouds
    const leaf = [new T.IcosahedronGeometry(2.6, 1), new T.ConeGeometry(2, 6, 9)], trunk = new T.CylinderGeometry(0.35, 0.5, 3, 8);
    for (let i = 0; i < 46; i++) {
      const x = -101 + i * 4.5 + rnd(-1, 1), z = -F.W - 20 - rnd(0, 12), k = rnd(0.8, 1.7), q = i % 3 === 0 ? 1 : 0;
      const t = group(this.wood, x, 0, z); t.scale.setScalar(k); part(trunk, '#6e4527', t, 0, 1.5, 0, false);
      const l = part(leaf[q], ['#2f8a4a', '#3b9d4a', '#73b53f', '#e0a03a'][Math.floor(rnd(0, 3.3))], t, 0, q ? 5 : 4.3, 0); if (!q) part(leaf[0], '#4cab4e', t, 1.4, 3.6, 0.6).scale.setScalar(0.6); l.rotation.y = rnd(0, 6);
    }
    for (let i = 0; i < 7; i++) { const h = part(new T.SphereGeometry(20, 24, 12), i % 2 ? '#7cc38a' : '#8fd09a', this.wood, -100 + i * 34, -8, -86 - (i % 3) * 8, false); h.scale.set(1.6, 1, 1); h.castShadow = false; }
    // beach: sea, palms, parasols and a few sails
    const sea = new T.Mesh(new T.PlaneGeometry(400, 130).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#2fb4d6' })), foam = new T.Mesh(new T.PlaneGeometry(400, 1.6).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#ffffff' }));
    const edge = -F.W - 33; sea.position.set(0, 0, edge - 65); foam.position.set(0, 0.02, edge); foam.userData.moves = true; this.foam = foam; this.shore.add(sea, foam);
    const frond = new T.ConeGeometry(0.5, 3.6, 4).translate(0, 1.8, 0).scale(1, 1, 0.3), stem = new T.CylinderGeometry(0.22, 0.4, 7, 7), shade = new T.ConeGeometry(2, 0.9, 8), pole = new T.CylinderGeometry(0.07, 0.07, 3, 5), sail = new T.ConeGeometry(2, 6, 3), hull = new T.BoxGeometry(5, 0.9, 1.4);
    for (let i = 0; i < 17; i++) {
      const x = -96 + i * 12 + rnd(-2, 2), t = group(this.shore, x, 0, -F.W - 19 - rnd(0, 8)); t.scale.setScalar(rnd(0.9, 1.35)); t.rotation.z = rnd(-0.14, 0.14);
      if (i % 3 === 1) { part(pole, '#ffffff', t, 0, 1.5, 0, false); part(shade, ['#ff4f79', '#ffd23e', '#22b8a0'][i % 4 % 3], t, 0, 3.1, 0); continue; }
      part(stem, '#a87a4c', t, 0, 3.5, 0, false); for (let j = 0; j < 7; j++) { const f = part(frond, j % 2 ? '#3b9d4a' : '#55b552', t, 0, 7, 0, false); f.rotation.set(0, (j / 7) * 6.28, -1.75, 'YXZ'); }
    }
    for (let i = 0; i < 9; i++) {
      const t = group(this.coast, -F.L - 4 + i * ((2 * F.L + 8) / 8) + rnd(-1.5, 1.5), 0, -F.W - 10.5 - rnd(0, 3)); t.scale.setScalar(rnd(0.8, 1.1)); t.rotation.z = rnd(-0.16, 0.16);
      part(stem, '#a87a4c', t, 0, 3.5, 0, false); for (let j = 0; j < 7; j++) { const f = part(frond, j % 2 ? '#3b9d4a' : '#55b552', t, 0, 7, 0, false); f.rotation.set(0, (j / 7) * 6.28, -1.75, 'YXZ'); }
    }
    for (let i = 0; i < 4; i++) { const b = group(this.shore, -70 + i * 44, 0, edge - 22 - (i % 2) * 14); part(hull, '#fdfdf2', b, 0, 0.5, 0, false); part(sail, i % 2 ? '#ff4f79' : '#ffffff', b, 0, 4, 0, false); }
    this.clouds = []; const cloudMat = (this.cloudMat = new T.MeshBasicMaterial({ color: this.place.cloud, fog: false }));
    for (let i = 0; i < 8; i++) {
      const g = group(s, -90 + i * 25, 25 + rnd(0, 9), -92); this.clouds.push(g);
      for (let j = 0; j < 4; j++) { const b = new T.Mesh(new T.SphereGeometry(rnd(2, 4), 12, 8), cloudMat); b.position.set(j * 3.4, rnd(-0.5, 1), 0); g.add(b); }
    }
    // near sideline: bags, bottles and a cool box
    for (let i = 0; i < 9; i++) {
      const x = (i - 4) * (F.L / 6.4) + rnd(-1, 1), z = F.W + 3.4 + rnd(0, 0.8);
      if (i % 3 === 0) { part(new T.BoxGeometry(1.2, 0.6, 0.7), '#e8483f', s, x, 0.3, z); part(new T.BoxGeometry(1.25, 0.16, 0.75), '#ffffff', s, x, 0.68, z); }
      else part(new T.CapsuleGeometry(0.28, 0.7, 4, 10).rotateZ(Math.PI / 2), TEAMS[i % 2].color, s, x, 0.28, z);
    }
    for (const q of [this.arena, this.green, this.near, this.brolly, this.coast, this.shore, this.wood]) bake(q);
    this.dress(); far.material.color.set(this.place.far); pitch.material.color.set(this.place.tint);
    // the old park goes last, so the shaders both share stay ready
    if (old) { this.warm(); this.scene.remove(old); old.traverse((m) => { m.geometry?.dispose(); if (m.material) { m.material.map?.dispose(); m.material.dispose(); } if (m.isInstancedMesh) m.dispose(); }); }
  }

  ground(q = this.place) { const k = q.turf || 'park'; return (this.grounds[k] ||= pitchTexture(k)); }
  // Who and what stands around the pitch here
  dress() {
    const q = this.place, c = this.crowd, list = this.seats[q.stands ? 'arena' : 'lawn'], at = new T.Matrix4();
    this.arena.visible = !!q.stands; this.wood.visible = !q.beach; this.green.visible = !q.stands && !q.beach; this.shore.visible = this.coast.visible = !!q.beach; this.brolly.visible = !!q.rain || !!q.beach; this.near.visible = !q.stands;
    this.bulbs.color.set(q.lights ? '#fff6c8' : '#aeb6c8');
    c.seats = list; c.body.count = c.head.count = list.length; c.arms.count = list.length * 2;
    list.forEach((s, i) => { at.makeTranslation(s[0], s[1], s[2]); c.body.setMatrixAt(i, at); c.head.setMatrixAt(i, at); });
  }

  // Same pitch, other light, sky and surroundings.
  setPlace(name) {
    const q = (this.place = PLACES[name] || PLACES.park), s = this.scene; this.placeName = name;
    s.background = this.skies[name] ||= canvasTex(8, 256, (c) => { const g = c.createLinearGradient(0, 0, 0, 256); q.sky.forEach((k, i) => g.addColorStop([0, 0.6, 1][i], k)); c.fillStyle = g; c.fillRect(0, 0, 8, 256); });
    s.fog.color.set(q.fog); this.sun.color.set(q.sun[0]); this.sun.intensity = q.sun[1]; this.air.color.set(q.air[0]); this.air.groundColor.set(q.air[1]); this.air.intensity = q.air[2];
    this.pitch.material.map = this.ground(); this.pitch.material.color.set(q.tint); this.far.material.color.set(q.far); this.cloudMat.color.set(q.cloud);
    this.dress(); this.rain.visible = !!q.rain;
    for (const k in this.grounds) if (k !== (q.turf || 'park')) { this.grounds[k].dispose(); delete this.grounds[k]; } // large pictures: keep only what is in use
  }
  // Paint the next place's ground ahead of time, so switching to it does not stutter.
  prepare(name) { if (this.built === F.L) this.r.initTexture(this.ground(PLACES[name])); }

  buildFx() {
    const s = this.scene;
    // rain: short streaks that fall around wherever the camera looks
    const drops = 420, rp = new Float32Array(drops * 6); this.drops = Array.from({ length: drops }, () => [rnd(-34, 34), rnd(0, 22), rnd(-26, 26)]);
    const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.BufferAttribute(rp, 3));
    this.rain = new T.LineSegments(rg, new T.LineBasicMaterial({ color: '#eaf4ff', transparent: true, opacity: 0.5 })); this.rain.frustumCulled = false; this.rain.visible = false; s.add(this.rain);
    // "Dive!" above a player who can only get there by diving
    const word = canvasTex(256, 112, (c) => { c.font = '84px "Lilita One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 20; c.strokeStyle = '#1d1a2b'; c.fillStyle = '#ffb02e'; c.strokeText('Dive!', 128, 58); c.fillText('Dive!', 128, 58); });
    this.calls = PCOL.map(() => { const m = new T.Sprite(new T.SpriteMaterial({ map: word, depthTest: false, fog: false })); m.renderOrder = 20; m.visible = false; s.add(m); return m; });
    this.disc = disc3d(); this.disc.scale.setScalar(1.15); s.add(this.disc);
    this.spot = new T.Mesh(new T.RingGeometry(0.75, 0.95, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false })); this.spot.renderOrder = 2; s.add(this.spot);
    this.glow = new T.Mesh(new T.CircleGeometry(0.4, 24).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#143018', transparent: true, opacity: 0.5, depthWrite: false })); this.glow.renderOrder = 2; s.add(this.glow);
    this.target = new T.Mesh(new T.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#ffe14a', transparent: true, opacity: 0.95, depthWrite: false })); this.target.renderOrder = 2; s.add(this.target);
    this.flash = { t: 9, p: null, m: new T.Mesh(new T.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, depthWrite: false })) }; this.flash.m.renderOrder = 2; this.flash.m.visible = false; s.add(this.flash.m);
    // ribbon behind the disc
    this.TN = 26; this.trailPts = [];
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(this.TN * 6), 3)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(this.TN * 8), 4));
    const idx = []; for (let i = 0; i < this.TN - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(idx);
    this.trail = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, side: T.DoubleSide, depthWrite: false })); this.trail.frustumCulled = false; s.add(this.trail);
    // aim preview dots, one set per human
    this.dots = PCOL.map((c) => { const m = new T.InstancedMesh(new T.SphereGeometry(0.13, 8, 6), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95 }), 26); m.frustumCulled = false; m.count = 0; s.add(m); return m; });
    // landing target and power bar, one set per human
    const flat = (color, o = {}) => new T.MeshBasicMaterial({ color, transparent: true, depthWrite: false, ...o });
    this.aims = PCOL.map((c) => {
      const spot = new T.Group(); spot.add(new T.Mesh(new T.RingGeometry(1.05, 1.35, 40).rotateX(-Math.PI / 2), flat(c)), new T.Mesh(new T.CircleGeometry(1.05, 40).rotateX(-Math.PI / 2), flat(c, { opacity: 0.3 })));
      const bar = new T.Group(), box = (w, h, col, z) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), flat(col, { depthTest: false, fog: false })); m.renderOrder = 10 + z; bar.add(m); return m; };
      box(3.3, 0.62, INK, 0); box(3.06, 0.38, '#ffffff', 1); const zone = box(1, 0.38, '#7ddc5a', 2), fill = box(1, 0.38, c, 3), pin = box(0.12, 0.8, INK, 4);
      spot.children.forEach((m) => (m.renderOrder = 3)); s.add(spot, bar); return { c, spot, bar, zone, fill, pin };
    });
    // confetti and turf
    this.PN = 420; this.bits = []; this.bitM = new T.InstancedMesh(new T.BoxGeometry(0.2, 0.03, 0.13), toon('#ffffff', {}), this.PN); this.bitM.frustumCulled = false; this.bitM.setColorAt(0, new T.Color()); s.add(this.bitM);
    this.tmp = new T.Object3D(); this.v3 = new T.Vector3(); this.edge = [];
  }

  burst(x, y, z, colors, n, up = 5, spread = 3, size = 1) {
    for (let i = 0; i < n; i++) {
      if (this.bits.length >= this.PN) this.bits.shift();
      this.bits.push({ x: x + rnd(-0.4, 0.4), y, z: z + rnd(-0.4, 0.4), vx: rnd(-spread, spread), vy: rnd(up * 0.4, up), vz: rnd(-spread, spread), r: rnd(0, 6), w: rnd(-9, 9), c: new T.Color(colors[i % colors.length]), life: rnd(1, 2.6), size: size * rnd(0.6, 1.4), light: size > 0.9 });
    }
  }

  // Get everything ready for the graphics card now, not at the first throw or goal.
  warm() {
    if (this.warmed === this.park) return; this.warmed = this.park;
    this.r.compile(this.scene, this.cam); this.scene.traverse((m) => { if (m.material?.map) this.r.initTexture(m.material.map); });
  }

  setGame(g) {
    this.cueing = []; if (this.built !== F.L) this.buildPark();
    for (const a of this.actors) a.dispose(this.scene);
    this.actors = g.players.map((p) => new Actor(this.scene, p)); this.trailPts = []; this.bits = []; this.focus.x = 0;
    this.warm();
  }

  event(e) {
    const p = e.p;
    // who touched it: a flash in their colour, white sparks when it was only tipped
    if (/^(catch|sky|layoutCatch|interception|layoutD|block)$/.test(e.type) && p) { const f = this.flash; f.t = 0; f.p = p; f.big = e.type === 'interception' || e.type === 'layoutD'; f.m.material.color.set(TEAMS[p.team].color); }
    if (e.type === 'slip') this.burst(p.x, 1.4, p.z, ['#cfe4ee', '#ffffff', '#7fc4ea'], 16, 4, 3, 0.7);
    if (e.type === 'tip') this.burst(p.x, 1.4, p.z, ['#ffffff', '#ffe14a'], 14, 4, 4, 0.7);
    if (e.type === 'thud') { this.burst(p.x, 0.15, p.z, this.place.beach ? ['#f6dda6', '#d9b06a', '#fff0c9'] : this.place.rain ? ['#cfe4ee', '#6b4a2a', '#ffffff'] : ['#3f8f3a', '#6b4a2a', '#7ccb55'], 22, 4, 2.4, 0.7); this.shake = Math.max(this.shake, 0.18); }
    if (e.type === 'layoutCatch' || e.type === 'layoutD') { this.shake = 0.4; this.burst(p.x, 1, p.z, ['#fff3a0', '#ffffff'], 24, 5, 4, 0.8); }
    if (e.type === 'goal') { for (let i = 0; i < 6; i++) this.burst(p.x + rnd(-6, 6), 1, p.z + rnd(-5, 5), [TEAMS[e.team].color, TEAMS[e.team].trim, '#ffd23e'], 50, 12, 4, 1.4); this.shake = 0.35; }
  }

  update(g, dt, time, { menu, calm, touch }) {
    const d = g.disc, s = this.scene, o = this.tmp;
    this.actors.forEach((a, i) => a.pose(g.players[i], g, dt, time));
    this.calls.forEach((m) => (m.visible = false)); this.cueing = [];
    this.actors.forEach((a, i) => { if (!a.cue) return; const p = g.players[i], m = this.calls[p.human.slot], k = calm ? 1 : 1 + Math.sin(time * 20) * 0.08; m.visible = true; a.arrow.visible = false; m.position.set(p.x, p.y + 4.1, p.z); m.scale.set(4.2 * k, 1.84 * k, 1); this.cueing.push(p.human.id); });
    if (this.rain.visible) {
      const a = this.rain.geometry.attributes.position, A = a.array, x0 = this.focus.x, lean = 0.09;
      this.drops.forEach((q, i) => { q[1] -= dt * 30; if (q[1] < 0) { q[1] += 22; q[0] = rnd(-34, 34); q[2] = rnd(-26, 26); } const k = i * 6, x = x0 + q[0] + q[1] * lean; A[k] = x; A[k + 1] = q[1]; A[k + 2] = A[k + 5] = q[2]; A[k + 3] = x + 0.9 * lean; A[k + 4] = q[1] + 0.9; }); a.needsUpdate = true;
    }
    if (this.shore.visible) this.foam.position.z = -F.W - 33 + Math.sin(time * 0.9) * 0.7;
    this.zones.forEach((z, i) => z.material.color.set(TEAMS[g.dir[0] === (i ? -1 : 1) ? 0 : 1].color));

    // disc: in the hand, or spinning through the air banked into its curve
    if (d.state === 'held') {
      const a = this.actors[d.holder.id]; s.updateMatrixWorld(); a.arm[0].h.getWorldPosition(this.disc.position);
      this.disc.position.y += 0.03; this.disc.rotation.set(0, 0, 0.1);
      const c = d.holder.catchT; if (c < 0.12 && this.lastDisc) this.disc.position.lerpVectors(this.lastDisc, this.disc.position, Math.min(1, c / 0.12)); // glides into the hand
    } else {
      this.disc.position.set(d.x, Math.max(0.06, d.y), d.z);
      const v = Math.hypot(d.vx, d.vz) || 1, bank = -d.curve * 0.7 * (d.state === 'air');
      (this.lastDisc ||= new T.Vector3()).copy(this.disc.position);
      this.disc.rotation.set((-d.vx / v) * bank, time * 25 * (d.state === 'air'), (-d.vz / v) * bank);
    }
    const dp = this.disc.position; this.glow.visible = d.state === 'air'; this.glow.position.set(dp.x, 0.045, dp.z);
    this.spot.visible = (d.state === 'air' && g.phase === 'live') || (d.state === 'ground' && !d.dead);
    if (this.spot.visible) {
      const e = d.state === 'air' ? d.path.at(-1) : d; this.spot.position.set(e.x, 0.055, e.z); this.spot.scale.setScalar(1 + Math.sin(time * 9) * 0.12);
      this.spot.material.color.set(g.inBounds(e.x, e.z) ? '#ffffff' : '#ff4040');
    }
    const fl = this.flash; fl.t += dt; fl.m.visible = !!fl.p && fl.t < 0.45; if (fl.m.visible) { fl.m.position.set(fl.p.x, 0.07, fl.p.z); fl.m.scale.setScalar(0.8 + (fl.t / 0.45) * (fl.big ? 2.6 : 1.5)); fl.m.material.opacity = 1 - fl.t / 0.45; }
    this.target.visible = !!g.marker; // tutorial: stand here
    if (g.marker) { this.target.position.set(g.marker.x, 0.05, g.marker.z); this.target.scale.setScalar(g.marker.r * (1 + Math.sin(time * 5) * 0.04)); }
    // trail
    if (d.state === 'air') { this.trailPts.unshift([dp.x, dp.y, dp.z]); this.trailPts.length = Math.min(this.trailPts.length, this.TN); } else this.trailPts.splice(-2);
    const P = this.trail.geometry.attributes.position, C = this.trail.geometry.attributes.color, tc = new T.Color(TEAMS[d.thrTeam || 0].color).lerp(new T.Color('#ffffff'), 0.45), n = this.trailPts.length;
    for (let i = 0; i < this.TN; i++) {
      const q = this.trailPts[Math.min(i, n - 1)] || [0, -5, 0], k = n ? Math.max(0, 1 - i / n) : 0, w = 0.27 * k;
      const v = Math.hypot(d.vx, d.vz) || 1, nx = -d.vz / v, nz = d.vx / v;
      P.setXYZ(i * 2, q[0] + nx * w, q[1], q[2] + nz * w); P.setXYZ(i * 2 + 1, q[0] - nx * w, q[1], q[2] - nz * w);
      C.setXYZW(i * 2, tc.r, tc.g, tc.b, k * 0.75); C.setXYZW(i * 2 + 1, tc.r, tc.g, tc.b, k * 0.75);
    }
    P.needsUpdate = C.needsUpdate = true;

    // aim preview
    this.dots.forEach((m) => (m.count = 0)); this.aims.forEach((a) => (a.spot.visible = a.bar.visible = false)); let reachX = null;
    const h = d.state === 'held' && d.holder.human;
    if (h && !d.holder.pending && (g.phase === 'live' || g.phase === 'pull')) {
      const m = this.dots[h.slot], p = d.holder;
      if (p.kind) {
        const v = g.preview(p), path = v.path, a = this.aims[h.slot]; let c = 0; reachX = v.spot.x;
        const col = v.lock ? '#7dff4f' : g.inBounds(v.spot.x, v.spot.z) ? a.c : '#ff4040';
        a.spot.visible = true; a.spot.position.set(v.spot.x, 0.06, v.spot.z); a.spot.scale.setScalar(v.lock ? 1.25 + Math.sin(time * 14) * 0.1 : 1); a.spot.children.forEach((q) => q.material.color.set(col)); m.material.color.set(col);
        a.bar.visible = p.held > 0.12; a.bar.position.set(p.x, 4.3, p.z); a.bar.quaternion.copy(this.cam.quaternion); a.fill.material.color.set(v.lock ? '#35c41f' : a.c);
        a.fill.scale.x = Math.max(0.01, v.power * 3.06); a.fill.position.x = -1.53 + v.power * 1.53; a.pin.position.x = -1.53 + v.power * 3.06;
        a.zone.visible = v.mark !== null; if (a.zone.visible) { const lo = Math.max(0, v.mark - 0.1), hi = Math.min(1, v.mark + 0.1); a.zone.scale.x = (hi - lo) * 3.06; a.zone.position.x = -1.53 + (lo + hi) * 1.53; }
        for (let i = 2; i < path.length && c < 26; i += 2) { const q = path[i]; o.position.set(q.x, Math.max(0.1, q.y), q.z); o.rotation.set(0, 0, 0); o.scale.setScalar(1.25 - c * 0.02); o.updateMatrix(); m.setMatrixAt(c++, o.matrix); }
        m.count = c;
      } else {
        m.material.color.set(PCOL[h.slot]);
        for (let i = 0; i < 4; i++) { const r = 1.5 + i * 0.6; o.position.set(p.x + Math.cos(p.aim) * r, 0.12, p.z + Math.sin(p.aim) * r); o.rotation.set(0, 0, 0); o.scale.setScalar(1.3 - i * 0.22); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }
        m.count = 4;
      }
      m.instanceMatrix.needsUpdate = true;
    }

    // particles
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    this.bits.forEach((b, i) => {
      b.vy -= (b.light ? 7 : 14) * dt; if (b.light) { b.vy = Math.max(b.vy, -2.2); b.vx *= 1 - dt; b.vz *= 1 - dt; }
      b.x += b.vx * dt; b.y = Math.max(0.04, b.y + b.vy * dt); b.z += b.vz * dt; b.r += b.w * dt;
      o.position.set(b.x, b.y, b.z); o.rotation.set(b.r, b.r * 0.7, 0); o.scale.setScalar(b.size * Math.min(1, b.life * 3)); o.updateMatrix(); this.bitM.setMatrixAt(i, o.matrix); this.bitM.setColorAt(i, b.c);
    });
    this.bitM.count = this.bits.length; this.bitM.instanceMatrix.needsUpdate = true; this.bitM.instanceColor.needsUpdate = true;

    // crowd
    this.hype = Math.max(0, this.hype - dt * 0.42); const H = Math.min(1, this.hype), cr = this.crowd;
    this.beat = (this.beat || 0) + dt * (3.2 + H * 2.2); // added up step by step, so a changing mood never makes them race
    // written straight into the buffers: bodies and heads only ever move up and down
    const B = cr.body.instanceMatrix.array, Hd = cr.head.instanceMatrix.array, Ar = cr.arms.instanceMatrix.array;
    for (let i = 0; i < cr.seats.length; i++) {
      const [x, y, z, , ph, sp, r, cx, sz] = cr.seats[i];
      const on = Math.max(0.05, Math.min(1, H * 1.6 - r * 0.6)), j = calm ? 0 : Math.abs(Math.sin(this.beat * sp + ph)) * on * 0.6;
      B[i * 16 + 13] = y + 0.42 + j; Hd[i * 16 + 13] = y + 1.08 + j;
      const up = on > 0.25 ? 1 : 0.001, w = 0.35 + Math.sin(this.beat * 1.6 + ph) * 0.25, ca = Math.cos(w) * up, sa = Math.sin(w) * up;
      for (let q = -1; q < 2; q += 2) { // turned to face the pitch, then tilted outwards
        const k = (i * 2 + (q > 0 ? 1 : 0)) * 16, a = -q * sa;
        Ar[k] = cx * ca; Ar[k + 1] = a; Ar[k + 2] = sz * ca; Ar[k + 4] = -cx * a; Ar[k + 5] = ca; Ar[k + 6] = -sz * a; Ar[k + 8] = -sz * up; Ar[k + 9] = 0; Ar[k + 10] = cx * up;
        Ar[k + 12] = x + cx * q * 0.27; Ar[k + 13] = y + 0.62 + j; Ar[k + 14] = z + sz * q * 0.27; Ar[k + 15] = 1;
      }
    }
    cr.body.instanceMatrix.needsUpdate = cr.head.instanceMatrix.needsUpdate = cr.arms.instanceMatrix.needsUpdate = true;
    this.clouds.forEach((c) => { c.position.x += dt * 0.5; if (c.position.x > 110) c.position.x = -110; });

    // broadcast camera: follow the disc, but never lose a human player
    let x0 = d.x, x1 = d.x; const see = g.active ? g.players.filter((p) => g.active.has(p.id)) : g.phase === 'pull' ? g.players : g.players.filter((p) => p.human);
    if (d.state === 'air') { const e = d.path?.at(-1); if (e) { const x = Math.max(-F.L, Math.min(F.L, e.x)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); } }
    if (reachX !== null) { const x = Math.max(-F.L, Math.min(F.L, reachX)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); } // keep the target in view
    for (const p of see) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); }
    let tx = (x0 + x1) / 2; if (d.holder && g.phase === 'live' && !g.active) tx += g.dir[d.holder.team] * 4;
    const half = Math.max(14, (x1 - x0) / 2 + 5), f = this.focus, tan = Math.tan((this.cam.fov * Math.PI) / 360);
    let dist = Math.max(33 + (F.W - 14) * 0.6, half / (tan * this.cam.aspect)); if (g.phase === 'goal' && !calm) dist *= 0.82;
    if (menu) { tx = d.x * 0.85; dist = 38; }
    if (g.star) { tx = g.star.x; dist = 21; } // replay: close on the diver
    dist = Math.min(dist, 94);
    // too narrow for everything (phone held upright)? Then your own player comes first
    const me = menu || g.active ? null : g.players.filter((p) => p.human).sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x))[0];
    if (me) { const room = Math.max(0, dist * tan * this.cam.aspect - 4); tx = Math.max(me.x - room, Math.min(me.x + room, tx)); }
    const kk = Math.min(1, dt * (g.star ? 9 : 2.6)); f.x = lerp(f.x, Math.max(6 - F.L, Math.min(F.L - 6, tx)), kk); f.d = lerp(f.d, dist, kk);
    f.z = lerp(f.z, g.star ? g.star.z : d.z * ((touch ? 0.32 : 0.12) + (F.W - 14) * 0.06), kk);
    this.shake = Math.max(0, this.shake - dt * 1.2); const sh = calm ? 0 : this.shake * 0.5;
    const el = 0.56; this.cam.position.set(f.x + rnd(-sh, sh), Math.sin(el) * f.d + rnd(-sh, sh), Math.cos(el) * f.d + f.z);
    const off = menu && this.cam.aspect > 1.2 ? -f.d * 0.17 : 0; this.cam.position.x += off; this.cam.lookAt(f.x + off, 0.5, f.z - 1.2);
    this.sun.target.position.set(f.x, 0, 0); this.sun.position.set(f.x + this.place.sun[2], this.place.sun[3], this.place.sun[4]);
    // team-mates outside the picture: where along the edge to point (0 to 1 across the screen)
    this.cam.updateMatrixWorld(); this.edge = [];
    if (!menu && !g.active && !g.star && g.phase === 'live') for (const p of g.players) {
      if (p.human || p.team !== g.poss || p === d.holder || !g.players.some((q) => q.human && q.team === p.team)) continue;
      const v = this.v3.set(p.x, 1, p.z).project(this.cam);
      if (Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02) this.edge.push({ x: (v.x + 1) / 2, y: (1 - v.y) / 2, team: p.team, far: Math.round(Math.hypot(p.x - d.x, p.z - d.z)) });
    }
    this.r.render(s, this.cam);
  }
}
