// Ground copper over the free places of both outer sides, and the vias that tie it to the ground layer. It keeps the fast
// signals from sending and the outside from getting in. Painted with dots of 0.1 mm, then turned into outlines.
'use strict';
const { pads } = require('./design');
const { RULES } = require('./route');

const G = 0.1, GAP = 0.3, EDGE = 0.5;

/** Where ground copper may be on a side: 1 for yes. */
function paint(d, w, side) {
  const b = d.board, W = Math.round((b.x1 - b.x0) / G) + 1, H = Math.round((b.y1 - b.y0) / G) + 1, m = new Uint8Array(W * H).fill(1);
  const cut = (x1, y1, x2, y2, r, hw = 0, hh = 0) => {                // a line or a box with a border of r
    const xa = Math.min(x1, x2) - hw, xb = Math.max(x1, x2) + hw, ya = Math.min(y1, y2) - hh, yb = Math.max(y1, y2) + hh, dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy, box = hw || hh;
    for (let j = Math.max(0, Math.ceil((ya - r - b.y0) / G)); j <= Math.min(H - 1, Math.floor((yb + r - b.y0) / G)); j++) for (let i = Math.max(0, Math.ceil((xa - r - b.x0) / G)); i <= Math.min(W - 1, Math.floor((xb + r - b.x0) / G)); i++) {
      const x = b.x0 + i * G, y = b.y0 + j * G; let a, c;
      if (box) { a = Math.max(xa - x, 0, x - xb); c = Math.max(ya - y, 0, y - yb); } else { const t = l ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l)) : 0; a = x - x1 - t * dx; c = y - y1 - t * dy; }
      if (a * a + c * c < r * r) m[j * W + i] = 0;
    }
  };
  const e = Math.round(EDGE / G);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (i < e || j < e || i >= W - e || j >= H - e) m[j * W + i] = 0;
  for (const [x, y, sx, sy] of [[b.x0, b.y0, 1, 1], [b.x1, b.y0, -1, 1], [b.x0, b.y1, 1, -1], [b.x1, b.y1, -1, -1]]) for (let i = 0; i <= b.r / G; i++) for (let j = 0; j <= b.r / G; j++) if (Math.hypot(b.r - i * G, b.r - j * G) > b.r - EDGE) m[Math.round((y + sy * j * G - b.y0) / G) * W + Math.round((x + sx * i * G - b.x0) / G)] = 0;
  for (const k of d.windows) cut(k.x, k.y, k.x, k.y, EDGE, k.w / 2, k.h / 2);
  const a = d.antenna; cut((a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, (a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, 0.01, (a.x1 - a.x0) / 2, (a.y1 - a.y0) / 2);
  // also around the pads of ground: they get their own thin wires, a full sheet of copper would draw the heat from the iron
  for (const p of d.parts) for (const q of pads(p)) if (q.layer === 'TB' || q.layer === side) { const r = p.fp === 'HOLE' ? RULES.head + 0.1 : GAP; if (q.round) cut(q.x, q.y, q.x, q.y, q.w / 2 + r); else cut(q.x, q.y, q.x, q.y, r, q.w / 2, q.h / 2); }
  for (const t of w.tracks) if (t.layer === side && t.net !== 'GND') cut(t.x1, t.y1, t.x2, t.y2, t.w / 2 + GAP);
  for (const v of w.vias) if (v.net !== 'GND') cut(v.x, v.y, v.x, v.y, RULES.via / 2 + GAP);
  // nothing thinner than 0.3 mm
  const grow = (from, hit) => { const o = new Uint8Array(from.length).fill(hit ? 0 : 1); for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; let any = false; for (let y = -W; y <= W && !any; y += W) for (let x = -1; x <= 1; x++) if (from[q + x + y] === hit) { any = true; break; } if (any) o[q] = hit; } return o; };
  return { m: grow(grow(m, 0), 1), W, H };
}

