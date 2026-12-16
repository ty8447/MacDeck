const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { all, literals } = require('./strings.js'), { LANGS, langUse, tr } = require('../src/lang.js');
const read = (c) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'lang', `${c}.json`), 'utf8')).texts;

test('every language has every text, with the parts that change', () => {
  const want = [...all().keys()];
  for (const [c] of LANGS.slice(1)) {
    const t = read(c);
    assert.deepEqual(want.filter((x) => !(x in t)), [], `${c} misses texts. See tools/strings.js`);
    for (const [en, to] of Object.entries(t)) {
      const n = en.split('{}').length - 1, used = [...to.matchAll(/\{(\d*)\}/g)].map((m) => +m[1]);
      assert.ok(to.trim() && used.every((u) => u >= 1 && u <= n), `${c}: ${en} -> ${to}`);
    }
  }
});

test('texts are found with their parts', () => {
  langUse('de', read('de'));
  assert.equal(tr('Save'), 'Speichern');
  assert.equal(tr('Key 12'), 'Taste 12');
  assert.equal(tr('Save the changes to key 3?'), 'Die Änderungen an Taste 3 speichern?');
  assert.equal(tr('Photoshop: brush'), 'Photoshop: Pinsel');
  assert.equal(tr('Volume up'), 'Lauter');
  assert.equal(tr('My own words'), 'My own words');
  assert.equal(tr('12:30'), '12:30');
  langUse('en', {});
  assert.equal(tr('Save'), 'Save');
});

test('reads strings out of a script', () => {
  assert.deepEqual(literals("a('it\\'s', `x ${b ? 'c' : \"d\"} y`); // 'no'\n/'no'/.test(q)").map((x) => x[0]), ["it's", 'c', 'd', 'x {} y']);
});
