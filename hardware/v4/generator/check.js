// Placement checks that need no wires: nothing overlaps, nothing is outside, everything that needs a partner has one.
'use strict';
const { pads, court, hit } = require('./design');
module.exports = function check(d) {
  const bad = [], b = d.board, say = (s) => bad.push(s);
  const zones = d.keep;
  for (const side of 'TB') {
    const all = d.parts.filter((p) => p.side === side);
    all.forEach((p, i) => {
      const c = court(p), body = p.fp !== 'HOLE';
      for (const q of all.slice(i + 1)) if (hit(c, court(q))) say(`${p.ref} and ${q.ref} overlap`);
      if (side === 'B' && !['J2', 'J3', 'J5', 'H1', 'H2', 'H3', 'H4'].includes(p.ref)) for (const z of zones) if (hit(c, z)) say(`${p.ref} is ${d.name === 'button' ? 'under the screen' : 'under a cable'}`);
      if (p.fp !== 'HOLE') for (const w of d.windows) if (hit(c, { x0: w.x - w.w / 2, x1: w.x + w.w / 2, y0: w.y - w.h / 2, y1: w.y + w.h / 2 })) say(`${p.ref} is in a cutout`);
      if (body && !['J1', 'S1', 'U1'].includes(p.ref) && (c.x0 < b.x0 || c.x1 > b.x1 || c.y0 < b.y0 || c.y1 > b.y1)) say(`${p.ref} is over the edge`);
    });
  }
  // pins that go through the board against the parts on the other side
  const thru = d.parts.flatMap((p) => pads(p).filter((q) => q.hole).map((q) => [p, q])), flat = d.parts.flatMap((p) => pads(p).map((q) => [p, q]));
  for (const [p, q] of thru) for (const [r, s] of flat) if (p !== r && Math.abs(q.x - s.x) < (q.w + s.w) / 2 + 0.2 && Math.abs(q.y - s.y) < (q.h + s.h) / 2 + 0.2) say(`${p.ref}.${q.name} is too near to ${r.ref}.${s.name}`);
  for (const w of d.windows) if (!w.open) if (w.x - w.w / 2 < d.panel.active[0] || w.x + w.w / 2 > d.panel.active[0] + d.panel.active[2] || w.y - w.h / 2 < d.panel.active[1] || w.y + w.h / 2 > d.panel.active[1] + d.panel.active[3]) say('a window is outside the picture');
  const use = {};
  for (const p of d.parts) for (const n of Object.values(p.pins)) if (n) use[n] = (use[n] || 0) + 1;
  for (const [n, c] of Object.entries(use)) if (c < 2) say(`${n} goes to one pin only`);
  for (const p of d.parts) for (const n of Object.keys(p.pins)) if (!pads(p).some((q) => q.name === n)) say(`${p.ref} has no pin ${n}`);
  return [...new Set(bad)];
};
