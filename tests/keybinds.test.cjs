const test = require('node:test');
const assert = require('node:assert/strict');
const keys = require('../src/keybinds.js');
test('defaults are unique and include modifier aliases', () => {
  const d = keys.defaults(), r = keys.reverse(d);
  assert.equal(r.size, Object.values(d).flat().length);
  assert.equal(r.get('ShiftRight'), 'ShiftLeft');
  assert.equal(r.get('ControlRight'), 'ControlLeft');
  assert.deepEqual(keys.sanitize(d), d);
});
test('rebind swaps conflicting actions and persists cleanly', () => {
  const d = keys.defaults(), next = keys.rebind(d, 'KeyG', 'KeyM');
  assert.equal(keys.reverse(next).get('KeyM'), 'KeyG');
  assert.equal(keys.reverse(next).get('KeyG'), 'KeyM');
  assert.equal(keys.reverse(d).get('KeyM'), 'KeyM');
  assert.deepEqual(keys.sanitize(JSON.parse(JSON.stringify(next))), next);
  const free = keys.rebind(next, 'KeyG', 'ArrowUp');
  assert.equal(keys.reverse(free).get('ArrowUp'), 'KeyG');
  assert.equal(keys.reverse(free).has('KeyM'), false);
});
test('invalid and duplicate settings fall back safely', () => {
  const d = keys.defaults(); d.KeyG = ['KeyM'];
  assert.deepEqual(keys.sanitize(d), keys.defaults());
  assert.equal(keys.rebind(d, 'KeyG', 'Escape'), null);
  assert.equal(keys.rebind(d, 'unknown', 'KeyL'), null);
  assert.deepEqual(keys.sanitize({}), keys.defaults());
});
