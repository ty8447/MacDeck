// Draws the copper. The main board has four layers: front (T), ground, 3.3 V, back (B). Ground and 3.3 V reach their planes
// through a via at each pad. The button board has two layers and no planes. All other wires are found on a grid of 0.1 mm. Wires may cross at first; every round makes a shared place more
// expensive, until nobody shares any.
'use strict';
const { pads, FP, onBoard } = require('./design');

const G = 0.1;                                    // grid
const RULES = { clear: 0.15, thin: 0.15, wide: 0.4, via: 0.6, hole: 0.3, edge: 0.3, holeClear: 0.25, head: 0.9 };   // head: room for the head of a screw
const WIDE = new Set(['VBUS', 'VSYS', 'VBAT', 'L1A', 'L1B', 'BL_SW', 'LED_A', 'LED_K', 'AVDD', 'BIAS_SW']);
const HALF = [RULES.thin / 2, RULES.wide / 2, RULES.via / 2];   // thin wire, wide wire, via

// How fast a shared place gets expensive. The first way is quick and does the usual boards, the others take their time.
const WAYS = [{ grow: 1.5, cap: 200, hist: 0.2, rounds: 22, loose: true }, { grow: 1.5, cap: 200, hist: 0.2, rounds: 22 }, { grow: 1.35, cap: 40, hist: 0.5, rounds: 150 }, { grow: 1.25, cap: 20, hist: 1, rounds: 150 }, { grow: 1.2, cap: 30, hist: 0.4, rounds: 220 }];

function route(d, log = () => {}) {
  const { drc } = require('./drc'); let best = null;
  for (const way of WAYS) {
    const w = attempt(d, log, way);
    w.faults = w.open.length + w.failed.length + (w.open.length || w.failed.length ? 0 : drc(d, w).bad.length);
    if (!w.faults) return w;
    if (!best || w.faults < best.faults) best = w;
  }
  return best;
}

