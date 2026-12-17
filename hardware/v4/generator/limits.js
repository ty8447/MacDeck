// What two common board makers can do in their standard service, and how a finished board compares with it.
// Millimeters, FR-4 with 1 oz copper, as published on the two pages below on the day below. Where a maker has several figures,
// this is the one without extra work or extra cost. [2 layers, 4 layers] where they differ, null where the page has no figure.
'use strict';
const { pads } = require('./design'), { RULES } = require('./route');
const READ = '17 December 2026', MAKERS = [['JLCPCB', 'https://jlcpcb.com/capabilities/pcb-capabilities'], ['PCBWay', 'https://www.pcbway.com/capabilities.html']];
const LIMITS = {
  wire: ['Thinnest wire', 0.1, 0.1], gap: ['Least space between wires', 0.1, 0.1], hole: ['Smallest hole with copper', 0.3, 0.2], via: ['Copper around the hole of a via', 0.075, 0.15], ring: ['Copper around the holes for pins', [0.25, 0.2], 0.254],
  slot: ['Narrowest slot with copper', [0.5, 0.35], 0.5], long: ['Slots: length divided by width', 2, 2], vias: ['Between the holes of vias', 0.2, 0.279], pins: ['Between the holes for pins', 0.45, 0.406], bare: ['From a hole without copper to copper', 0.2, null], drill: ['From the hole of a via to other copper', 0.2, null],
  edge: ['From copper to the edge of the board', 0.2, 0.25], dam: ['Black coating between two pads', 0.13, 0.114], open: ['From the opening over a pad to other copper', 0.09, null], line: ['Thinnest printed line', 0.15, 0.15], text: ['Smallest printed letters', 1, 0.8], print: ['From printing to a pad', 0.15, null],
  size: ['Longest side of the board', [670, 663], 600], across: ['Shorter side of the board', [600, 593], 508],
};
const least = (list) => list.reduce((a, b) => Math.min(a, b), Infinity);

/** d: one board, w: its wires, near and free: from drc. Returns {rows: [{id, what, ours, makers: [limit or null], most, ok}], bad: [text]}. */
function compare(d, w, { near, least: free }) {
  const { marks } = require('./out'), all = d.parts.flatMap(pads), pins = all.filter((q) => q.hole && !q.np), b = d.board, long = b.x1 - b.x0, high = b.y1 - b.y0, four = Object.keys(d.planes).length ? 1 : 0;
  const apart = (a, c) => Math.hypot(Math.max(0, Math.abs(a.x - c.x) - (a.w + c.w) / 2), Math.max(0, Math.abs(a.y - c.y) - (a.h + c.h) / 2));
  let dam = Infinity, print = Infinity; const printed = [];
  for (const l of 'TB') {
    const side = all.filter((q) => q.layer === 'TB' || q.layer === l), ms = marks(d, l); printed.push(...ms);
    side.forEach((a, i) => { for (let j = i + 1; j < side.length; j++) { const c = side[j]; if (Math.abs(a.x - c.x) > 8 || Math.abs(a.y - c.y) > 8) continue; const g = apart(a, c); if (g > 0) dam = Math.min(dam, g); } });
    for (const m of ms) for (const [x1, y1, x2, y2] of m.lines) for (const q of side) {
      const hw = q.w / 2, hh = q.h / 2; if (Math.min(x1, x2) - q.x > hw + 1 || q.x - Math.max(x1, x2) > hw + 1 || Math.min(y1, y2) - q.y > hh + 1 || q.y - Math.max(y1, y2) > hh + 1) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 0.05)); for (let i = 0; i <= n; i++) { const dx = Math.abs(x1 + (x2 - x1) * i / n - q.x), dy = Math.abs(y1 + (y2 - y1) * i / n - q.y); print = Math.min(print, (q.round ? Math.hypot(dx, dy) - hw : Math.hypot(Math.max(0, dx - hw), Math.max(0, dy - hh))) - m.w / 2); }
    }
  }
  const slots = pins.filter((q) => q.hole[0] !== q.hole[1]), ours = {
    wire: least(w.tracks.map((t) => t.w)), gap: near, hole: least([RULES.hole, ...pins.map((q) => Math.min(...q.hole))]), via: (RULES.via - RULES.hole) / 2, ring: least(pins.map((q) => Math.min(q.w - q.hole[0], q.h - q.hole[1]) / 2)),
    slot: least(slots.map((q) => Math.min(...q.hole))), long: least(slots.map((q) => Math.max(...q.hole) / Math.min(...q.hole))), vias: free.via, pins: free.pin, bare: free.bare, drill: near + (RULES.via - RULES.hole) / 2,
    edge: free.edge, dam, open: near, line: least(printed.map((m) => m.w)), text: least(printed.filter((m) => m.text).map((m) => m.h)), print, size: Math.max(long, high), across: Math.min(long, high),
  };
  const rows = [], bad = [];
  for (const [id, [what, ...makers]] of Object.entries(LIMITS)) {
    const v = ours[id], lim = makers.map((m) => Array.isArray(m) ? m[four] : m), most = id === 'size' || id === 'across'; if (!(v < (most ? Infinity : 9))) continue;
    const ok = lim.every((m) => m === null || (most ? v <= m : v >= m - 1e-4)); rows.push({ id, what, ours: +v.toFixed(most ? 1 : 3), makers: lim, most, ok });
    if (!ok) bad.push(`${what}: ${v.toFixed(3)} mm, the makers want ${lim.filter((m) => m !== null).join(' and ')}`);
  }
  return { rows, bad };
}
const sheet = (rows) => [['What (mm)', 'This board', ...MAKERS.map(([n]) => `${n}, limit`), 'Fits'], ...rows.map((r) => [r.what, r.ours, ...r.makers.map((m) => m === null ? 'not listed' : `${r.most ? 'at most' : 'at least'} ${m}`), r.ok ? 'yes' : 'NO']), [], [`Standard service for FR-4 with 1 oz copper, read on ${READ}`], ...MAKERS.map(([, u]) => [u])];
module.exports = { compare, sheet, LIMITS, MAKERS, READ };
