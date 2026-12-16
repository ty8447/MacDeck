// node --test tools/size.test.js       The same numbers as Grid in config.rs, which has its own test.
const test = require('node:test'), assert = require('node:assert');
global.localStorage = { getItem: () => null };
const { spotAt, cellOf, spotsOf } = require('../src/size.js');
test('spots', () => {
  for (let c = 0; c < 10; c++) for (let r = 0; r < (c < 8 ? 8 : 6); r++) assert.deepEqual(cellOf(spotAt(c, r)), [c, r]);
  assert.deepEqual(spotsOf({ cols: 5, rows: 5 }), [...Array(25).keys()]);
  assert.deepEqual(spotsOf({ cols: 10, rows: 6 }).sort((a, b) => a - b), [...Array(30).keys(), ...Array(18).keys().map((i) => 40 + i), ...Array(12).keys().map((i) => 64 + i)]);
  assert.deepEqual(spotsOf({ cols: 3, rows: 2 }), [0, 1, 2, 5, 6, 7]);
  assert.deepEqual(spotsOf({ cols: 8, rows: 2 }), [0, 1, 2, 3, 4, 40, 41, 42, 5, 6, 7, 8, 9, 43, 44, 45]);
});
