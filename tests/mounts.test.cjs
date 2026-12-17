'use strict';
const assert = require('assert');
const M = require('../src/mounts.js');

assert.deepStrictEqual(Object.keys(M.RIDES).sort(), ['carriage', 'horse']);
assert.strictEqual(M.typeForInput(false), 'horse');
assert.strictEqual(M.typeForInput(true), 'carriage');
assert.strictEqual(M.get('unknown'), null);
assert.ok(M.get('horse').jump);
assert.strictEqual(M.get('carriage').jump, false);
assert.ok(M.get('horse').radius > 0.38);
assert.ok(M.get('carriage').radius > M.get('horse').radius);
assert.ok(M.speed(5.2, 'horse', false) > 5.2);
assert.ok(M.speed(8.2, 'horse', true) > M.speed(8.2, 'carriage', true));
assert.strictEqual(M.speed(5.2, null, false), 5.2);
console.log('PASS mount types, controls, speed and collision settings');
