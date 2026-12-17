// What the parts of one deck cost, roughly. The prices are a list with a date, because a page without a server cannot ask a shop.
'use strict';
const P = require('./prices.json');
let today = new Map();                             // prices that the page has just asked for
const at = (list, n) => list.reduce((v, [from, p]) => n >= from ? p : v, list[0][1]);
const line = (list, n, shop = 'DigiKey', guess = false) => ({ each: at(list, n), sum: at(list, n) * n, shop, guess });
const fresh = (name, n) => { const k = today.get(name); return k ? { ...line(k.p, n, k.shop), live: true, stock: k.stock } : null; };
/** g: a line of out.groups. The cost, or nothing when there is no price. */
function part(g) {
  const now = fresh(g.part, g.qty); if (now) return now;
  const k = P.parts[g.part]; if (k) return line(k.p, g.qty, k.shop, !!k.guess);
  // all resistors of this series cost the same
  return P.kinds[g.fp] ? line(P.kinds[g.fp], g.qty, 'DigiKey', g.fp !== 'R0603' || !g.part.startsWith('RC0603')) : null;
}
const number = (g) => g.value.split(' ')[0];
/** g: a line of out.extras, screen: the design's screen. The battery is a choice, so it has no price here. */
function extra(g, screen) {
  if (g.value === screen.name) { const k = P.screens[screen.size]; return fresh(number(g), 1) || line(k.p, 1, k.shop); }
  return P.extras[g.value] ? line(P.extras[g.value], g.qty, '', true) : null;
}
module.exports = { part, extra, number, date: P.date, set: (map) => { today = map; } };
