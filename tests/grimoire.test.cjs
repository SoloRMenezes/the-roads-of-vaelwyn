const assert = require('node:assert/strict');
const G = require('../src/grimoire.js');
const M = require('../src/magic.js');
const lore = require('../src/grimoire-lore.js');
const spells = [{id:'a',element:'fire'},{id:'b',element:'wind'},{id:'c',element:'fire'}];
const p = G.pages(spells);
assert.deepEqual(p.slice(0, 4).map(x => x.type), ['cover','search','index','element']);
assert.equal(p[3].element, 'fire');
assert.deepEqual(p.filter(x=>x.type==='spell').map(x=>x.spell.id),['a','c','b']);
assert.equal(p.at(-1).type,'back');
assert.equal((p.length - 2) % 2, 0);
assert.ok(p.filter(x=>x.type==='blank').length >= 4);
for (let i = 1; i < p.length - 1; i++) assert.equal(G.spreadStart(i, p) % 2, 1);
assert.equal(G.spreadStart(p.length - 1, p), p.length - 1);
for (const [id, sp] of Object.entries(M.SPELLS)) {
  assert.ok(lore.spells[id]?.every(Boolean), 'missing notes: ' + id);
  assert.ok(lore.chapters[sp.element], 'missing chapter: ' + id);
  assert.ok(lore.forLanguage('pt').spells[id]?.every(Boolean), 'missing Portuguese notes: ' + id);
  assert.ok(lore.forLanguage('pt').chapters[sp.element], 'missing Portuguese chapter: ' + id);
  assert.match(G.engraving(sp.element, sp.form), /<svg/);
}
assert.equal(G.defaults(['a','b']).length,20);
assert.equal(G.cleanBinds(['a','missing'],['a'])[1],null);
console.log('PASS: grimoire spreads, chapter order, illustrations, lore and binds');
