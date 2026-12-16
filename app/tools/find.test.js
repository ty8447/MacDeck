// node --test tools/find.test.js
const test = require('node:test'), assert = require('node:assert');
const { search } = require('../src/find.js');
const items = ['Play / pause', 'Next track', 'Mute the microphone', 'Open an app, file or website', 'Countdown timer', 'Show: Ping', 'Volume up'];
const first = (q) => search(q, items, (i) => [i, ''])[0];
test('finds what is meant', () => {
  for (const [q, want] of [['plays', 0], ['pley', 0], ['skip song', 1], ['microphne', 2], ['launch game', 3], ['the timer', 4], ['lag', 5], ['louder', 6], ['nexttrack', 1]]) assert.equal(first(q), items[want], q);
  assert.equal(first('xyzzy'), undefined);
});
