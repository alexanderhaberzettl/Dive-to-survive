// On-screen controls: one panel per touch player, each with a floating stick and three buttons.
const st = {}; // id -> { mx, mz, throw, jump, dive }, buttons are { down, hit }
const R = 52; // stick travel in px
const fresh = () => ({ mx: 0, mz: 0, throw: {}, jump: {}, dive: {} });
export const isTouch = (id) => id.startsWith('touch');

export function readTouch(id) {
  const s = st[id]; if (!s) return {};
  const out = { mx: s.mx, mz: s.mz };
  // "hit" keeps a tap that began and ended between two frames
  for (const k of ['throw', 'jump', 'dive']) { out[k] = !!(s[k].down || s[k].hit); s[k].hit = false; }
  return out;
}

export function resetTouch() {
  for (const id in st) st[id] = fresh();
  document.querySelectorAll('.pad .on').forEach((e) => e.classList.remove('on'));
}

export function buildTouch(root, players) { // players: [{ id, color }]
  for (const id in st) delete st[id];
  root.innerHTML = ''; root.classList.toggle('two', players.length > 1);
  for (const { id, color } of players) {
    st[id] = fresh();
    const pad = document.createElement('div'); pad.className = 'pad'; pad.style.setProperty('--c', color);
    pad.innerHTML = '<div class="zone"><div class="base"><div class="knob"></div></div></div><div class="btns"><button data-b="jump" tabindex="-1">Jump</button><button data-b="dive" tabindex="-1">Dive</button><button data-b="throw" tabindex="-1">Throw</button></div>';
    root.append(pad); stick(pad.querySelector('.zone'), id);
    pad.querySelectorAll('button').forEach((b) => {
      const k = b.dataset.b;
      b.onpointerdown = (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* already lifted */ } st[id][k] = { down: true, hit: true }; b.classList.add('on'); };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => { st[id][k].down = false; b.classList.remove('on'); };
    });
  }
}

function stick(zone, id) {
  const base = zone.firstElementChild, knob = base.firstElementChild; let pid = null, cx = 0, cy = 0;
  const move = (e) => {
    let x = e.clientX - cx, y = e.clientY - cy; const m = Math.hypot(x, y);
    if (m > R) { x *= R / m; y *= R / m; }
    knob.style.transform = `translate(${x}px,${y}px)`;
    const on = m > R * 0.2; st[id].mx = on ? x / R : 0; st[id].mz = on ? y / R : 0;
  };
  zone.onpointerdown = (e) => {
    if (pid !== null && zone.hasPointerCapture(pid)) return;
    e.preventDefault(); pid = e.pointerId; try { zone.setPointerCapture(pid); } catch { /* already lifted */ }
    // the stick appears under the thumb
    const r = zone.getBoundingClientRect(); cx = e.clientX; cy = e.clientY;
    base.style.left = `${cx - r.left}px`; base.style.top = `${cy - r.top}px`; base.classList.add('on'); move(e);
  };
  zone.onpointermove = (e) => { if (e.pointerId === pid) move(e); };
  zone.onpointerup = zone.onpointercancel = zone.onlostpointercapture = (e) => {
    if (e.pointerId !== pid) return; pid = null; st[id].mx = st[id].mz = 0;
    knob.style.transform = base.style.left = base.style.top = ''; base.classList.remove('on');
  };
}

export function pulseTouch(root, key) { root.querySelectorAll('.btns button').forEach((b) => b.classList.toggle('pulse', b.dataset.b === key)); }

export function labelTouch(root, i, holding) {
  const p = root.children[i]; if (!p) return;
  const t = holding ? { throw: 'Throw', jump: 'High', dive: 'Fake' } : { throw: 'Switch', jump: 'Jump', dive: 'Dive' };
  p.querySelectorAll('button').forEach((b) => (b.textContent = t[b.dataset.b]));
}

// Lights up the dive button of everyone who should dive now.
export function cueTouch(root, on) { on.forEach((v, i) => root.children[i]?.querySelector('[data-b=dive]').classList.toggle('now', v)); }
