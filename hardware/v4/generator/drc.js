// Checks finished copper by its real shapes, without the grid of the router: distances, and that every net is one piece.
'use strict';
const { pads } = require('./design');
const { RULES } = require('./route');

const seg = (px, py, a) => { const dx = a.x2 - a.x1, dy = a.y2 - a.y1, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - a.x1) * dx + (py - a.y1) * dy) / l)) : 0; return Math.hypot(px - a.x1 - t * dx, py - a.y1 - t * dy); };
const cross = (a, b) => { const o = (x1, y1, x2, y2, x, y) => Math.sign((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)); return o(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1) * o(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2) < 0 && o(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1) * o(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2) < 0; };
const line = (a, b) => cross(a, b) ? 0 : Math.min(seg(a.x1, a.y1, b), seg(a.x2, a.y2, b), seg(b.x1, b.y1, a), seg(b.x2, b.y2, a));
/** Everything is a box with round edges (pads) or a line with a width (wires, vias). */
function gap(a, b) {
  if (a.box && b.box) return Math.hypot(Math.max(0, a.box[0] - b.box[2], b.box[0] - a.box[2]), Math.max(0, a.box[1] - b.box[3], b.box[1] - a.box[3])) - a.r - b.r;
  if (b.box) return gap(b, a);
  if (!a.box) return line(a, b) - a.r - b.r;
  const [x0, y0, x1, y1] = a.box;
  if (b.x1 >= x0 && b.x1 <= x1 && b.y1 >= y0 && b.y1 <= y1) return -1;
  return Math.min(...[[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]].map(([p, q, r, s]) => line({ x1: p, y1: q, x2: r, y2: s }, b))) - a.r - b.r;
}

/** From the border of one drill hole to the border of another. A slot is a line with the width of its drill. */
function between(a, b) {
  const [p, q] = [a, b].map(({ c: [x, y], hole: [w, h] }) => { const r = Math.min(w, h) / 2; return { x1: x - w / 2 + r, x2: x + w / 2 - r, y1: y - h / 2 + r, y2: y + h / 2 - r, r }; }); return line(p, q) - p.r - q.r;
}

function shapes(d, w) {
  const out = [];
  for (const p of d.parts) for (const q of pads(p)) {
    const s = q.round ? { x1: q.x, y1: q.y, x2: q.x, y2: q.y, r: q.w / 2 } : { box: [q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2], r: 0 };
    out.push({ ...s, net: q.np ? '' : q.net, np: q.np, layers: q.layer, what: `${q.ref}.${q.name}`, pad: true, hole: q.hole, c: [q.x, q.y] });
  }
  for (const t of w.tracks) out.push({ ...t, r: t.w / 2, layers: t.layer, what: `wire ${t.net}` });
  for (const v of w.vias) out.push({ x1: v.x, y1: v.y, x2: v.x, y2: v.y, r: RULES.via / 2, net: v.net, layers: 'TB', what: `via ${v.net}`, via: true, hole: [RULES.hole, RULES.hole], c: [v.x, v.y] });
  return out;
}

