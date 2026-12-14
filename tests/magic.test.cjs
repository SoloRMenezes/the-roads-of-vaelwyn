const assert = require('node:assert');
const magic = require('../src/magic.js');

const { SPELLS, combine, combinations, react, costOf, damageOf } = magic;

// --- named combinations from the design brief ---------------------------
const flame = combine('fireball', 'gust');
assert.ok(flame.ok);
assert.strictEqual(flame.spell.id, 'flamethrower');
assert.strictEqual(flame.spell.name, 'Flamethrower');
assert.strictEqual(flame.spell.form, 'beam');
assert.ok(flame.spell.status && flame.spell.status.id === 'burn');
assert.strictEqual(combine('gust', 'fireball').spell.id, 'flamethrower', 'order must not matter');

const vines = combine('growth', 'vinebind');
assert.ok(vines.ok);
assert.strictEqual(vines.spell.id, 'thornvines');
assert.strictEqual(vines.spell.status.id, 'entangle');
assert.ok(vines.spell.power > SPELLS.growth.power, 'combined spell should hit harder than a component');

// --- generic fusion (no authored recipe) --------------------------------
const generic = combine('ember', 'frostshard');
assert.ok(generic.ok, 'unlisted pair must still fuse');
assert.ok(generic.spell.element === 'water', 'fire+water fuses to a water spell');
assert.ok(generic.spell.cost > 0 && generic.spell.power > 0);

const same = combine('fireball', 'fireball');
assert.ok(same.ok && same.spell.power > SPELLS.fireball.power, 'doubling a spell empowers it');

// --- invalid input -------------------------------------------------------
assert.strictEqual(combine('nope', 'fireball').ok, false);
assert.strictEqual(combine('fireball', 'nope').ok, false);

// --- every pair produces a usable spell ---------------------------------
const all = combinations();
assert.ok(all.length >= 55, 'expected a full combination matrix, got ' + all.length);
for (const { spell } of all) {
  assert.ok(spell.id && spell.name, 'spell needs identity');
  assert.ok(magic.FORMS[spell.form], 'unknown form ' + spell.form + ' on ' + spell.id);
  assert.ok(magic.ELEMENTS[spell.element], 'unknown element ' + spell.element + ' on ' + spell.id);
  assert.ok(Number.isFinite(spell.cost) && spell.cost >= 1, 'cost must be sane on ' + spell.id);
  assert.ok(Number.isFinite(spell.power), 'power must be a number on ' + spell.id);
}

// --- reactions are table driven -----------------------------------------
const burnGrass = react('fire', 'organic');
assert.strictEqual(burnGrass.length, 1);
assert.strictEqual(burnGrass[0].kind, 'ignite');
const steam = react('fire', 'water');
assert.strictEqual(steam[0].kind, 'steam');
assert.deepStrictEqual(react('arcane', 'organic'), [], 'unhandled pairs return no reaction');
assert.ok(react('plant', 'mud').length, 'growth reacts with wet ground');

// every element x surface pair is either handled or empty, never throws
for (const el of Object.keys(magic.ELEMENTS)) {
  for (const s of ['water', 'stone', 'organic', 'rock', 'mud']) {
    assert.ok(Array.isArray(react(el, s)));
  }
}

// --- cost / damage modifiers --------------------------------------------
const spell = SPELLS.fireball;
assert.strictEqual(costOf(spell, { costDiscount: 0 }), spell.cost);
assert.ok(costOf(spell, { costDiscount: 0.4 }) < spell.cost);
assert.ok(costOf(spell, { costDiscount: 0.95 }) >= 1, 'discount is capped');
assert.strictEqual(damageOf(spell, { power: 1 }), spell.power);
assert.ok(damageOf(spell, { power: 1, elements: { fire: 1.2 } }) > spell.power);
assert.ok(damageOf(spell, { power: 1 }, { statuses: { chill: true } }) < spell.power);

console.log('PASS: magic — ' + all.length + ' combinations, named recipes, fusion fallback, reactions, modifiers');
