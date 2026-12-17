// The whole design as plain lines of text, for altium/MacDeck.pas, which draws them in Altium Designer.
'use strict';
const { pads, FP } = require('./design');
const { RULES } = require('./route');
const { outline, holes, marks } = require('./out');

const names = { 'R0603': 'RESC1608', 'C0603': 'CAPC1608', 'C0805': 'CAPC2012' };
module.exports = function altium(d, w, s) {
  const o = [], f = (v) => (+v).toFixed(4), put = (...a) => o.push(a.join('|')), fp = (p) => names[p.fp] || p.fp;
  put('BOARD', ...[d.board.x0, d.board.y0, d.board.x1, d.board.y1].map(f));
  put('NAME', `MacDeck-${d.name}`, Object.keys(d.planes).length); put('RULES', ...[RULES.clear, RULES.thin, RULES.wide, RULES.via, RULES.hole, RULES.edge].map(f));
  const shape = (kind, pts) => put(kind, ...pts.flat().map(f));
  shape('OUTLINE', outline(d));
  for (const r of holes(d)) shape('CUTOUT', r);
  const a = d.antenna; shape('KEEPOUT', [[a.x0, a.y0], [a.x1, a.y0], [a.x1, d.board.y1], [a.x0, d.board.y1]]);
  for (const n of d.nets) put('NET', n);
  for (const p of d.parts) {
    put('PART', p.ref, p.value, fp(p), p.side, f(p.x), f(p.y), p.rot, p.skip ? 1 : 0, f(FP[p.fp].h));
    for (const q of pads(p)) put('PAD', q.name, q.net, q.layer, f(q.x), f(q.y), f(q.w), f(q.h), q.round ? 1 : 0, q.np ? 1 : 0, q.hole ? f(Math.min(...q.hole)) : 0, q.hole ? f(Math.max(...q.hole)) : 0, q.hole && q.hole[1] > q.hole[0] ? 90 : 0);
    const [bw, bh, cx = 0, cy = 0] = FP[p.fp].body, t = ((p.rot % 180) + 180) % 180 === 90, [x, y] = require('./design').onBoard(p, cx, cy), hw = (t ? bh : bw) / 2, hh = (t ? bw : bh) / 2;
    if (p.fp !== 'HOLE') put('BODY', f(x - hw), f(y - hh), f(x + hw), f(y + hh));
    put('END');
  }
  for (const t of w.tracks) put('TRACK', t.layer, t.net, f(t.w), f(t.x1), f(t.y1), f(t.x2), f(t.y2));
  for (const v of w.vias) put('VIA', v.net, f(v.x), f(v.y));
  for (const l of 'TB') for (const m of marks(d, l)) for (const q of m.lines) put('SILK', l, f(m.w), ...q.map(f));
  put('SHEET', s.w, s.h);
  for (const i of s.items) {
    if (i.t === 'title') put('STEXT', i.x, i.y, i.text);
    else if (i.t === 'frame') put('SFRAME', i.x, i.y, i.x + i.w, i.y - i.h);
    else if (i.t === 'wire') put('SWIRE', i.x1, i.y1, i.x2, i.y2);
    else if (i.t === 'net') put('SNET', i.x, i.y, i.net);
    else if (i.t === 'power') put('SPOWER', i.x, i.y, i.net, i.dir);
    else {
      put('SPART', i.p.ref, i.p.skip ? i.p.value + ' (spare place)' : i.p.value, fp(i.p), i.x, i.y, ...i.ref, ...i.val);
      for (const r of i.rects) put('SRECT', ...r, r[2] - r[0] > 100 ? 1 : 0);
      for (const l of i.lines) put('SLINE', ...l);
      for (const p of i.pins) put('SPIN', p.q, p.name, p.x, p.y, p.dir, p.len, p.plain ? 1 : 0);
      put('SEND');
    }
  }
  return o.join('\r\n') + '\r\n';
};
