// The way of one net over the boards: the real wires when they are drawn, before that straight lines between its pads.
'use strict';
const { pads } = require('./design'), { kind, wire } = require('./info');

/** Straight lines that join all pads with the least length. A line is on the side of the pad it starts from. */
function straight(list) {
  const left = list.slice(1), done = list.slice(0, 1), out = [];
  while (left.length) {
    let n = 0, from = done[0], far = Infinity; left.forEach((q, i) => { for (const p of done) { const e = Math.hypot(p.x - q.x, p.y - q.y); if (e < far) { far = e; n = i; from = p; } } });
    const to = left.splice(n, 1)[0]; done.push(to); out.push({ layer: from.layer === 'TB' ? (to.layer === 'TB' ? 'T' : to.layer) : from.layer, x1: from.x, y1: from.y, x2: to.x, y2: to.y });
  }
  return out;
}
/** One net on one board, or null when it is not there. d: the board, w: its wires or nothing. */
function on(d, w, net) {
  const own = d.parts.flatMap(pads).filter((q) => q.net === net && !q.np); if (!own.length) return null;
  const plane = net in d.planes, lines = w ? w.tracks.filter((t) => t.net === net) : plane ? [] : straight(own), vias = w ? w.vias.filter((v) => v.net === net) : [];
  const xs = [...own, ...vias].map((q) => q.x).concat(lines.flatMap((t) => [t.x1, t.x2])), ys = [...own, ...vias].map((q) => q.y).concat(lines.flatMap((t) => [t.y1, t.y2]));
  return { net, real: !!w, plane, pads: own, lines, vias, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], length: lines.reduce((s, t) => s + Math.hypot(t.x2 - t.x1, t.y2 - t.y1), 0) };
}
/** The same net on all boards: the ribbon has the same names at both ends. wires: {board name: wires} or nothing. */
const path = (all, wires, net) => all.boards.map((d) => on(d, wires && wires[d.name], net));
/** Every net of every board, for going through them one by one: [{board, net, kind, use}]. Supplies come first. */
const list = (all) => { const rank = { gnd: 0, power: 1, signal: 2 }; return all.boards.flatMap((d, board) => [...d.nets].map((net) => ({ board, net, kind: kind(net), use: wire(net) })).sort((a, b) => rank[a.kind] - rank[b.kind] || a.net.localeCompare(b.net, 'en', { numeric: true }))); };
module.exports = { on, path, list };
