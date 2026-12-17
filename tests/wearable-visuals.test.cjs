'use strict';
const assert = require('node:assert/strict');
const P = require('../src/progression.js');
for (const [slots, pieces, group] of [
  [P.CLOTH_SLOTS, P.CLOTH_PIECES, 'clothes'],
  [P.ACCESSORY_SLOTS, P.ACCESSORY_PIECES, 'accessories']
]) {
  for (const slot of slots) for (const piece of pieces[slot.id]) {
    const part = P.visualPart(slot.id, piece.id);
    assert.ok(part === null || typeof part === 'string');
    if (!part) continue;
    const look = P.defaultLook();
    look[group][slot.id] = piece.id;
    assert.equal(P.rigParts(look)[part], true, slot.id + '/' + piece.id);
  }
}
assert.equal(P.visualPart('neck', 'copper_amulet'), null);
assert.equal(P.visualPart('top', 'mage_robe'), null);
assert.equal(P.visualPart('belt', 'ranger_belt'), 'belt');
assert.equal(P.visualPart('hood', 'ranger_hood'), 'hood');
console.log('PASS wearable visual coverage and pending fittings');
