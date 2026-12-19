// Writes a finished design: Gerber and drill files, parts list, positions, pictures, and the text that Altium reads.
'use strict';
const { pads, FP } = require('./design');
const { RULES } = require('./route');
const { cuts } = require('./drc');
const { pour } = require('./pour');

const f6 = (v) => { const n = Math.round(v * 1e6); return String(n); };
const arc = 24;
function ring(x0, y0, x1, y1, r) {                      // a box with round corners, as points
  const out = []; for (const [cx, cy, a] of [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]]) for (let i = 0; i <= arc / 4; i++) { const t = (a + i * 360 / arc) * Math.PI / 180; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); } return out;
}
/** The edge of a board, with the notch for the cables when it has one. */
function outline(d) {
  const { x0, y0, x1, y1, r } = d.board, all = ring(x0, y0, x1, y1, r);
  for (const k of d.windows) if (k.open) {
    const a = k.x - k.w / 2, b = k.x + k.w / 2, t = k.y + k.h / 2, q = 1;
    const turn = (cx, cy, from, to) => Array.from({ length: 7 }, (_, i) => { const s = (from + (to - from) * i / 6) * Math.PI / 180; return [cx + q * Math.cos(s), cy + q * Math.sin(s)]; });
    all.push([a, y0], ...turn(a + q, t - q, 180, 90), ...turn(b - q, t - q, 90, 0), [b, y0]);
  }
  return all;
}
/** The closed cutouts as rings. */
const holes = (d) => d.windows.filter((k) => !k.open).map((k) => ring(k.x - k.w / 2, k.y - k.h / 2, k.x + k.w / 2, k.y + k.h / 2, k.r));

