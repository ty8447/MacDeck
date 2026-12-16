// How many keys and dials the deck has. It says so itself when it connects, so nothing here knows a certain deck.
// Each place on a deck of up to 8 x 8 or 10 x 6 keys has a fixed number, its spot, and pages list their keys by spot: see Grid in
// config.rs. With five columns or fewer rows a page stays the same, only more or less of it can be seen.
const spotAt = (c, r) => (c < 5 ? r * 5 + c : c < 8 ? 40 + r * 3 + c - 5 : 64 + r * 2 + c - 8);
const cellOf = (spot) => (spot < 40 ? [spot % 5, Math.floor(spot / 5)] : spot < 64 ? [5 + (spot - 40) % 3, Math.floor((spot - 40) / 3)] : [8 + (spot - 64) % 2, Math.floor((spot - 64) / 2)]);
const spotsOf = (g) => Array.from({ length: g.cols * g.rows }, (_, n) => spotAt(n % g.cols, Math.floor(n / g.cols)));

// The size of the deck the window is about. While none is connected, of the last one.
let lastSize = { cols: 5, rows: 3, dials: 2 };
try { lastSize = { ...lastSize, ...JSON.parse(localStorage.getItem('size')) }; } catch { /* first start */ }
function size() {
  const g = status && status.info && status.info.grid;
  if (g && JSON.stringify(g) !== JSON.stringify(lastSize)) {
    lastSize = g;
    localStorage.setItem('size', JSON.stringify(g));
  }
  return lastSize;
}
const spots = () => spotsOf(size());
const dialList = () => [...Array(size().dials).keys()];
// What is printed on the deck: keys count from 1, row by row. 0 if this deck has no key there.
const keyNo = (spot) => spots().indexOf(spot) + 1;
const keyName = (spot) => (keyNo(spot) ? `key ${keyNo(spot)}` : 'a key this deck does not have');

const noDial = () => ({ left: { type: 'none' }, right: { type: 'none' }, press: { type: 'none' } });
// Gives a page room for every key and dial of the deck. Takes nothing away.
function makeRoom(p) {
  const keys = Math.max(15, ...spots().map((s) => s + 1));
  while (p.keys.length < keys) p.keys.push(blankKey());
  while (p.dials.length < Math.max(2, size().dials)) p.dials.push(noDial());
  return p;
}
const emptyKeys = () => Array.from({ length: 15 }, blankKey);

// Used keys of a page that this deck has no place for.
const outside = (keys) => { const s = spots(); return keys.flatMap((k, i) => (k && !isEmpty(k) && !s.includes(i) ? [i] : [])); };
// Moves them to free places, as far as there are any: for templates on a smaller deck.
function pullIn(keys) {
  const free = spots().filter((s) => !keys[s] || isEmpty(keys[s]));
  for (const i of outside(keys)) if (free.length) { keys[free.shift()] = keys[i]; keys[i] = blankKey(); }
  return keys;
}
if (typeof module !== 'undefined') module.exports = { spotAt, cellOf, spotsOf };