function attempt(d, log, T) {
  const { board } = d, W = Math.round((board.x1 - board.x0) / G) + 1, H = Math.round((board.y1 - board.y0) / G) + 1, N = W * H;
  const X = (i) => board.x0 + (i % W) * G, Y = (i) => board.y0 + Math.floor(i / W) * G;
  const cell = (x, y) => Math.round((y - board.y0) / G) * W + Math.round((x - board.x0) / G);
  const id = new Map([...d.nets].map((n, i) => [n, i + 1])), all = d.parts.flatMap(pads);

  // ---- what never moves: owner per layer and kind. 0 free, n only for net n, -1 nobody
  const fixed = [0, 1].map(() => HALF.map(() => new Int16Array(N)));
  const claim = (map, i, n) => { map[i] = map[i] === 0 || map[i] === n ? n : -1; };
  const around = (x0, y0, x1, y1, r, f) => {                          // cells nearer than r to a box
    const a = Math.max(0, Math.ceil((x0 - r - board.x0) / G)), b = Math.min(W - 1, Math.floor((x1 + r - board.x0) / G));
    const c = Math.max(0, Math.ceil((y0 - r - board.y0) / G)), e = Math.min(H - 1, Math.floor((y1 + r - board.y0) / G));
    for (let j = c; j <= e; j++) for (let i = a; i <= b; i++) {
      const x = board.x0 + i * G, y = board.y0 + j * G, dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1);
      if (dx * dx + dy * dy < r * r - 1e-9) f(j * W + i);
    }
  };
  const layers = (q) => q.layer === 'TB' ? [0, 1] : [q.layer === 'T' ? 0 : 1];
  for (const q of all) {
    const n = q.np || !q.net ? -1 : id.get(q.net);
    for (const l of layers(q)) HALF.forEach((h, k) => {
      const r = q.round ? 0 : 1, hw = q.w / 2 * r, hh = q.h / 2 * r, grow = q.round ? q.w / 2 : 0;
      around(q.x - hw, q.y - hh, q.x + hw, q.y + hh, grow + h + (q.ref[0] === 'H' ? RULES.head : q.np ? RULES.holeClear : RULES.clear), (i) => claim(fixed[l][k], i, n));
    });
    // no via in a pad, and drills stay apart
    if (!q.hole) for (const l of [0, 1]) if (layers(q).includes(l)) around(q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2, RULES.hole / 2 + 0.05, (i) => { fixed[l][2][i] = -1; });
    if (q.hole) for (const l of [0, 1]) around(q.x - q.hole[0] / 2, q.y - q.hole[1] / 2, q.x + q.hole[0] / 2, q.y + q.hole[1] / 2, RULES.hole / 2 + 0.3, (i) => { fixed[l][2][i] = -1; });
  }
  for (const l of [0, 1]) HALF.forEach((h, k) => {
    const m = fixed[l][k], e = RULES.edge + h;
    for (let i = 0; i < N; i++) if (X(i) < board.x0 + e || X(i) > board.x1 - e || Y(i) < board.y0 + e || Y(i) > board.y1 - e) m[i] = -1;
    for (const w of d.windows) around(w.x - w.w / 2, w.y - w.h / 2, w.x + w.w / 2, w.y + w.h / 2, e, (i) => { m[i] = -1; });
    const a = d.antenna; around(a.x0, a.y0, a.x1, a.y1, h, (i) => { m[i] = -1; });
  });

  // ---- what moves: how many wires and vias of others are too near
  const busy = [0, 1].map(() => HALF.map(() => new Uint8Array(N)));
  const past = [0, 1].map(() => new Float32Array(N));                 // how often a place was fought over
  const disks = HALF.map((a) => HALF.map((b) => {
    const r = a + b + RULES.clear, n = Math.ceil(r / G), out = [];
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (Math.hypot(i, j) * G < r - 1e-9) out.push([i, j]);
    return out;
  }));
  const seen = new Int32Array(N); let mark = 0;
  /** Adds or removes one wire (list of cells on a layer) or via. */
  const stamp = (cells, l, kind, by) => HALF.forEach((_, k) => {
    mark++; const m = busy[l][k], disk = disks[kind][k];
    for (const c of cells) {
      const cx = c % W, cy = (c - cx) / W;
      for (const [i, j] of disk) {
        const x = cx + i, y = cy + j; if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const q = y * W + x; if (seen[q] !== mark) { seen[q] = mark; m[q] += by; }
      }
    }
  });

  // vias inside the large pads under the chips
  const solid = [];
  for (const p of d.parts) for (const [x, y] of FP[p.fp].vias || []) { const [a, b] = onBoard(p, x, y); solid.push({ x: a, y: b, net: 'GND' }); }

  // ---- what has to be connected
  const nets = [];
  for (const name of d.nets) {
    const own = all.filter((q) => q.net === name && !q.np), kind = WIDE.has(name) ? 1 : 0;
    if (name in d.planes) {
      const ep = new Map(d.parts.filter((p) => FP[p.fp].vias).map((p) => [p.ref, p]));
      for (const q of own) {
        if (q.hole) continue;
        const p = ep.get(q.ref), big = p && solid.some((v) => Math.abs(v.x - q.x) < q.w / 2 && Math.abs(v.y - q.y) < q.h / 2);
        if (big) continue;                                            // gets its vias below
        nets.push({ name, id: id.get(name), kind: Math.min(q.w, q.h) >= 0.4 ? 1 : 0, pins: [q], plane: true });
      }
    } else if (own.length > 1) nets.push({ name, id: id.get(name), kind, pins: own });
  }
  for (const v of solid) for (const l of [0, 1]) HALF.forEach((h, k) => around(v.x, v.y, v.x, v.y, RULES.via / 2 + h + RULES.clear, (i) => claim(fixed[l][k], i, id.get('GND'))));

  const span = (n) => { const x = n.pins.map((p) => p.x), y = n.pins.map((p) => p.y); return Math.max(...x) - Math.min(...x) + Math.max(...y) - Math.min(...y); };
  nets.sort((a, b) => (b.plane ? 1 : 0) - (a.plane ? 1 : 0) || b.kind - a.kind || span(a) - span(b));

  // ---- search
  const cost = [0, 1].map(() => new Float32Array(N)), from = [0, 1].map(() => new Int32Array(N)), stampOf = [0, 1].map(() => new Int32Array(N)), shut = [0, 1].map(() => new Int32Array(N));
  let run = 0; const heap = new Heap();
  const inside = (q) => { const out = []; if (q.round) { around(q.x, q.y, q.x, q.y, q.w / 2 - 0.2, (i) => out.push(i)); return out; } around(q.x - q.w / 2 + 0.05, q.y - q.h / 2 + 0.05, q.x + q.w / 2 - 0.05, q.y + q.h / 2 - 0.05, 1e-3, (i) => out.push(i)); if (!out.length) out.push(cell(q.x, q.y)); return out; };
  let nearby = () => [];
  const VIA = 14, STEP = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

  // above 1 the search runs towards its goal and takes a way that is good enough, which is many times faster
  const HURRY = 1.2;
  function find(net, starts, goals, box, press, crowd) {
    // starts: [layer, cell], goals: Set per layer, or null for "any place with room for a via"
    run++; heap.clear();
    const vias = goals ? null : nearby(net), apart = (i) => vias.every((v) => { const a = v % W, b = i % W, e = Math.hypot(a - b, (v - a) / W - (i - b) / W) * G; return e < 1e-6 || e >= RULES.hole + 0.3; });
    const k = net.kind, guess = box ? (i) => { const x = i % W, y = (i - x) / W, dx = Math.max(box[0] - x, 0, x - box[2]), dy = Math.max(box[1] - y, 0, y - box[3]); return (dx > dy ? dx + 0.414 * dy : dy + 0.414 * dx) * HURRY; } : () => 0;
    const free = (l, i, kind) => { const o = fixed[l][kind][i]; return o === 0 || o === net.id; };
    const extra = (l, i, kind) => { const b = busy[l][kind][i]; return b ? press * b * (1 + past[l][i]) : past[l][i] * T.hist; };
    const put = (l, i, c, p) => { if (shut[l][i] !== run && (stampOf[l][i] !== run || c < cost[l][i] - 1e-4)) { stampOf[l][i] = run; cost[l][i] = c; from[l][i] = p; heap.push(c + guess(i), l * N + i); } };
    for (const [l, i] of starts) put(l, i, 0, -1);
    while (heap.size) {
      const key = heap.pop(), l = key >= N ? 1 : 0, i = key - l * N, c = cost[l][i];
      if (shut[l][i] === run) continue; shut[l][i] = run;          // every place is looked at once
      const viaOk = free(0, i, 2) && free(1, i, 2);
      if (goals ? goals[l].has(i) : viaOk && (crowd || !busy[0][2][i] && !busy[1][2][i]) && apart(i)) return trace(l, i);
      const x = i % W;
      for (const [a, b, s] of STEP) {
        const nx = x + a; if (nx < 0 || nx >= W) continue;
        const q = i + a + b * W; if (q < 0 || q >= N) continue;
        if (!free(l, q, k) && !(goals && goals[l].has(q))) continue;
        put(l, q, c + s * (1 + extra(l, q, k)), key);
      }
      if (viaOk && goals) { const o = 1 - l; if (free(o, i, k)) put(o, i, c + VIA + (extra(0, i, 2) + extra(1, i, 2)) * 3, key); }
    }
    return null;
    function trace(l, i) { const path = []; let key = l * N + i; while (key !== -1) { const a = key >= N ? 1 : 0, b = key - a * N; path.push([a, b]); key = from[a][b]; } return path.reverse(); }
  }

  // the places in a pad where the wire keeps its distance from the pads next to it
  const clean = (net, q) => { if (T.loose) return inside(q); const all = inside(q), ok = all.filter((i) => layers(q).every((l) => { const o = fixed[l][net.kind][i]; return o === 0 || o === net.id; })); return ok.length ? ok : all; };

  function wire(net, press) {
    net.paths = []; net.vias = [];
    if (net.plane) {
      const l = net.pins[0].layer === 'T' ? 0 : 1, from = clean(net, net.pins[0]).map((i) => [l, i]);
      const p = find(net, from, null, null, press) || find(net, from, null, null, press, true);      // no free place: take one, the others have to move
      if (!p) return false;
      net.paths.push(p); net.vias.push(p[p.length - 1][1]);
      return true;
    }
    const left = net.pins.map((q) => ({ q, cells: clean(net, q) })), tree = [], done = [], take = (n) => { done.push(n); for (const l of layers(n.q)) for (const i of n.cells) tree.push([l, i]); };
    take(left.shift());
    while (left.length) {
      // always the pin that is nearest to what is already connected: so the search knows where to go
      let n = 0, far = Infinity; left.forEach((m, i) => { for (const k of done) { const e = Math.hypot(m.q.x - k.q.x, m.q.y - k.q.y); if (e < far) { far = e; n = i; } } });
      const to = left.splice(n, 1)[0], goals = [new Set(), new Set()], box = [W, H, 0, 0];
      for (const i of to.cells) { for (const l of layers(to.q)) goals[l].add(i); const x = i % W, y = (i - x) / W; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
      const p = find(net, tree, goals, box, press);
      if (!p) return false;
      take(to);
      for (const s of p) tree.push(s);
      for (let j = 1; j < p.length; j++) if (p[j][0] !== p[j - 1][0]) net.vias.push(p[j][1]);
      net.paths.push(p);
    }
    return true;
  }
  const lay = (net, by) => {
    for (const l of [0, 1]) { const cells = [...new Set(net.paths.flatMap((p) => p.filter((s) => s[0] === l).map((s) => s[1])))]; if (cells.length) stamp(cells, l, net.kind, by); }
    if (net.vias.length) for (const l of [0, 1]) stamp([...new Set(net.vias)], l, 2, by);
  };
  // wires to the same plane do not disturb each other: take the neighbors away while one is looked at
  for (const n of nets) n.group = n.plane ? nets.filter((m) => m.plane && m.name === n.name && Math.hypot(m.pins[0].x - n.pins[0].x, m.pins[0].y - n.pins[0].y) < 8) : [n];
  const alone = (net, f) => { const g = net.group.filter((m) => m.paths && m.paths.length); g.forEach((m) => lay(m, -1)); const out = f(); if (!g.includes(net)) g.push(net); g.filter((m) => m.paths && m.paths.length).forEach((m) => lay(m, 1)); return out; };
  nearby = (net) => [...net.group.filter((m) => m !== net && m.vias).flatMap((m) => m.vias), ...solid.filter((v) => v.net === net.name).map((v) => cell(v.x, v.y))];

  let press = 0.6, failed = [];
  const clash = (net) => net.paths.some((p) => p.some(([l, i]) => busy[l][net.kind][i])) || net.vias.some((i) => busy[0][2][i] || busy[1][2][i]);
  let stuck = 0, best = Infinity, shakes = 0, seed = 7; const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 1; round <= T.rounds; round++) {
    let todo = round === 1 ? nets : [];
    if (round > 1) {
      for (const n of nets) if (!n.paths.length || alone(n, () => clash(n))) todo.push(n);
      // remember where it is tight
      for (const n of todo) if (n.paths.length) alone(n, () => { for (const p of n.paths) for (const [l, i] of p) if (busy[l][n.kind][i]) past[l][i] += 1; for (const i of n.vias) for (const l of [0, 1]) if (busy[l][2][i]) past[l][i] += 1; });
    }
    stuck = todo.length < best ? 0 : stuck + 1; best = Math.min(best, todo.length);
    if (T.rounds > 22 && todo.length && todo.length <= 12 && stuck >= 3) {
      // a few wires block each other: let their neighbors move as well, in another order
      stuck = 0; const spots = [], hit = new Set(todo);
      for (const n of todo) for (const p of n.paths) alone(n, () => { for (const [l, i] of p) if (busy[l][n.kind][i]) spots.push([i % W, (i - (i % W)) / W]); });
      const few = spots.filter((_, i) => i % 4 === 0), reach = 12 + 4 * (shakes++ % 8);
      for (const n of nets) if (!hit.has(n) && n.paths.some((p) => p.some(([, i]) => few.some(([x, y]) => Math.abs((i % W) - x) < reach && Math.abs((i - (i % W)) / W - y) < reach)))) todo.push(n);
      for (let i = todo.length - 1; i > 0; i--) { const j = Math.floor(dice() * (i + 1)); [todo[i], todo[j]] = [todo[j], todo[i]]; }
    }
    log(`round ${round}: ${todo.length} of ${nets.length} nets`);
    if (round > 1 && !todo.length) break;
    failed = [];
    for (const n of todo) {
      alone(n, () => {
        if (!wire(n, press)) { failed.push(n.name + ' ' + n.pins.map((q) => q.ref + '.' + q.name).slice(0, 4).join(',')); n.paths = []; n.vias = []; }
      });
    }
    press = Math.min(press * T.grow, T.cap);
    if (failed.length && round > 3) break;
  }
  const open = nets.filter((n) => { return !n.paths.length || alone(n, () => clash(n)); }).map((n) => n.name);

  // ---- straighten: the search on the grid draws a slanted wire as a staircase of short pieces. Where there is room,
  // a stretch becomes one straight and one diagonal piece, as a person would draw it
  if (!open.length && !failed.length) for (const n of nets) if (n.paths.length) { lay(n, -1); const ends = new Set(n.paths.flatMap((p) => [p[0], p[p.length - 1]]).map(([l, i]) => l * N + i)); n.paths = n.paths.map((p) => straighten(n, p, ends)); lay(n, 1); }
  // ends: where the other wires of the net meet this one, which have to stay
  function straighten(net, p, ends) {
    const ok = (l, i) => { const o = fixed[l][net.kind][i]; return (o === 0 || o === net.id) && !busy[l][net.kind][i]; };
    // the cells from a to b, without a: diagonal first or straight first, whichever has room
    const seg = (l, a, b) => {
      const ax = a % W, ay = (a - ax) / W, bx = b % W, by = (b - bx) / W, dx = bx - ax, dy = by - ay, sx = Math.sign(dx), sy = Math.sign(dy), d = Math.min(Math.abs(dx), Math.abs(dy));
      const flat = Math.abs(dx) > Math.abs(dy) ? [sx, 0] : [0, sy], f = Math.max(Math.abs(dx), Math.abs(dy)) - d;
      for (const order of [[[sx, sy, d], [...flat, f]], [[...flat, f], [sx, sy, d]]]) {
        const out = []; let x = ax, y = ay, good = true;
        for (const [u, v, k] of order) for (let j = 0; j < k && good; j++) { x += u; y += v; const i = y * W + x; if (i !== b && !ok(l, i)) good = false; else out.push(i); }
        if (good) return out;
      }
      return null;
    };
    const out = [p[0]];
    let s = 0;
    while (s < p.length - 1) {
      let best = s + 1, cells = [p[s + 1][1]];
      if (p[s + 1][0] === p[s][0]) {
        for (let e = s + 2; e < p.length && p[e][0] === p[s][0] && e - best <= 60 && !ends.has(p[e - 1][0] * N + p[e - 1][1]); e++) { const c = seg(p[s][0], p[s][1], p[e][1]); if (c) { best = e; cells = c; } }
      }
      const l = p[best][0];
      for (const i of cells) out.push([l, i]);
      s = best;
    }
    // a shortcut can make the wire come back over itself: leave out such a loop, unless another wire meets it there
    for (let k = 0; k < out.length; k++) {
      const key = (q) => q[0] * N + q[1], j = out.findIndex((q, m) => m > k && key(q) === key(out[k]));
      if (j > k && !out.slice(k + 1, j).some((q) => ends.has(key(q)))) { out.splice(k + 1, j - k); k--; }
    }
    return out;
  }

  // ---- cells to lines
  const tracks = [], vias = solid.map((v) => ({ ...v })), key = new Set();
  for (const n of nets) {
    const w = n.kind ? RULES.wide : RULES.thin;
    for (const p of n.paths) {
      let a = 0;
      for (let i = 1; i <= p.length; i++) {
        const turn = i === p.length || p[i][0] !== p[i - 1][0] || (i - 1 > a && p[i][1] - p[i - 1][1] !== p[i - 1][1] - p[i - 2][1]);
        if (!turn) continue;
        const s = p[a], e = p[i - 1];
        if (s[1] !== e[1]) tracks.push({ layer: 'TB'[s[0]], net: n.name, w, x1: X(s[1]), y1: Y(s[1]), x2: X(e[1]), y2: Y(e[1]) });
        a = i < p.length && p[i][0] !== p[i - 1][0] ? i : i - 1;
      }
      // the wire ends in the middle of the pad, not at its border
    }
    for (const i of new Set(n.vias)) if (!key.has(i)) { key.add(i); vias.push({ x: X(i), y: Y(i), net: n.name }); }
  }
  // where a wire ends on the middle of another one, cut that one in two: programs look for ends that meet
  for (let i = 0; i < tracks.length; i++) for (const o of tracks) {
    const t = tracks[i]; if (o === t || o.net !== t.net || o.layer !== t.layer) continue;
    const a = t.x2 - t.x1, b = t.y2 - t.y1, n = Math.hypot(a, b);
    for (const [x, y] of [[o.x1, o.y1], [o.x2, o.y2]]) {
      const u = ((x - t.x1) * a + (y - t.y1) * b) / n; if (u < 0.05 || u > n - 0.05 || Math.abs((x - t.x1) * b - (y - t.y1) * a) / n > 1e-3) continue;
      tracks.push({ ...t, x1: x, y1: y }); t.x2 = x; t.y2 = y; i--; break;
    }
    if (tracks[i] !== t) break;
  }
  return { tracks, vias, failed, open: [...new Set(open)], rules: RULES };
}

/** A heap of numbers with a priority. */
class Heap {
  constructor() { this.p = new Float32Array(1 << 22); this.v = new Int32Array(1 << 22); this.size = 0; this.last = 0; }
  clear() { this.size = 0; }
  push(p, v) {
    let i = this.size++;
    if (i >= this.p.length) { const a = new Float32Array(i * 2), b = new Int32Array(i * 2); a.set(this.p); b.set(this.v); this.p = a; this.v = b; }
    while (i) { const u = (i - 1) >> 1; if (this.p[u] <= p) break; this.p[i] = this.p[u]; this.v[i] = this.v[u]; i = u; }
    this.p[i] = p; this.v[i] = v;
  }
  pop() {
    const out = this.v[0]; this.last = this.p[0];
    const p = this.p[--this.size], v = this.v[this.size]; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= this.size) break; if (c + 1 < this.size && this.p[c + 1] < this.p[c]) c++; if (this.p[c] >= p) break; this.p[i] = this.p[c]; this.v[i] = this.v[c]; i = c; }
    this.p[i] = p; this.v[i] = v;
    return out;
  }
}

module.exports = { route, RULES, WIDE };
