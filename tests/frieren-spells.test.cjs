const assert = require('node:assert/strict');
const M = require('../src/magic');
const G = require('../src/grimoire');
const ids = Object.keys(M.LEARNABLE);
assert.ok(ids.length >= 30);
assert.equal(new Set(M.knownSpells(ids)).size, M.STARTER_IDS.length + ids.length);
assert.deepEqual(M.knownSpells([]), M.STARTER_IDS);
assert.deepEqual(M.knownSpells(['healing', 'healing', 'invalid']), M.STARTER_IDS.concat('healing'));
for (const id of ids) {
  const s = M.SPELLS[id];
  assert.ok(M.ELEMENTS[s.element] && M.FORMS[s.form], id);
  assert.ok(s.price > 0 && s.cost > 0 && s.description, id);
  assert.ok(M.castAnimFor({ id, ...s }).dur > 0, id);
}
const pages = G.pages(M.knownSpells(ids).map(id => ({ id, ...M.SPELLS[id] })));
for (const id of ids) assert.ok(pages.some(p => p.type === 'spell' && p.spell.id === id), id);
assert.equal(M.combine('healing', 'fireball').ok, false);
assert.equal(M.combine('waterlash', 'fireball').ok, true);
console.log('PASS: learnable spells, grimoire pages and weaving');
