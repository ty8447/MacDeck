// The movement of icons: effects and key frames. Run: node --test tools/design.test.js
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const code = ['scenes', 'design'].map((f) => fs.readFileSync(path.join(__dirname, `../src/${f}.js`), 'utf8')).join('\n');
const box = { document: { createElement: () => ({}) }, console };
vm.createContext(box);
vm.runInContext(code + '\nthis.out = { EFFECTS, ANIMATED, newLayer, newDesign, moved, poseAt, isMoving, framesOf };', box);
const { EFFECTS, ANIMATED, newLayer, newDesign, moved, poseAt, isMoving, framesOf } = box.out;

test('every effect ends where it began', () => {
  for (const [fx] of EFFECTS) {
    if (['', 'keys', 'across', 'rise', 'ripple'].includes(fx)) continue;   // these start again while they cannot be seen
    const a = moved(newLayer('icon', { fx }), 0), b = moved(newLayer('icon', { fx }), 0.99999);
    for (const f of ['x', 'y', 'size', 'alpha', 'flip']) if (fx !== 'blink') assert.ok(Math.abs(a[f] - b[f]) < 0.5, `${fx} ${f}`);
    assert.ok(Math.abs(((b.turn - a.turn + 540) % 360) - 180) < 0.5, `${fx} turn`);
  }
});
test('key frames are reached, and the last leads back to the first', () => {
  const at = (t, x) => ({ at: t, x, y: 80, size: 100, turn: 0, alpha: 1 });
  const l = newLayer('icon', { fx: 'keys', keys: [at(0.6, 120), at(0.2, 40)] });
  assert.strictEqual(poseAt(l, 0.2).x, 40);
  assert.strictEqual(Math.round(poseAt(l, 0.4).x), 80);
  assert.ok(Math.abs(poseAt(l, 0.59999).x - 120) < 0.1);
  assert.strictEqual(Math.round(poseAt(l, 0.9).x), 80);
  assert.ok(Math.abs(poseAt(l, 0).x - poseAt(l, 0.99999).x) < 0.1);
});
test('movements add up, and old designs still move', () => {
  const one = (...fx) => moved(newLayer('icon', { moves: fx.map((f) => ({ fx: f })) }), 0.3), spin = one('spin'), side = one('side'), both = one('spin', 'side');
  assert.strictEqual(both.turn, spin.turn);
  assert.strictEqual(both.x, side.x);
  assert.notStrictEqual(both.x, spin.x);
  assert.strictEqual(moved({ ...newLayer('icon'), moves: undefined, fx: 'spin' }, 0.3).turn, spin.turn);
});
test('still designs are one picture, moving ones never too many', () => {
  assert.strictEqual(framesOf(newDesign([newLayer('icon')])), 1);
  assert.strictEqual(framesOf(newDesign([newLayer('icon', { fx: 'spin' })])), 24);
  assert.strictEqual(framesOf(newDesign([newLayer('icon', { fx: 'spin' })], { ms: 6000, fps: 20 })), 100);
  assert.ok(ANIMATED.every((a) => isMoving(a.design)));
});
