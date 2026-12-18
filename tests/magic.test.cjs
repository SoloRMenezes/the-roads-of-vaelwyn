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

// --- spell casting choreography: unique prep / release / recovery per spell
const castAnimFor = magic.castAnimFor;
assert.strictEqual(typeof castAnimFor, 'function');
const CAST_SPEC = { ember: 0.3, fireball: 1.2, gust: 0.7, frostshard: 0.9, stoneskin: 1.5, growth: 1.0, vinebind: 1.3, gleam: 0.6, runeward: 1.8, blink: 1.2, flamethrower: 1.4,
  zoltraak: 0.8, flight: 1.0, vollzanbel: 1.5, judradjim: 1.3, jilwer: 0.5 };
const baseById = (id) => Object.assign({ id }, SPELLS[id]);
const gestures = new Set(), clips = new Set();
for (const [id, dur] of Object.entries(CAST_SPEC)) {
  const a = castAnimFor(baseById(id), 'bare');
  assert.strictEqual(a.dur, dur, id + ' duration');
  assert.strictEqual(a.id, id);
  assert.ok(a.prep > 0 && a.release > 0 && a.recover > 0, id + ' needs all three phases');
  assert.ok(Math.abs(a.prep + a.release + a.recover - 1) < 0.001, id + ' phase fractions must sum to 1');
  assert.ok(a.gesture && !gestures.has(a.gesture), id + ' needs a unique gesture');
  gestures.add(a.gesture);
  assert.ok(a.clip && magic.SPELL_ANIMS[id].clip === a.clip);
  clips.add(a.clip);
  assert.ok(Array.isArray(a.color) && a.color.length === 3 && a.color.every((c) => c >= 0 && c <= 1), id + ' needs a colour');
  assert.strictEqual(a.fused, false);
  assert.strictEqual(a.sustained, id === 'flamethrower', id + ' sustained flag');
  assert.strictEqual(a.style, 'bare');
}
assert.strictEqual(gestures.size, 16, 'all 16 spells must gesture differently');
assert.ok(clips.size >= 4, 'spells should draw on several body clips, got ' + clips.size);

// --- Frieren-inspired workings (incl. wind flight) -----------------------
assert.strictEqual(SPELLS.flight.form, 'flight', 'Wind Flight is its own form');
assert.ok(SPELLS.flight.flight > 0 && SPELLS.flight.duration > 0, 'flight needs a duration');
assert.strictEqual(magic.FORMS.flight.name, 'Flight');
assert.ok(magic.ELEMENTS.storm && SPELLS.judradjim.element === 'storm', 'storm element backs Judradjim');
assert.ok(SPELLS.jilwer.haste > 1, 'Jilwer quickens movement');
assert.ok(SPELLS.judradjim.volley > 1 && SPELLS.judradjim.chain > 0, 'Judradjim fires a chained volley');
for (const id of ['waldgose', 'daosdorg', 'nephtear', 'catastravia', 'sorganeil']) {
  const r = combine(...magic.RECIPES.find((x) => x.id === id).of);
  assert.ok(r.ok && r.spell.id === id, 'named recipe ' + id);
  assert.ok(castAnimFor(r.spell, 'bare').fused, id + ' inherits a fused gesture');
}
assert.strictEqual(combine('flight', 'gust').spell.id, 'waldgose');
assert.strictEqual(combine('flight', 'vollzanbel').spell.id, 'daosdorg');
assert.ok(combine('flight', 'frostshard').spell.volley > 1 && combine('flight', 'frostshard').spell.pierce > 1, 'Nephtear is a piercing volley');
assert.ok(combine('gleam', 'fireball').spell.volley > 1, 'Catastravia is a volley of light');
assert.strictEqual(combine('vinebind', 'runeward').spell.status.id, 'entangle', 'Sorganeil binds');

// a working woven with Wind Flight or Jilwer keeps the gift
const flyFusion = combine('flight', 'fireball').spell;
assert.ok(flyFusion.flight > 0 && flyFusion.form === 'cone', 'generic fusion carries flight through');
const swiftFusion = combine('jilwer', 'fireball').spell;
assert.ok(swiftFusion.haste > 1, 'generic fusion carries haste through');
const flyDouble = combine('flight', 'flight').spell;
assert.ok(flyDouble.flight > SPELLS.flight.flight, 'doubling Wind Flight holds longer');
assert.ok(combine('jilwer', 'flight').spell.flight > 0 && combine('jilwer', 'flight').spell.haste > 1, 'two wind workings stack their gifts');
for (const { spell: sp } of all) {
  if (sp.flight) assert.ok([ 'flight', 'levitation' ].some(id => sp.id === id || sp.id === id + '~empowered' || (sp.derivedFrom || []).includes(id)), 'flight only comes from flight spells: ' + sp.id);
}

// fused spells inherit both parent gestures and a blended element colour
const steamSpell = combine('fireball', 'frostshard').spell;
const sa = castAnimFor(steamSpell, 'bare');
assert.strictEqual(sa.fused, true);
assert.strictEqual(sa.gesture, castAnimFor(baseById('fireball'), 'bare').gesture);
assert.strictEqual(sa.secondaryGesture, castAnimFor(baseById('frostshard'), 'bare').gesture);
assert.ok(sa.color[0] > 0.6 && sa.color[2] > 0.5, 'fire + water colour should blend warm and cool');
assert.notDeepStrictEqual(sa.color, castAnimFor(baseById('fireball'), 'bare').color);
assert.notDeepStrictEqual(sa.color, castAnimFor(baseById('frostshard'), 'bare').color);
const vineFused = combine('growth', 'vinebind').spell;
const va = castAnimFor(vineFused, 'bare');
assert.strictEqual(va.fused, true);
assert.ok(va.secondaryGesture && va.secondaryGesture !== va.gesture, 'same-element fusion blends distinct gestures');

// weapon adaptation: wand casts single-handed and faster; staff keeps two hands
const wand = castAnimFor(baseById('runeward'), 'wand');
const bare = castAnimFor(baseById('runeward'), 'bare');
const staff = castAnimFor(baseById('runeward'), 'wizard_staff');
assert.strictEqual(wand.style, 'wand');
assert.strictEqual(wand.hands, 1);
assert.ok(wand.dur < bare.dur, 'wand should shorten the cast');
assert.ok(Math.abs(wand.dur - Math.round((bare.dur / 1.18) * 100) / 100) < 0.001);
assert.strictEqual(staff.style, 'wizard_staff');
assert.strictEqual(staff.hands, 2);
assert.strictEqual(staff.dur, bare.dur);
assert.strictEqual(castAnimFor(baseById('fireball'), 'weapon').hands, 1);

console.log('PASS: magic — ' + all.length + ' combinations, named recipes, fusion fallback, reactions, modifiers, 16 cast choreographies, wind flight');

// Testing exposes the entire catalogue without changing saved progression.
const learnedForTest = [];
assert.deepStrictEqual(new Set(magic.knownSpells(learnedForTest, true)), new Set(Object.keys(magic.SPELLS)));
assert.deepStrictEqual(learnedForTest, []);
assert.deepStrictEqual(magic.knownSpells([], false), magic.STARTER_IDS);
const lessonId = Object.keys(magic.LEARNABLE)[0];
assert.ok(magic.knownSpells([lessonId], false).includes(lessonId));