function drc(d, w) {
  const all = shapes(d, w), bad = [], e = 0.011;
  // neighbors through coarse tiles
  const tile = 4, map = new Map(), boxOf = (s) => s.box ? [s.box[0] - s.r, s.box[1] - s.r, s.box[2] + s.r, s.box[3] + s.r] : [Math.min(s.x1, s.x2) - s.r, Math.min(s.y1, s.y2) - s.r, Math.max(s.x1, s.x2) + s.r, Math.max(s.y1, s.y2) + s.r];
  all.forEach((s, i) => { const b = boxOf(s); for (let x = Math.floor((b[0] - 1) / tile); x <= Math.floor((b[2] + 1) / tile); x++) for (let y = Math.floor((b[1] - 1) / tile); y <= Math.floor((b[3] + 1) / tile); y++) { const k = x + ',' + y; if (!map.has(k)) map.set(k, []); map.get(k).push(i); } });
  const up = all.map((_, i) => i), top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, done = new Set();
  // the least distances: between wires, between drills (vias, pins), from holes without copper, to the edge, and for each net
  let near = 9; const least = { via: 9, pin: 9, bare: 9, edge: 9, net: {} }, note = (n, g, other) => { if (n && (!least.net[n] || g < least.net[n][0])) least.net[n] = [g, other]; };
  for (const list of map.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = all[list[i]], b = all[list[j]], k = list[i] * all.length + list[j]; if (done.has(k)) continue; done.add(k);
    if (a.hole && b.hole) { const g = between(a, b); least[a.pad && b.pad ? 'pin' : 'via'] = Math.min(least[a.pad && b.pad ? 'pin' : 'via'], g); if (g < (a.pad && b.pad ? 0.45 : 0.28) - 1e-6 && !(a.c[0] === b.c[0] && a.c[1] === b.c[1])) bad.push(`${a.what} and ${b.what}: drills ${g.toFixed(2)} apart at ${a.c}`); }
    if (![...a.layers].some((l) => b.layers.includes(l))) continue;
    const g = gap(a, b);
    if (a.net && a.net === b.net) { if (g <= 0) up[top(list[i])] = top(list[j]); continue; }
    if (a.pad && b.pad && a.what.split('.')[0] === b.what.split('.')[0]) continue;
    if (a.np || b.np) least.bare = Math.min(least.bare, g); else { near = Math.min(near, g); note(a.net, g, b.what); note(b.net, g, a.what); }
    if ((/^H/.test(a.what) || /^H/.test(b.what)) && g < RULES.head - e) bad.push(`${a.what} and ${b.what}: in the way of a screw head`);
    if (g < RULES.clear - e) bad.push(`${a.what} and ${b.what}: ${g.toFixed(3)} mm apart`);
  }
  // edges and windows
  const b = d.board, W = d.windows.map((q) => ({ box: [q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2], r: 0 }));
  for (const s of all) {
    const q = boxOf(s); if (!s.np) least.edge = Math.min(least.edge, q[0] - b.x0, q[1] - b.y0, b.x1 - q[2], b.y1 - q[3], ...W.map((k) => gap(k, s)));
    if (!s.np && !/^(J1\.S|S1\.)/.test(s.what) && (q[0] < b.x0 + RULES.edge - e || q[1] < b.y0 + RULES.edge - e || q[2] > b.x1 - RULES.edge + e || q[3] > b.y1 - RULES.edge + e)) bad.push(`${s.what} is too near to the edge`);
    for (const k of W) if (gap(k, s) < RULES.edge - e) bad.push(`${s.what} is too near to a cutout`);
  }
  // the planes: paint them, then see which vias and pins still reach each other
  const planes = {};
  for (const [net, name] of Object.entries(d.planes)) {
    const p = plane(d, w, net), ids = flood(p), hits = new Map();
    all.forEach((s, i) => { if (s.net !== net || !s.hole) return; const id = ids[p.at(s.c[0] + (s.pad ? s.hole[0] / 2 + 0.25 : RULES.via / 2 + 0.05), s.c[1])] || ids[p.at(s.c[0] - (s.pad ? s.hole[0] / 2 + 0.25 : RULES.via / 2 + 0.05), s.c[1])]; if (!id) { bad.push(`${s.what} does not reach its plane at ${s.c}`); return; } if (hits.has(id)) up[top(i)] = top(hits.get(id)); else hits.set(id, i); });
    planes[name] = p;
  }
  const groups = new Map();
  all.forEach((s, i) => { if (!s.net) return; if (!groups.has(s.net)) groups.set(s.net, new Map()); const g = groups.get(s.net), t = top(i); if (!g.has(t)) g.set(t, []); g.get(t).push(s.what); });
  for (const [n, g] of groups) { const withPad = [...g.values()].filter((v) => v.some((x) => !/^(wire|via) /.test(x))); if (withPad.length > 1) bad.push(`${n} is in ${withPad.length} pieces: ${withPad.slice(0, 4).map((v) => v.find((x) => !/^(wire|via) /.test(x))).join(', ')}`); }
  return { bad: [...new Set(bad)], near, least, planes };
}

/** A plane as a picture with 0.1 mm dots: 1 is copper. */
function plane(d, w, net) {
  const g = 0.1, b = d.board, W = Math.round((b.x1 - b.x0) / g) + 1, H = Math.round((b.y1 - b.y0) / g) + 1, m = new Uint8Array(W * H).fill(1);
  const cut = (x0, y0, x1, y1, r) => { for (let j = Math.max(0, Math.ceil((y0 - r - b.y0) / g)); j <= Math.min(H - 1, Math.floor((y1 + r - b.y0) / g)); j++) for (let i = Math.max(0, Math.ceil((x0 - r - b.x0) / g)); i <= Math.min(W - 1, Math.floor((x1 + r - b.x0) / g)); i++) { const x = b.x0 + i * g, y = b.y0 + j * g; if (Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)) < r) m[j * W + i] = 0; } };
  for (const c of cuts(d, w, net)) cut(...c);
  for (let i = 0; i < W * H; i++) { const x = i % W, y = (i - x) / W; if (x * g < 0.4 || y * g < 0.4 || (W - 1 - x) * g < 0.4 || (H - 1 - y) * g < 0.4) m[i] = 0; }
  return { m, W, H, at: (x, y) => Math.round((y - b.y0) / g) * W + Math.round((x - b.x0) / g) };
}
/** What is left out of a plane: boxes with a round border, [x0, y0, x1, y1, border]. */
function cuts(d, w, net) {
  const out = d.windows.map((k) => [k.x - k.w / 2, k.y - k.h / 2, k.x + k.w / 2, k.y + k.h / 2, 0.4]);
  const a = d.antenna; out.push([a.x0, a.y0, a.x1, a.y1, 0]);
  for (const p of d.parts) for (const q of pads(p)) if (q.hole && (q.np || q.net !== net)) { const r = q.np ? 0 : 0.2, hw = q.hole[0] / 2 + r, hh = q.hole[1] / 2 + r; out.push(q.round ? [q.x, q.y, q.x, q.y, hw + 0.25] : [q.x - hw, q.y - hh, q.x + hw, q.y + hh, 0.25]); }
  for (const v of w.vias) if (v.net !== net) out.push([v.x, v.y, v.x, v.y, RULES.hole / 2 + 0.25]);
  return out;
}
function flood({ m, W }) {
  const ids = new Int32Array(m.length); let n = 0; const st = [];
  for (let s = 0; s < m.length; s++) if (m[s] && !ids[s]) { ids[s] = ++n; st.push(s); while (st.length) { const i = st.pop(); for (const q of [i - 1, i + 1, i - W, i + W]) if (q >= 0 && q < m.length && m[q] && !ids[q]) { ids[q] = n; st.push(q); } } }
  return ids;
}
module.exports = { drc, cuts };