function gerbers(d, w) {
  const files = {}, all = d.parts.flatMap((p) => pads(p).map((q) => ({ ...q, part: p })));
  const file = (fn, draw, pol = 'Positive') => {
    const tools = new Map(), body = [];
    const tool = (s) => { if (!tools.has(s)) tools.set(s, 10 + tools.size); return `D${tools.get(s)}*`; };
    const g = {
      flash: (s, x, y) => body.push(tool(s), `X${f6(x)}Y${f6(y)}D03*`),
      line: (wd, x1, y1, x2, y2) => body.push(tool(`C,${wd.toFixed(4)}`), `X${f6(x1)}Y${f6(y1)}D02*`, `X${f6(x2)}Y${f6(y2)}D01*`),
      area: (pts) => { body.push('G36*', `X${f6(pts[0][0])}Y${f6(pts[0][1])}D02*`); for (const [x, y] of [...pts.slice(1), pts[0]]) body.push(`X${f6(x)}Y${f6(y)}D01*`); body.push('G37*'); },
      dark: (on) => body.push(`%LP${on ? 'D' : 'C'}*%`),
    };
    draw(g);
    return [`%TF.GenerationSoftware,Mac Deck,V4 generator*%`, `%TF.FileFunction,${fn}*%`, `%TF.FilePolarity,${pol}*%`, '%FSLAX46Y46*%', '%MOMM*%', 'G01*', '%LPD*%', ...[...tools].map(([s, n]) => `%ADD${n}${s}*%`), ...body, 'M02*', ''].join('\n');
  };
  const shape = (q, grow = 0) => q.round ? `C,${(q.w + 2 * grow).toFixed(4)}` : `R,${(q.w + 2 * grow).toFixed(4)}X${(q.h + 2 * grow).toFixed(4)}`;
  const has = (q, l) => !q.np && (q.layer === 'TB' || q.layer === l);
  const copper = (l) => (g) => {
    for (const p of pour(d, w, l)) { g.dark(true); g.area(p.outer); if (p.holes.length) { g.dark(false); p.holes.forEach(g.area); } } g.dark(true);
    for (const q of all) if (has(q, l)) g.flash(shape(q), q.x, q.y);
    for (const t of w.tracks) if (t.layer === l) g.line(t.w, t.x1, t.y1, t.x2, t.y2);
    for (const v of w.vias) g.flash(`C,${RULES.via.toFixed(4)}`, v.x, v.y);
  };
  const inner = (net) => (g) => {
    const b = d.board, e = 0.4; g.area(ring(b.x0 + e, b.y0 + e, b.x1 - e, b.y1 - e, b.r)); g.dark(false);
    for (const [x0, y0, x1, y1, r] of cuts(d, w, net)) { if (x1 - x0 < 1e-6 && y1 - y0 < 1e-6) g.flash(`C,${(2 * r).toFixed(4)}`, x0, y0); else g.area(r ? ring(x0 - r, y0 - r, x1 + r, y1 + r, r) : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]); }
    // pins of this net in holes are joined by four bridges, so they can be soldered by hand
    for (const q of all) if (q.hole && !q.np && q.net === net) { const a = q.hole[0] / 2 + 0.25, c = q.hole[1] / 2 + 0.25, o = 0.3; g.dark(false); g.area([[q.x - a - o, q.y - c - o], [q.x + a + o, q.y - c - o], [q.x + a + o, q.y + c + o], [q.x - a - o, q.y + c + o]]); g.dark(true); g.area([[q.x - a, q.y - c], [q.x + a, q.y - c], [q.x + a, q.y + c], [q.x - a, q.y + c]]); g.line(0.4, q.x - a - o - 0.1, q.y, q.x + a + o + 0.1, q.y); g.line(0.4, q.x, q.y - c - o - 0.1, q.x, q.y + c + o + 0.1); }
  };
  const mask = (l) => (g) => { for (const q of all) if (q.np || has(q, l)) g.flash(shape(q), q.x, q.y); };
  const paste = (l) => (g) => {
    for (const q of all) { if (q.hole || q.layer !== l || q.part.skip) continue;
      if (q.w > 1.4 && q.h > 1.4) { const n = q.w > 3 ? 3 : 2, m = q.h > 3 ? 3 : 2; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) g.flash(`R,${(q.w / n * 0.72).toFixed(4)}X${(q.h / m * 0.72).toFixed(4)}`, q.x + ((i + 0.5) / n - 0.5) * q.w, q.y + ((j + 0.5) / m - 0.5) * q.h); } else g.flash(shape(q), q.x, q.y); }
  };
  const silk = (l) => (g) => { for (const s of marks(d, l)) for (const [x1, y1, x2, y2] of s.lines) g.line(s.w, x1, y1, x2, y2); };
  const planes = Object.keys(d.planes); files[d.name + '-F_Cu.gbr'] = file('Copper,L1,Top', copper('T'));
  planes.forEach((n, i) => { files[`${d.name}-In${i + 1}_Cu.gbr`] = file(`Copper,L${i + 2},Inr`, inner(n)); }); files[d.name + '-B_Cu.gbr'] = file(`Copper,L${planes.length + 2},Bot`, copper('B'));
  files[d.name + '-F_Mask.gbr'] = file('Soldermask,Top', mask('T'), 'Negative'); files[d.name + '-B_Mask.gbr'] = file('Soldermask,Bot', mask('B'), 'Negative');
  files[d.name + '-F_Paste.gbr'] = file('Paste,Top', paste('T')); files[d.name + '-B_Paste.gbr'] = file('Paste,Bot', paste('B'));
  files[d.name + '-F_Silkscreen.gbr'] = file('Legend,Top', silk('T')); files[d.name + '-B_Silkscreen.gbr'] = file('Legend,Bot', silk('B'));
  files[d.name + '-Edge_Cuts.gbr'] = file('Profile,NP', (g) => { for (const r of [outline(d), ...holes(d)]) r.forEach((p, i) => { const q = r[(i + 1) % r.length]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) g.line(0.1, ...p, ...q); }); });
  for (const np of [false, true]) {
    const holes = [...all.filter((q) => q.hole && !!q.np === np), ...(np ? [] : w.vias.map((v) => ({ x: v.x, y: v.y, hole: [RULES.hole, RULES.hole] })))], by = new Map();
    for (const q of holes) { const t = Math.min(...q.hole).toFixed(3); if (!by.has(t)) by.set(t, []); by.get(t).push(q); }
    const s = [...by].sort((a, b) => a[0] - b[0]), c = (v) => v.toFixed(3);
    files[`${d.name}-${np ? 'NPTH' : 'PTH'}.drl`] = ['M48', `; ${np ? 'holes without copper' : 'holes with copper'}`, 'FMAT,2', 'METRIC', ...s.map(([t], i) => `T${i + 1}C${t}`), '%', 'G90', 'G05',
      ...s.flatMap(([t, qs], i) => [`T${i + 1}`, ...qs.map((q) => { const [a, b] = q.hole; if (Math.abs(a - b) < 1e-6) return `X${c(q.x)}Y${c(q.y)}`; const ex = (a > b ? (a - b) / 2 : 0), ey = (b > a ? (b - a) / 2 : 0); return `X${c(q.x - ex)}Y${c(q.y - ey)}G85X${c(q.x + ex)}Y${c(q.y + ey)}`; })]), 'M30', ''].join('\n');
  }
  return files;
}