/** Adds ground vias where both sides have room: a fence along the edge, then a net over the board. */
function stitch(d, w) {
  const b = d.board, A = paint(d, w, 'T'), B = paint(d, w, 'B'), { W } = A, vias = w.vias.filter((v) => v.net === 'GND').map((v) => [v.x, v.y]), n = Math.ceil((RULES.via / 2 + 0.02) / G);
  const holes = d.parts.flatMap(pads).filter((q) => q.hole), cell = (x, y) => Math.round((y - b.y0) / G) * W + Math.round((x - b.x0) / G);
  const room = (x, y) => { const c = cell(x, y); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (Math.hypot(i, j) <= n && (!A.m[c + i + j * W] || !B.m[c + i + j * W])) return false; return !w.vias.some((v) => Math.hypot(v.x - x, v.y - y) < 0.75) && !holes.some((q) => Math.hypot(q.x - x, q.y - y) < Math.max(...q.hole) / 2 + 0.7); };
  const take = (x, y, apart) => { x = +(b.x0 + Math.round((x - b.x0) / G) * G).toFixed(3); y = +(b.y0 + Math.round((y - b.y0) / G) * G).toFixed(3); if (vias.some((v) => Math.hypot(v[0] - x, v[1] - y) < apart) || !room(x, y)) return; vias.push([x, y]); w.vias.push({ x, y, net: 'GND', tie: true }); };
  const e = 1.1;
  for (let x = b.x0 + 2; x <= b.x1 - 2; x += 0.5) { take(x, b.y0 + e, 5); take(x, b.y1 - e, 5); }
  for (let y = b.y0 + 2; y <= b.y1 - 2; y += 0.5) { take(b.x0 + e, y, 5); take(b.x1 - e, y, 5); }
  for (let y = b.y0 + 2; y <= b.y1 - 2; y += 1) for (let x = b.x0 + 2; x <= b.x1 - 2; x += 1) take(x, y, 6);
  if (d.planes.GND) return;
  // without a ground layer some pieces of copper lead nowhere: leave out the vias that only join such pieces
  // counted without narrow bridges, because other programs may leave those out
  const slim = ({ m, W }) => ({ W, m: m.map((v, i) => v && m[i - 1] && m[i + 1] && m[i - W] && m[i + W] ? 1 : 0) }), ids = [A, B].map(slim).map(slim).map(pieces), key = (l, x, y) => { const i = ids[l][cell(x, y)]; return i ? l + ':' + i : ''; }, links = new Map(), good = new Set(), next = [];
  const start = (k) => { if (k && !good.has(k)) { good.add(k); next.push(k); } };
  for (const v of w.vias) if (v.net === 'GND') { const t = key(0, v.x, v.y), u = key(1, v.x, v.y); if (!v.tie) { start(t); start(u); } if (t && u) for (const [p, q] of [[t, u], [u, t]]) { if (!links.has(p)) links.set(p, []); links.get(p).push(q); } }
  for (const t of w.tracks) if (t.net === 'GND') { const n = Math.max(1, Math.round(Math.hypot(t.x2 - t.x1, t.y2 - t.y1) / G)); for (let i = 0; i <= n; i++) start(key(t.layer === 'T' ? 0 : 1, t.x1 + (t.x2 - t.x1) * i / n, t.y1 + (t.y2 - t.y1) * i / n)); }
  while (next.length) for (const q of links.get(next.pop()) || []) start(q);
  w.vias = w.vias.filter((v) => !v.tie || good.has(key(0, v.x, v.y)));
}
/** Gives every piece of copper in a painted side its own number. */
function pieces({ m, W }) {
  const ids = new Int32Array(m.length), st = []; let n = 0;
  for (let s = 0; s < m.length; s++) if (m[s] && !ids[s]) { ids[s] = ++n; st.push(s); while (st.length) { const i = st.pop(); for (const q of [i - 1, i + 1, i - W, i + W]) if (q >= 0 && q < m.length && m[q] && !ids[q]) { ids[q] = n; st.push(q); } } }
  return ids;
}

