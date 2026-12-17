'use strict';
const assert = require('node:assert/strict');
const P = require('../src/progression.js');
const W = require('../src/wearables.js');
const covered = new Set();
for (const [slots, pieces, group] of [
  [P.CLOTH_SLOTS, P.CLOTH_PIECES, 'clothes'],
  [P.ACCESSORY_SLOTS, P.ACCESSORY_PIECES, 'accessories']
]) {
  for (const slot of slots) for (const piece of pieces[slot.id]) {
    const part = P.visualPart(slot.id, piece.id);
    assert.notEqual(part, null, slot.id + '/' + piece.id);
    if (!part) continue;
    if (part.startsWith('@')) { covered.add(piece.id); continue; }
    const look = P.defaultLook();
    look[group][slot.id] = piece.id;
    assert.equal(P.rigParts(look)[part], true, slot.id + '/' + piece.id);
  }
}
assert.deepEqual([...covered].sort(), [...W.IDS].sort());
for (const id of W.IDS) {
  const groups = W.geometry(id);
  assert.ok(groups.length > 0, id);
  for (const g of groups) {
    assert.ok(W.COLORS[g.mat] && g.bone);
    assert.equal(g.positions.length, g.normals.length);
    assert.ok(g.positions.every(Number.isFinite) && g.normals.every(Number.isFinite));
    assert.ok(g.indices.length && g.indices.every(i => i >= 0 && i < g.positions.length / 3 && i < 65536));
  }
}
console.log('PASS wearable coverage and geometry', W.IDS.length);
const look = P.defaultLook(), purse = { coins: 19 };
assert.equal(P.buyClothingSet(look, purse, 'mage').reason, 'coins');
purse.coins = 20;
assert.equal(P.buyClothingSet(look, purse, 'mage').ok, true);
assert.equal(purse.coins, 0);
assert.equal(P.pieceUnlocked(look, 'top', 'mage_robe'), true);
assert.equal(P.buyClothingSet(look, purse, 'mage').reason, 'owned');
assert.equal(P.buyClothingSet(look, purse, 'invalid').reason, 'unknown');