// ---------------------------------------------------------------- writing on the board
const FONT = { A: '0,0 0,4 2,6 4,4 4,0|0,2 4,2', B: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|3,3 4,2 4,1 3,0 0,0', C: '4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5', D: '0,0 0,6 2,6 4,4 4,2 2,0 0,0', E: '4,0 0,0 0,6 4,6|0,3 3,3', F: '0,0 0,6 4,6|0,3 3,3', G: '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,3 2,3', H: '0,0 0,6|4,0 4,6|0,3 4,3', I: '1,0 3,0|2,0 2,6|1,6 3,6', J: '0,1 1,0 2,0 3,1 3,6', K: '0,0 0,6|4,6 0,2|1,3 4,0', L: '0,6 0,0 4,0', M: '0,0 0,6 2,4 4,6 4,0', N: '0,0 0,6 4,0 4,6', O: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0', P: '0,0 0,6 3,6 4,5 4,4 3,3 0,3', R: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|2,3 4,0', S: '0,1 1,0 3,0 4,1 4,2 3,3 1,3 0,4 0,5 1,6 3,6 4,5', T: '0,6 4,6|2,6 2,0', U: '0,6 0,1 1,0 3,0 4,1 4,6', V: '0,6 2,0 4,6', W: '0,6 1,0 2,3 3,0 4,6', X: '0,0 4,6|0,6 4,0', Y: '0,6 2,3 4,6|2,3 2,0',
  0: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0', 1: '1,5 2,6 2,0|1,0 3,0', 2: '0,5 1,6 3,6 4,5 4,4 0,0 4,0', 3: '0,6 4,6 2,4 4,2 4,1 3,0 1,0 0,1', 4: '3,0 3,6 0,2 4,2', 5: '4,6 0,6 0,3 3,3 4,2 4,1 3,0 0,0', 6: '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,2 3,3 0,3', 7: '0,6 4,6 1,0', 8: '1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3 1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3', 9: '4,3 1,3 0,4 0,5 1,6 3,6 4,5 4,1 3,0 1,0', '+': '2,1 2,5|0,3 4,3', '-': '0,3 4,3', '.': '2,0 2,0' };
/** Words as lines. On the back they are mirrored, so they can be read there. */
function words(s, x, y, h, back) {
  const u = h / 6, wide = (s.length * 5.4 - 1.4) * u, out = [];
  [...s].forEach((c, i) => { for (const st of (FONT[c] || '').split('|')) { const p = st.split(' ').filter(Boolean).map((q) => q.split(',').map(Number)).map(([a, b]) => { const q = (i * 5.4 + a) * u - wide / 2; return [x + (back ? -q : q), y + (b - 3) * u]; }); for (let j = 1; j < p.length; j++) out.push([...p[j - 1], ...p[j]]); } });
  return { lines: out, box: [x - wide / 2, y - h / 2, x + wide / 2, y + h / 2] };
}
/** The logo: a small deck with six keys, next to the name. Centered on x, y, mirrored on the back. */
function logo(x, y, h, back) {
  const u = h / 6, name = words('MAC DECK', x + 1.05 * h, y + 0.07 * h, h * 0.62), left = name.box[0] - 0.45 * h - 1.4 * h, out = [{ w: 0.1 * h, lines: name.lines }], r = 1.1 * u, x0 = left, x1 = left + 1.4 * h, y0 = y - h / 2, y1 = y + h / 2;
  const p = ring(x0, y0, x1, y1, r); out.push({ w: 0.085 * h, lines: p.map((q, i) => [...q, ...p[(i + 1) % p.length]]).filter(([a, b, c, e]) => Math.hypot(a - c, b - e) > 1e-6) });
  const s = 0.27 * h, keys = []; for (const i of [-1, 0, 1]) for (const j of [-0.5, 0.5]) { const cx = (x0 + x1) / 2 + i * 0.4 * h, cy = y + j * 0.4 * h, t = 0.07 * h; for (let k = -4; k <= 4; k++) keys.push([cx - s / 2 + t / 2, cy + k * (s - t) / 8, cx + s / 2 - t / 2, cy + k * (s - t) / 8]); }
  out.push({ w: 0.07 * h, lines: keys });
  const a = x0 - 0.1 * h, c = name.box[2] + 0.1 * h, turn = (v) => back ? 2 * x - v : v;
  return { marks: back ? out.map((m) => ({ ...m, lines: m.lines.map(([p, q, r2, t]) => [turn(p), q, turn(r2), t]) })) : out, box: [Math.min(turn(a), turn(c)), y0 - 0.1 * h, Math.max(turn(a), turn(c)), y1 + 0.1 * h] };
}
function marks(d, l) {
  const out = [], solder = d.parts.flatMap(pads).filter((q) => q.hole || q.layer === l).map((q) => [q.x - q.w / 2 - 0.24, q.y - q.h / 2 - 0.24, q.x + q.w / 2 + 0.24, q.y + q.h / 2 + 0.24]);
  const taken = [...solder], clear = (b) => b[0] > d.board.x0 + 0.4 && b[2] < d.board.x1 - 0.4 && b[1] > d.board.y0 + 0.4 && b[3] < d.board.y1 - 0.4 && !taken.some((t) => b[0] < t[2] && t[0] < b[2] && b[1] < t[3] && t[1] < b[3]) && !d.windows.some((k) => b[0] < k.x + k.w / 2 + 0.3 && b[2] > k.x - k.w / 2 - 0.3 && b[1] < k.y + k.h / 2 + 0.3 && b[3] > k.y - k.h / 2 - 0.3);
  const say = (s, spots, h) => { for (const [x, y] of spots) { const t = words(s, x, y, h, l === 'B'); const o = h > 1.2 ? 0.12 * h : 0; if (!clear([t.box[0] - o, t.box[1] - o, t.box[2] + o, t.box[3] + o])) continue; const e = h > 1 ? 0.3 : 0.12; taken.push([t.box[0] - e, t.box[1] - e, t.box[2] + e, t.box[3] + e]); out.push({ w: h > 1.5 ? 0.2 : 0.15, lines: t.lines, text: s, x, y, h }); return true; } return false; };
  const big = (p) => { const q = require('./design').court(p); return [p.x, p.y, (q.x1 - q.x0) / 2, (q.y1 - q.y0) / 2, (q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2]; };
  const mx = d.panel.x + d.panel.w / 2, s = d.panel;
  const edge = (x0, y0, x1, y1, dash = 0) => { const lines = []; for (const [a, b, c, e] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) { const n = Math.round(Math.hypot(c - a, e - b) / 0.5); let run = null, last = null; for (let i = 0; i <= n; i++) { const px = a + (c - a) * i / n, py = b + (e - b) * i / n, ok = i < n && !(dash && i % dash > dash / 2) && clear([px - 0.15, py - 0.15, px + 0.15, py + 0.15]); if (ok && !run) run = [px, py]; if (!ok && run) { lines.push([...run, ...(i === n ? [px, py] : last)]); run = null; } last = [px, py]; } } out.push({ w: 0.2, lines }); for (const [a, b, c, e] of lines) taken.push([Math.min(a, c) - 0.2, Math.min(b, e) - 0.2, Math.max(a, c) + 0.2, Math.max(b, e) + 0.2]); };
  // the blocks a deck works without: a dashed box around the parts of each, with its name. Parts of one block that lie
  // apart get a box each
  const { BLOCKS, court } = require('./design');
  for (const [k, b] of Object.entries(BLOCKS)) {
    const mine = d.parts.filter((p) => p.block === k && (p.side === l || (l === 'B' && FP[p.fp].pads.some((q) => q[5] && q[5].hole)))).map((p) => court(p));
    const heaps = [];
    for (const c of mine) {
      const near = heaps.filter((h) => h.some((o) => Math.max(o.x0 - c.x1, c.x0 - o.x1, o.y0 - c.y1, c.y0 - o.y1) < 5));
      const one = [c, ...near.flat()]; for (const h of near) heaps.splice(heaps.indexOf(h), 1); heaps.push(one);
    }
    for (const h of heaps) {
      const m = 0.8, x0 = Math.min(...h.map((c) => c.x0)) - m, y0 = Math.min(...h.map((c) => c.y0)) - m, x1 = Math.max(...h.map((c) => c.x1)) + m, y1 = Math.max(...h.map((c) => c.y1)) + m;
      edge(x0, y0, x1, y1, 3);
      const n = b.box.length * 0.4;
      say(b.box, [[(x0 + x1) / 2, y1 + 0.9], [(x0 + x1) / 2, y0 - 0.9], [x0 - n - 0.3, (y0 + y1) / 2], [x1 + n + 0.3, (y0 + y1) / 2], [x0 + n, y1 + 0.9], [x1 - n, y1 + 0.9], [x0 + n, y0 - 0.9], [x1 - n, y0 - 0.9]], 1);
    }
  }
  if (l === 'T' && d.name === 'button') {
    // the name is across from the dials
    const up = d.opt.dials.endsWith('bottom'), ly = up ? (d.windows.reduce((m, k) => Math.max(m, k.y + k.h / 2), 0) + d.board.y1) / 2 + 1 : s.y - 6.2;
    for (const h of [5.5, 4.5, 3.8]) { const g = [0, 10, -10, 20, -20].map((k) => logo(mx - 1.2 + k, ly, h)).find((q) => clear(q.box)); if (g) { out.push(...g.marks); taken.push(g.box); break; } }
    say('V4', [[s.x + s.w - 14, ly], [s.x + s.w - 22, ly]], 1.6);
    for (const e of d.dials) say(`${e.n}`, [[e.x, e.y - 9.6], [e.x, e.y + 9.4]], 1.6);
  } else if (l === 'T') {
    // the side that looks at the screen
    edge(s.x + 0.9, s.y - 0.25, s.x + s.w - 0.9, s.y + s.h + 0.25);
    const g = logo(mx - 2, s.y + s.h * 0.62, 10); out.push(...g.marks); taken.push(g.box);
    say(`SCREEN ${s.size} IN, ITS BACK ON THIS SIDE`, [[mx, s.y + s.h * 0.62 - 10], [mx, s.y + s.h * 0.62 + 10]], 1.8);
    say('SCREEN CABLE', [[s.x + (s.tail[0] + s.tail[1]) / 2, s.y + 3]], 1.6);
  } else {
    if (d.name === 'button') {
      // where the screen goes: its outline, the side of its cable and its size
      edge(s.x - 0.25, s.y - 0.25, s.x + s.w + 0.25, s.y + s.h + 0.25);
      const top = Math.max(...d.windows.map((k) => k.y + k.h / 2)), low = Math.min(...d.windows.map((k) => k.y - k.h / 2)), cx = s.x + s.cable;
      for (const h of [2.2, 1.8, 1.5, 1.2]) if (say(`SCREEN ${s.size} IN - PICTURE SIDE DOWN`, [0, 6, -6, 12, -12].flatMap((k) => [top + 3.6, (top + s.y + s.h) / 2].map((y) => [mx + k, y])), h)) break;
      say('CABLE', [[cx, (low + s.y) / 2], [cx, s.y + 1.8]], Math.min(2, (low - s.y) * 0.5));
    } else {
      for (const [x0, y0, x1, y1] of d.tail) edge(x0, y0 + 0.6, x1, y1 - 0.3, 6);
      say('SCREEN CABLE', [[s.x + (s.tail[0] + s.tail[1]) / 2, d.tail[0][1] + 5]], 1.8);
      for (const [k, y] of [[0, 10], [8, 10], [-8, 10], [0, 16], [0, 22]]) { const g = logo(mx - 2 + k, d.board.y1 - y, 4.5, true); if (clear(g.box)) { out.push(...g.marks); break; } }
    }
    const late = [];
    for (const p of d.parts) {
      if (p.side !== 'B') continue;
      const [, , w2, h2, cx, cy] = big(p), n = p.ref.length * 0.7;
      if (p.label) { const m = p.label.length * 0.54 + 0.3; for (const h of [1.2, 1]) if (say(p.label, [[cx, cy + h2 + 0.9], [cx, cy - h2 - 0.9], [cx + w2 + m, cy], [cx - w2 - m, cy], [cx + w2 + m, cy + 2], [cx - w2 - m, cy + 2], [cx + w2 + m, cy - 2], [cx - w2 - m, cy - 2], [cx, cy + h2 + 2.2], [cx, cy - h2 - 2.2], [cx - 4, cy + h2 + 0.9], [cx + 4, cy + h2 + 0.9], [cx - 4, cy - h2 - 0.9], [cx + 4, cy - h2 - 0.9]], h)) break; }
      if (p.ref === 'J3' || p.ref === 'J4') for (const q of pads(p)) if (q.name === '1' || q.name === '2') { const e = 0.9; say(q.name === '1' ? '+' : '-', [[q.x, q.y + q.h / 2 + e], [q.x, q.y - q.h / 2 - e], [q.x + q.w / 2 + e, q.y], [q.x - q.w / 2 - e, q.y]].sort((a, b) => q.name === '1' ? b[1] - a[1] : a[1] - b[1]), 1.2); }
      const named = say(p.ref, [...(FP[p.fp].body[0] > 7 ? [[cx, cy]] : []), [cx, cy + h2 + 0.6], [cx, cy - h2 - 0.6], [cx + w2 + n / 2 + 0.2, cy], [cx - w2 - n / 2 - 0.2, cy]], 1);
      if (!named) late.push([p, n, w2, h2, cx, cy]);
      // a dot at pin 1 of the chips
      if (/^(U|D|J[256])/.test(p.ref)) { const q = pads(p)[0], a = Math.sign(q.x - p.x) || 1, b = Math.sign(q.y - p.y) || 1; for (const [x, y] of [[q.x + a * (q.w / 2 + 0.45), q.y], [q.x, q.y + b * (q.h / 2 + 0.45)]]) { const bx = [x - 0.2, y - 0.2, x + 0.2, y + 0.2]; if (clear(bx)) { out.push({ w: 0.35, lines: [[x, y, x, y]] }); taken.push([bx[0] - 0.12, bx[1] - 0.12, bx[2] + 0.12, bx[3] + 0.12]); break; } } }
    }
    // no room right beside the part: a little farther along its sides, still nearer to it than to any other
    const mid = d.parts.filter((p) => p.side === 'B' && p.fp !== 'HOLE').map((p) => [p, big(p)]), off = ([, , w2, h2, x, y], a, b) => Math.hypot(Math.max(0, Math.abs(a - x) - w2), Math.max(0, Math.abs(b - y) - h2));
    for (const [p, n, w2, h2, cx, cy] of late) {
      const spots = []; for (const far of [0, 0.4, 0.8, 1.2]) for (let k = 0; k <= Math.max(w2, h2) + 1.2; k += 0.4) for (const s of k ? [k, -k] : [0]) { if (Math.abs(s) <= w2 + 1.2) spots.push([cx + s, cy + h2 + 0.6 + far], [cx + s, cy - h2 - 0.6 - far]); if (Math.abs(s) <= h2 + 0.6) spots.push([cx + w2 + n / 2 + 0.2 + far, cy + s], [cx - w2 - n / 2 - 0.2 - far, cy + s]); }
      const me = big(p); say(p.ref, spots.filter(([x, y]) => mid.every(([q, b]) => q === p || off(me, x, y) < off(b, x, y) - 0.05)), 1);
    }
  }
  return out;
}

// ---------------------------------------------------------------- lists for buying and placing
const csv = (rows) => rows.map((r) => r.map((c) => /[",]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(',')).join('\n') + '\n';
// what the parts are for, in words that help to buy the right one
const ABOUT = {
  'ESP32-S3-WROOM': 'The controller with Wi-Fi and Bluetooth, 32 MB flash, 16 MB PSRAM', 'LGA-8': 'Storage for pictures, 512 MB, soldered SD with four data wires', 'TS-1088': 'Switch, 3.9 x 3 x 2 mm', PEC11R: 'Push dial, 24 steps', USB4145: 'USB-C socket with data wires, looks out of the back, 7.5 mm high', 'S2B-PH-SM4-TB': 'Battery socket, JST PH with 2 pins', PTS645V: 'Power button for battery use, looks out of the side',
  'TSSOP-10': 'Drives the vibration motor of the key buzz', 'SM04B-SRSS-TB': 'I2C socket, Qwiic and STEMMA QT, 4 pins 1 mm apart', LED0603: 'Status light, green, 0603', 'APDS-9960': 'Light, hand and gesture sensor', 'DFN-4-SHT': 'Temperature and humidity sensor',
  'VQFN-16': 'Battery charger', 'TDFN-8': 'Battery gauge', 'SON-8C7': 'Clock that keeps the time, also while the deck is off', 'VSON-14': 'Power supply, 3.3 V', 'TSSOP-24': 'Reads 16 keys and dial contacts', 'SOIC-8': 'Four more pins for slow signals: charger and screen on', 'HTSSOP-24': 'Power supply for the inside of the screen', TC33X: 'Trimmer, 50 k, against flicker', 'PIN-2': 'Two holes for the wires of the screen lamps', 'SOD-123': 'Schottky diode, 40 V 1 A', 'SOT-23': 'Double Schottky diode', 'SOT-23-P': 'Protects against a battery wired the wrong way round', 'SOT-23-C': 'Two Schottky diodes: the clock takes 3.3 V or the battery, whichever is higher', 'MSOP-8': 'Clock that keeps the time, also while the deck is off', 'XTAL-3215': 'Crystal for the clock, 32.768 kHz, 12.5 pF', 'MSD-104031': 'Socket for a micro SD card with the pictures. Any card from 1 GB up works',
};
const VALUE = { 'Vibration motor': 'Two holes for the wires of a vibration motor: a 10 mm coin motor for 3 V, or a linear one', 'USBLC6-2SC6': 'Protects the USB socket from sparks', 'AP3032KTR-G1': 'Power supply for the screen lamps', 'MAX16054AZT+T': 'Turns presses of the power button into on and off' };
// part numbers for the small ones, as a suggestion: capacitors by Samsung, coils by Changjiang, resistors by Yageo
const SMALL = {
  'C0603 100nF': 'CL10B104KB8NNNC', 'C0603 1uF': 'CL10A105KB8NNNC', 'C0603 1uF 25V': 'CL10A105KB8NNNC', 'C0603 4.7uF': 'CL10A475KO8NNNC', 'C0603 10uF': 'CL10A106KP8NNNC', 'C0805 22uF': 'CL21A226MAYNNWE', 'C0805 22uF 25V': 'CL21A226MAYNNWE', 'C0805 1uF 50V': 'CL21B105KBFNNNE', 'C0603 10nF': 'CL10B103KB8NNNC', 'C0603 470pF': 'CL10B471KB8NNNC',
  'C0603 47pF': 'CL10C470JB8NNNC', 'C0603 22pF': 'CL10C220JB8NNNC', 'C0603 1nF': 'CL10B102KB8NNNC', 'C0603 220nF': 'CL10B224KA8NNNC', 'C0603 100nF 50V': 'CL10B104KB8NNNC', 'L4x4 1.5uH': 'FNR4020S1R5NT', 'L4x4 4.7uH': 'FNR4020S4R7MT', 'L4x4 10uH': 'FNR4020S100MT',
};
function suggest(fp, value) {
  if (fp[0] !== 'R') return SMALL[`${fp} ${value}`] || '';
  if (value === '0.82') return 'RL0603FR-070R82L';
  const [, n, u] = /^([\d.]+)([kM]?)$/.exec(value), c = u ? u.toUpperCase() : 'R'; return `RC0603FR-07${n.includes('.') ? n.replace('.', c) : n + c}L`;
}
/** The parts in groups: [{value, fp, refs, qty, about, size, mpn}]. part: its number, empty when anything of that size will do. */
function groups(d) {
  const all = new Map();
  // the same part is one line, wherever it is used. blocks: which optional blocks use some of them, and how many
  for (const p of d.parts) { if (p.skip || p.fp === 'HOLE') continue; const k = p.value + '|' + p.fp; if (!all.has(k)) all.set(k, { value: p.value, fp: p.fp, blocks: {}, needed: 0, refs: [] }); const g = all.get(k); g.refs.push(p.ref); if (p.block) g.blocks[p.block] = (g.blocks[p.block] || 0) + 1; else g.needed++; }
  const sorted = [...all.values()].sort((a, b) => kind(a) - kind(b) || amount(a.value) - amount(b.value) || a.fp.localeCompare(b.fp) || a.value.localeCompare(b.value));
  return sorted.map((g) => {
    g.block = g.needed ? '' : Object.keys(g.blocks).join(',');
    const small = /^[RC]0/.test(g.fp) || g.fp === 'L4x4', [v, volts] = g.value.split(' '), size = small ? (g.fp === 'L4x4' ? '4 x 4 mm' : g.fp.slice(1)) : '';
    const about = g.fp[0] === 'R' ? `Resistor ${v}\u03a9, 1 %, ${size}` : g.fp[0] === 'C' ? `Capacitor ${v.replace('u', '\u00b5')}, ${(volts || (parseFloat(v) >= 10 && v.endsWith('uF') ? '10V' : '16V')).replace('V', ' V')} or more, ${size}` : g.fp === 'L4x4' ? `Coil ${v.replace('u', '\u00b5')}, 1.5 A or more, ${size}` : VALUE[g.value] || ABOUT[g.fp] || (g.fp.startsWith('TE-') ? `Socket for the screen cable, ${g.fp.slice(-2)} pins, 0.5 mm, contacts at the top` : g.fp.startsWith('FH12') ? 'Socket for the ribbon between the two boards, 8 pins, 0.5 mm' : '');
    return { ...g, qty: g.refs.length, about, size, small, part: small ? suggest(g.fp, g.value) : g.fp === 'PIN-2' ? '' : g.value };
  });
}
/** Parts of a kind together: chips, transistors and diodes, coils, resistors, capacitors, connectors, switches and dials. */
const ORDER = ['U', 'Q', 'D', 'Y', 'L', 'R', 'RV', 'C', 'J', 'SW', 'S', 'ENC', 'E'];
function kind(g) { const a = /^[A-Z]+/.exec(g.refs[0])[0], i = ORDER.indexOf(a); return i < 0 ? ORDER.length : i; }
/** 4.7k, 100nF, 1M ... as a number, to sort by; anything else 0. */
function amount(v) { const m = /^(\d+(?:\.\d+)?)([pnumkMR]?)/.exec(v); if (!m) return 0; return +m[1] * ({ p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6 }[m[2]] || 1); }
/** Which optional blocks a line belongs to, in words: '' when the deck always needs some of them. */
function optional(g) { const t = (k) => require('./design').BLOCKS[k].title, keys = Object.keys(g.blocks || {}); if (!keys.length) return ''; return g.needed ? `${keys.map((k) => `${g.blocks[k]} for ${t(k)}`).join(', ')}` : keys.map(t).join(', '); }
/** What else it takes: [{value, about, qty}]. all: both boards. */
const extras = (all) => [{ value: all.screen.name, about: `Screen, ${all.screen.w} x ${all.screen.h} mm, ${all.screen.plug} pin cable`, qty: 1 }, { value: 'Ribbon cable', about: 'Between the two boards: 8 wires, 0.5 mm apart, 60 mm long, contacts on opposite sides at the two ends', qty: 1 }, ...(all.dials.length ? [{ value: 'Knob', about: 'For the dials, 6 mm shaft', qty: all.dials.length }] : []), ...((all.opt && all.opt.leave || []).includes('storage') ? [] : [{ value: 'Micro SD card', about: 'For the pictures: 1 to 32 GB, an empty one, because the deck formats it', qty: 1 }]), { value: 'LiPo battery', about: 'Only if you want to use it without a cable: 3.7 V, with protection and a JST PH plug. Compare + and - with the board first', qty: 1 }, { value: 'M2 standoff', about: `Between the two boards, ${apart(all)} mm long`, qty: 4 }, { value: 'M2 screw', about: 'For the standoffs and the case', qty: all.button.parts.filter((p) => p.fp === 'HOLE').length + 4 }];
/** From the back of the button board to the front of the main board: the screen and a thin sheet of tape or foam. */
const apart = (all) => Math.ceil((all.screen.t + 0.3) * 2) / 2;
function lists(d) {
  return {
    'parts.csv': csv([['Comment', 'Designator', 'Footprint', 'Quantity', 'Description', 'Part number', 'Optional block'], ...groups(d).map((g) => [g.value, g.refs.join(','), g.fp, g.qty, g.about, g.part, optional(g)])]),
    'positions.csv': csv([['Designator', 'Mid X', 'Mid Y', 'Layer', 'Rotation'], ...d.parts.filter((p) => !p.skip && p.fp !== 'HOLE').map((p) => [p.ref, p.x.toFixed(3) + 'mm', p.y.toFixed(3) + 'mm', p.side === 'T' ? 'Top' : 'Bottom', ((p.rot % 360) + 360) % 360])]),
  };
}

// ---------------------------------------------------------------- picture
/** Where things are in a picture of a side. */
function spot({ board: b }, side) { const m = 4; return { W: b.x1 - b.x0 + 2 * m, H: b.y1 - b.y0 + 2 * m, X: (x) => +(side === 'T' ? x - b.x0 + m : b.x1 - x + m).toFixed(3), Y: (y) => +(b.y1 - y + m).toFixed(3) }; }
/** bodies: false leaves out the parts, for the 3D view. */
function picture(d, w, side, wires = true, bodies = true) {
  const b = d.board, { W, H, X, Y } = spot(d, side);
  const poly = (r) => 'M' + r.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L') + 'z', rect = (x0, y0, x1, y1, a) => `<rect x="${Math.min(X(x0), X(x1))}" y="${Y(y1)}" width="${+(x1 - x0).toFixed(3)}" height="${+(y1 - y0).toFixed(3)}" ${a}/>`;
  let s = `<path d="${poly(outline(d))}${holes(d).map(poly).join('')}" fill="#14161a" fill-rule="evenodd" stroke="#000" stroke-width=".3"/>`;
  if (wires && w) {
    s += `<path d="${pour(d, w, side).flatMap((p) => [p.outer, ...p.holes]).map(poly).join('')}" fill="#1f2329" fill-rule="evenodd"/>`;
    for (const wd of [RULES.thin, RULES.wide]) s += `<path d="${w.tracks.filter((t) => t.layer === side && t.w === wd).map((t) => `M${X(t.x1)} ${Y(t.y1)}L${X(t.x2)} ${Y(t.y2)}`).join('')}" stroke="#39414d" stroke-width="${wd}" stroke-linecap="round" fill="none"/>`;
    s += `<path d="${w.vias.map((v) => `M${X(v.x)} ${Y(v.y)}h0`).join('')}" stroke="#4a5461" stroke-width="${RULES.via}" stroke-linecap="round"/><path d="${w.vias.map((v) => `M${X(v.x)} ${Y(v.y)}h0`).join('')}" stroke="#0b0d10" stroke-width=".3" stroke-linecap="round"/>`;
  }
  for (const p of d.parts) for (const q of pads(p)) { if (!q.np && (q.layer === 'TB' || q.layer === side)) s += q.round ? `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="${q.w / 2}" fill="#e2bd62"/>` : rect(q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2, 'fill="#e2bd62"'); if (q.hole) s += rect(q.x - q.hole[0] / 2, q.y - q.hole[1] / 2, q.x + q.hole[0] / 2, q.y + q.hole[1] / 2, `rx="${Math.min(...q.hole) / 2}" fill="#fff"`); }
  for (const p of d.parts) { if (!bodies || p.side !== side || p.skip || p.fp === 'HOLE') continue; const [bw, bh, cx = 0, cy = 0] = FP[p.fp].body, t = ((p.rot % 180) + 180) % 180 === 90, [x, y] = require('./design').onBoard(p, cx, cy), a = (t ? bh : bw) / 2, c = (t ? bw : bh) / 2; s += rect(x - a, y - c, x + a, y + c, `rx=".2" fill="${/^(SW|S\d|ENC|J)/.test(p.ref) ? '#cfd5de' : /^[RC]/.test(p.ref) ? '#5b6577' : '#16181d'}" fill-opacity=".82"`); if (p.fp === 'PEC11R') s += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="3" fill="#8d96a5"/>`; }
  for (const k of marks(d, side)) s += `<path d="${k.lines.map(([x1, y1, x2, y2]) => `M${X(x1)} ${Y(y1)}${x1 === x2 && y1 === y2 ? 'h0' : `L${X(x2)} ${Y(y2)}`}`).join('')}" stroke="#f2f4f7" stroke-width="${+k.w.toFixed(3)}" stroke-linecap="round" fill="none"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}">${s}</svg>`;
}

module.exports = { optional, apart, csv, gerbers, lists, groups, extras, picture, spot, outline, holes, ring, marks };
