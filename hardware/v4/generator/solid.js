// 3D models to print, to check that everything fits before the boards are ordered. Solids are lists of triangles in millimeters,
// the files are STL as text. Every model lies flat on the print bed.
'use strict';
const { FP, onBoard, pads } = require('./design'), { apart } = require('./out'), THICK = 1.6;

// ---------------------------------------------------------------- flat shapes with holes to triangles
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), same = (a, b) => a[0] === b[0] && a[1] === b[1];
const cuts = (a, b, c, d) => { if (same(a, c) || same(a, d) || same(b, c) || same(b, d)) return false; const p = cross(a, b, c), q = cross(a, b, d), r = cross(c, d, a), s = cross(c, d, b); return ((p >= 0 && q <= 0) || (p <= 0 && q >= 0)) && ((r >= 0 && s <= 0) || (r <= 0 && s >= 0)) && !(p === 0 && q === 0); };
/** outer: counterclockwise, holes: clockwise. Joins each hole to the outside with a cut, then clips off ears. */
function fill(outer, holes) {
  let poly = outer.slice(); const left = holes.map((h) => { let k = 0; h.forEach((p, i) => { if (p[0] < h[k][0]) k = i; }); return [...h.slice(k), ...h.slice(0, k)]; }).sort((a, b) => a[0][0] - b[0][0]);
  for (let n = 0; n < left.length; n++) {
    const h = left[n], p = h[0], near = poly.map((q, i) => [Math.hypot(q[0] - p[0], q[1] - p[1]), i]).sort((a, b) => a[0] - b[0]); let best = -1;
    for (const [, i] of near) {
      const q = poly[i], a = poly[(i + poly.length - 1) % poly.length], b = poly[(i + 1) % poly.length];
      // the way has to start into the inside of the corner at q, and to meet no edge
      if (!(cross(a, q, b) >= 0 ? cross(a, q, p) > 0 && cross(q, b, p) > 0 : cross(a, q, p) > 0 || cross(q, b, p) > 0)) continue;
      if (q[0] > p[0] || poly.some((c, k) => cuts(p, q, c, poly[(k + 1) % poly.length])) || left.slice(n).some((r) => r.some((c, k) => cuts(p, q, c, r[(k + 1) % r.length])))) continue;
      best = i; break;
    }
    if (best < 0) throw new Error('A hole of the 3D model has no way out');
    poly = [...poly.slice(0, best + 1), ...h, h[0], ...poly.slice(best)];
  }
  const out = [], at = poly.map((_, i) => i), next = (i) => at[(i + 1) % at.length], prev = (i) => at[(i + at.length - 1) % at.length];
  const ear = (i, least) => {
    const a = poly[prev(i)], b = poly[at[i]], c = poly[next(i)]; if (cross(a, b, c) <= least) return false;
    const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), y0 = Math.min(a[1], b[1], c[1]), y1 = Math.max(a[1], b[1], c[1]);
    return !at.some((k) => { const p = poly[k]; return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && !same(p, a) && !same(p, b) && !same(p, c) && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0; });
  };
  let i = 0, idle = 0;
  while (at.length > 3) {
    if (idle > at.length) throw new Error('A shape of the 3D model cannot be filled');
    if (i >= at.length) i = 0;
    if (ear(i, 1e-9)) { out.push([poly[prev(i)], poly[at[i]], poly[next(i)]]); at.splice(i, 1); idle = 0; i++; } else { i++; idle++; }
  }
  out.push(at.map((k) => poly[k])); return out;
}
/** A plate from z0 to z1. outer counterclockwise, holes clockwise. */
function plate(outer, holes, z0, z1) {
  const out = []; for (const [a, b, c] of fill(outer, holes)) out.push([[...a, z1], [...b, z1], [...c, z1]], [[...c, z0], [...b, z0], [...a, z0]]);
  for (const r of [outer, ...holes]) r.forEach((p, i) => { const q = r[(i + 1) % r.length]; out.push([[...p, z0], [...q, z0], [...q, z1]], [[...p, z0], [...q, z1], [...p, z1]]); });
  return out;
}
const R = (v) => Math.round(v * 1000) / 1000;
const arc = (x, y, r, from, n, all) => Array.from({ length: n + (all ? 0 : 1) }, (_, i) => { const t = (from + (all ? 360 : 90) * i / n) * Math.PI / 180; return [R(x + r * Math.cos(t)), R(y + r * Math.sin(t))]; });
const round = (x0, y0, x1, y1, r) => r ? [...arc(x1 - r, y1 - r, r, 0, 4), ...arc(x0 + r, y1 - r, r, 90, 4), ...arc(x0 + r, y0 + r, r, 180, 4), ...arc(x1 - r, y0 + r, r, 270, 4)] : [[R(x0), R(y0)], [R(x1), R(y0)], [R(x1), R(y1)], [R(x0), R(y1)]];
const box = (x0, y0, x1, y1, z0, z1) => plate(round(x0, y0, x1, y1, 0), [], z0, z1), tube = (x, y, r, z0, z1, n = 48) => plate(arc(x, y, r, 0, n, true), [], z0, z1);