/** The finished copper of a side as rings of points: [{outer, holes}], the largest first. Pieces without a via are left out. */
function pour(d, w, side) {
  const b = d.board, sheet = paint(d, w, side), { W, H } = sheet, ids = pieces(sheet), keep = new Set();
  for (const v of w.vias) if (v.net === 'GND') { const c = ids[Math.round((v.y - b.y0) / G) * W + Math.round((v.x - b.x0) / G)]; if (c) keep.add(c); }
  // the border of every piece, with the copper always at the left
  const V = W + 1, next = new Map(), used = new Set(), ok = (i, j) => i >= 0 && j >= 0 && i < W && j < H ? (keep.has(ids[j * W + i]) ? ids[j * W + i] : 0) : 0;
  const edge = (x1, y1, x2, y2, id) => { const k = y1 * V + x1; if (!next.has(k)) next.set(k, []); next.get(k).push([y2 * V + x2, id]); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const id = ok(i, j); if (!id) continue; if (ok(i, j - 1) !== id) edge(i, j, i + 1, j, id); if (ok(i + 1, j) !== id) edge(i + 1, j, i + 1, j + 1, id); if (ok(i, j + 1) !== id) edge(i + 1, j + 1, i, j + 1, id); if (ok(i - 1, j) !== id) edge(i, j + 1, i, j, id); }
  const parts = new Map();
  for (const [k0, list] of next) while (list.length) {
    const [first, id] = list.pop(), ring = [k0]; let prev = k0, at = first;
    while (at !== k0) {
      ring.push(at); const l = next.get(at), dir = at - prev;
      // two corners that touch: turn left, so that both stay separate
      let c = l.findIndex(([q, i]) => i === id && q - at === ({ 1: V, [V]: -1, [-1]: -V, [-V]: 1 })[dir]); if (c < 0) c = l.findIndex(([, i]) => i === id);
      const [q] = l.splice(c, 1)[0]; prev = at; at = q;
    }
    const p = thin(ring.map((v) => [b.x0 + (v % V - 0.5) * G, b.y0 + (Math.floor(v / V) - 0.5) * G])); if (p.length < 3) continue;
    const size = p.reduce((s, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + (x * y2 - x2 * y) / 2; }, 0);
    if (!parts.has(id)) parts.set(id, { outer: null, holes: [], size: 0 });
    const t = parts.get(id); if (size > 0) { t.outer = p; t.size = size; } else t.holes.push(p);
  }
  return [...parts.values()].filter((t) => t.outer).sort((a, c) => c.size - a.size);
}
/** Leaves out points that change the line by less than 0.07 mm. */
function thin(p) {
  let far = 0, best = -1; p.forEach((q, i) => { const a = Math.hypot(q[0] - p[0][0], q[1] - p[0][1]); if (a > best) { best = a; far = i; } });
  const part = (a) => { const keep = new Uint8Array(a.length); keep[0] = keep[a.length - 1] = 1; const st = [[0, a.length - 1]]; while (st.length) { const [s, e] = st.pop(), [x, y] = a[s], dx = a[e][0] - x, dy = a[e][1] - y, l = Math.hypot(dx, dy) || 1; let m = 0.07, at = -1; for (let i = s + 1; i < e; i++) { const g = Math.abs((a[i][0] - x) * dy - (a[i][1] - y) * dx) / l; if (g > m) { m = g; at = i; } } if (at > 0) { keep[at] = 1; st.push([s, at], [at, e]); } } return a.filter((_, i) => keep[i]); };
  const a = part(p.slice(0, far + 1)), c = part([...p.slice(far), p[0]]); return [...a.slice(0, -1), ...c.slice(0, -1)].map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]);
}
module.exports = { pour, stitch, GAP };
