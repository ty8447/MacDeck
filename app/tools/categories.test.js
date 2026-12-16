// The categories of plugins. Run: node --test tools/categories.test.js
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/categories.js'), 'utf8') + '\nthis.f = pluginGroups;', box);
const groups = (name, description) => [...box.f({ name, description })];

test('plugins land where one would look for them', () => {
  assert.deepStrictEqual(groups('Essentials for Spotify', 'Control your Spotify through your Elgato Stream Deck'), ['Music and sound']);
  assert.deepStrictEqual(groups('Philips Hue', 'Stream Deck SDK: sample plugin'), ['Lights and smart home']);
  assert.deepStrictEqual(groups('Audio Mute', 'Toggle mute for audio devices'), ['Music and sound']);
  assert.deepStrictEqual(groups('Discord Volume Mixer', ''), ['Music and sound', 'Calls and chat']);
});
test('the words Stream Deck say nothing, and nothing is lost', () => {
  assert.deepStrictEqual(groups('Something', 'A Stream Deck plugin for the Elgato StreamDeck, see https://github.com/a/script'), ['Other']);
  assert.deepStrictEqual(groups('Nothing', undefined), ['Other']);
});