// ---------------------------------------------------------------- the pieces
/** A board without parts, its front at z1. Holes are 0.4 mm wider, because printed ones come out narrow. */
function bare(d, z1) {
  const b = d.board, notch = d.windows.find((w) => w.open), holes = [];
  let edge = round(b.x0, b.y0, b.x1, b.y1, b.r);
  if (notch) {
    const x0 = R(notch.x - notch.w / 2), x1 = R(notch.x + notch.w / 2), y = R(notch.y + notch.h / 2), k = edge.findIndex((p, i) => p[1] === R(b.y0) && p[0] < x0 && edge[(i + 1) % edge.length][0] > x1);
    edge = [...edge.slice(0, k + 1), [x0, R(b.y0)], [x0, y], [x1, y], [x1, R(b.y0)], ...edge.slice(k + 1)];
  }
  for (const w of d.windows) if (!w.open) holes.push(round(w.x - w.w / 2, w.y - w.h / 2, w.x + w.w / 2, w.y + w.h / 2, w.r));
  for (const p of d.parts) if (p.fp === 'HOLE' || p.fp === 'PEC11R') for (const q of pads(p)) { const [w, h] = q.hole.map((v) => v + 0.4); holes.push(q.hole[0] === q.hole[1] ? arc(q.x, q.y, w / 2, 0, 16, true) : round(q.x - w / 2, q.y - h / 2, q.x + w / 2, q.y + h / 2, 0.3)); }
  return plate(edge, holes.map((h) => h.reverse()), z1 - THICK, z1);
}
/** The parts of one side as blocks, large ones only. They reach 0.2 mm into the board, so that they print as one piece. */
function blocks(d, side, z1, all) {
  const out = [];
  for (const p of d.parts) {
    const f = FP[p.fp]; if (p.side !== side || p.fp === 'HOLE' || p.fp === 'PEC11R' || !all && f.body[0] * f.body[1] < 8) continue;
    const [w, h, cx = 0, cy = 0] = f.body, [x, y] = onBoard(p, cx, cy), t = ((p.rot % 180) + 180) % 180 === 90, a = (t ? h : w) / 2, b = (t ? w : h) / 2, z = side === 'T' ? [z1 - 0.2, z1 + f.h] : [z1 - THICK - f.h, z1 - THICK + 0.2];
    out.push(...box(x - a, y - b, x + a, y + b, ...z));
  }
  return out;
}
const dial = (x, y, z) => [...box(x - 6.25, y - 6.7, x + 6.25, y + 6.7, z, z + 6.5), ...tube(x, y, 3.5, z + 6.3, z + 12.5), ...tube(x, y, 3, z + 12.3, z + 21.5)];
/** The screen with the picture as a shallow dent, its back at z0. */
function panel(s, z0) {
  const a = s.active, dent = 0.4, rim = round(s.x, s.y, s.x + s.w, s.y + s.h, 0);
  return [...plate(rim, [], z0, z0 + s.t - dent), ...plate(rim, [round(a[0], a[1], a[0] + a[2], a[1] + a[3], 0).reverse()], z0 + s.t - dent, z0 + s.t)];
}
const turn = (solid) => solid.map((t) => t.map(([x, y, z]) => [-x, y, -z]));                                  // the back becomes the top
function rest(solid) { const lo = [0, 1, 2].map((i) => solid.reduce((m, t) => Math.min(m, t[0][i], t[1][i], t[2][i]), Infinity)); return solid.map((t) => t.map((p) => p.map((v, i) => v - lo[i]))); }
function stl(name, solid) {
  const n = (v) => String(+v.toFixed(3)), out = [`solid ${name}`];
  for (const [a, b, c] of solid) {
    const u = b.map((v, i) => v - a[i]), v = c.map((q, i) => q - a[i]), k = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...k) || 1;
    out.push(`facet normal ${k.map((q) => n(q / l)).join(' ')}`, 'outer loop', ...[a, b, c].map((p) => `vertex ${p.map(n).join(' ')}`), 'endloop', 'endfacet');
  }
  return out.join('\n') + `\nendsolid ${name}\n`;
}
/** All models as {name: solid}. */
function models(all) {
  const gap = apart(all), s = all.panel, back = -gap, out = {
    'button board': [...bare(all.button, THICK), ...blocks(all.button, 'T', THICK)],
    'main board': turn([...bare(all.main, 0), ...blocks(all.main, 'B', 0)]),
    screen: panel(s, 0),
    ...(all.dials.length ? { [`dial, print ${all.dials.length}`]: dial(0, 0, 0) } : {}),
    'spacer, print 4': plate(arc(0, 0, 2.5, 0, 32, true), [arc(0, 0, 1.2, 0, 24, true).reverse()], 0, gap),
    'whole deck, to look at': [...bare(all.button, THICK), ...blocks(all.button, 'T', THICK, true), ...blocks(all.button, 'B', THICK, true), ...all.dials.flatMap((e) => dial(e.x, e.y, THICK)), ...panel(s, -0.15 - s.t), ...bare(all.main, back), ...blocks(all.main, 'B', back, true)],
  };
  for (const k of Object.keys(out)) out[k] = rest(out[k]);
  return out;
}
/** The files for the folder "fit check". */
function files(all) {
  const out = {}, size = [all.button, all.main].map(({ board: b }) => Math.max(b.x1 - b.x0, b.y1 - b.y0)), most = Math.ceil(Math.max(...size));
  for (const [k, v] of Object.entries(models(all))) out[`fit check/${k}.stl`] = stl(k.split(',')[0].replace(/ /g, '_'), v);
  out['fit check/read me.txt'] = ['Print these before you order the boards, to see if everything fits.', '', 'Print at 100 %, without supports, as they lie. A layer height of 0.2 mm is fine. The boards are 1.6 mm thick.',
    `The longest side is ${most} mm.${most > 215 ? ' If your printer is smaller, use the cut tool of your slicer.' : ''}`,
    'button board: the parts on its front are blocks. The dials are extra, and the legs of a real one fit through the holes. The parts on its back are left out, because it has to lie flat: the ribbon socket there is 2 mm high.',
    'main board: the large parts on its back are blocks, the small ones are left out.', 'screen: the dent is the picture. Its cable is not there, so compare that with your real one.', 'spacer: in place of the four standoffs between the boards.',
    'whole deck: not for printing. Open it in a 3D program, for example to draw a case around it.', ''].join('\n');
  return out;
}
module.exports = { files, models };
