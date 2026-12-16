const assert = require('node:assert');
const prog = require('../src/progression.js');

const { NODES, BRANCHES, createState, allocate, canAllocate, refund, modifiers, branchPoints, classOf } = prog;

// --- graph integrity -----------------------------------------------------
for (const id of Object.keys(NODES)) {
  const node = NODES[id];
  assert.ok(BRANCHES[node.branch], id + ' has unknown branch');
  if (node.second) assert.ok(BRANCHES[node.second], id + ' has unknown second branch');
  assert.ok(node.cost > 0, id + ' needs a cost');
  assert.ok(node.tier >= 1, id + ' needs a tier');
  for (const req of node.requires) {
    assert.ok(NODES[req], id + ' requires missing node ' + req);
  }
}

// --- acyclic -------------------------------------------------------------
const visiting = new Set(), done = new Set();
function visit(id) {
  if (done.has(id)) return;
  assert.ok(!visiting.has(id), 'cycle through ' + id);
  visiting.add(id);
  for (const r of NODES[id].requires) visit(r);
  visiting.delete(id);
  done.add(id);
}
for (const id of Object.keys(NODES)) visit(id);

// --- gating --------------------------------------------------------------
let state = createState(1);
assert.strictEqual(allocate(state, 'str-2').ok, false, 'tier 2 needs its parent');
assert.strictEqual(allocate(state, 'str-1').ok, true);
assert.strictEqual(state.points, 0);
assert.strictEqual(allocate(state, 'str-2').ok, false, 'not enough points');
state.points = 10;
assert.strictEqual(allocate(state, 'str-2').ok, true);
assert.strictEqual(allocate(state, 'str-2').ok, false, 'cannot double-buy');
assert.strictEqual(refund(state, 'str-1').ok, false, 'cannot refund an ancestor');
assert.strictEqual(refund(state, 'str-2').ok, true, 'leaf can be refunded');
assert.ok(state.points >= 10);

// --- crossovers need both branches --------------------------------------
const battlemage = createState(20);
allocate(battlemage, 'str-1'); allocate(battlemage, 'arc-1');
allocate(battlemage, 'str-2'); allocate(battlemage, 'arc-2');
assert.strictEqual(canAllocate(battlemage, 'x-battlemage').ok, true);
const onlyStrength = createState(20);
allocate(onlyStrength, 'str-1'); allocate(onlyStrength, 'str-2');
assert.strictEqual(canAllocate(onlyStrength, 'x-battlemage').ok, false, 'crossover needs both parents');

// --- every branch has a path to at least tier 3 -------------------------
const graph = prog.byBranch();
for (const b of Object.keys(BRANCHES)) {
  assert.ok(graph[b].length >= 3, 'branch ' + b + ' is too thin');
  assert.ok(graph[b].some((n) => n.tier >= 3), 'branch ' + b + ' never deepens');
}

// --- modifiers accumulate ------------------------------------------------
const mods = modifiers(createState(0));
assert.strictEqual(mods.maxHealth, 100);
assert.strictEqual(mods.power, 1);
const tank = createState(40);
for (const id of ['hp-1', 'hp-2', 'hp-3', 'def-1', 'def-2', 'def-3', 'x-warden']) {
  const r = allocate(tank, id);
  assert.ok(r.ok, 'should buy ' + id + ': ' + (r.reason || ''));
}
const tankMods = modifiers(tank);
assert.ok(tankMods.maxHealth > 150, 'health build should raise health, got ' + tankMods.maxHealth);
assert.ok(tankMods.armour > 0.25, 'defence build should raise armour, got ' + tankMods.armour);
assert.strictEqual(classOf(tank).id, 'warden', 'health+defence should read as Warden, got ' + classOf(tank).name);

// --- element choice ------------------------------------------------------
const mage = createState(40);
for (const id of ['arc-1', 'arc-2', 'arc-3']) assert.ok(allocate(mage, id).ok);
mage.element = 'plant';
const mageMods = modifiers(mage);
assert.ok(mageMods.elements.plant >= 1.2, 'chosen element should be boosted');
assert.strictEqual(classOf(mage).name.length > 0, true);

// --- builds diverge ------------------------------------------------------
function build(ids) {
  const s = createState(60);
  for (const id of ids) allocate(s, id);
  return { mods: modifiers(s), cls: classOf(s).id };
}
const scout = build(['agi-1', 'util-1', 'agi-2', 'util-2', 'x-scout']);
const arch = build(['arc-1', 'mana-1', 'arc-2', 'mana-2', 'mana-3', 'arc-3', 'arc-4', 'x-elementalist']);
assert.notStrictEqual(scout.cls, arch.cls, 'agility/utility and arcane/mana must not share a class');
assert.ok(scout.mods.moveSpeed > arch.mods.moveSpeed, 'scout should be faster');
assert.ok(arch.mods.maxMana > scout.mods.maxMana, 'archmage should have more mana');

// --- full tree is completable -------------------------------------------
const total = Object.values(NODES).reduce((n, x) => n + x.cost, 0);
const everything = createState(total);
let order = Object.keys(NODES).sort((a, b) => NODES[a].tier - NODES[b].tier);
let bought = 0;
for (const id of order) if (allocate(everything, id).ok) bought++;
assert.strictEqual(bought, Object.keys(NODES).length, 'the whole tree must be buyable in tier order');
assert.strictEqual(everything.points, 0, 'tree cost matches the point pool');

// --- races and callings --------------------------------------------------
const { RACES, CLASSES, RACES: allRaces } = prog;
assert.ok(RACES.length >= 4, 'need a real choice of races');
assert.ok(CLASSES.length >= 7, 'need the full set of callings');
const raceIds = new Set(), classIds = new Set();
for (const r of RACES) {
  assert.ok(!raceIds.has(r.id), 'duplicate race ' + r.id); raceIds.add(r.id);
  assert.ok(r.name && r.blurb && r.epithet, r.id + ' needs presentation text');
  for (const b of Object.keys(r.affinity)) assert.ok(BRANCHES[b], r.id + ' has unknown branch ' + b);
  for (const b of Object.keys(r.bonuses)) {
    assert.ok(b in prog.BASE_STATS || b === 'element', r.id + ' has unknown stat ' + b);
  }
}
for (const c of CLASSES) {
  assert.ok(!classIds.has(c.id), 'duplicate class ' + c.id); classIds.add(c.id);
  assert.ok(c.name && c.role && c.blurb, c.id + ' needs presentation text');
  for (const n of c.start) assert.ok(NODES[n] && NODES[n].tier === 1 && NODES[n].requires.length === 0, c.id + ' start node must be a root');
  for (const b of Object.keys(c.affinity)) assert.ok(BRANCHES[b], c.id + ' has unknown branch ' + b);
}

// fresh characters read as their calling, not as Wanderer
for (const id of ['archmage', 'battlemage', 'warden', 'druid', 'scout', 'juggernaut', 'wanderer']) {
  const s = createState(prog.startingPoints({ race: 'vaelwynian' }), { race: 'vaelwynian', cls: id });
  assert.ok(s.allocated[prog.classById[id].start[0]] || id === 'wanderer', id + ' starts with its root node');
  assert.strictEqual(classOf(s).id, id, 'a fresh ' + id + ' should read as ' + id + ', got ' + classOf(s).id);
  assert.strictEqual(prog.callingOf(s).id, id);
}

// race bonuses apply on top of base stats
const base = createState(0);
const stone = createState(0, { race: 'stoneborn' });
const sylvan = createState(0, { race: 'sylvani' });
const plainMods = modifiers(base), stoneMods = modifiers(stone), sylvanMods = modifiers(sylvan);
assert.strictEqual(plainMods.maxHealth, 100, 'no race -> untouched base stats');
assert.ok(stoneMods.maxHealth > plainMods.maxHealth + 15, 'Stoneborn are hardier');
assert.ok(stoneMods.armour > plainMods.armour, 'Stoneborn wear more armour');
assert.ok(stoneMods.moveSpeed < plainMods.moveSpeed, 'Stoneborn are slower');
assert.ok(sylvanMods.moveSpeed > plainMods.moveSpeed, 'Sylvani are quicker');
assert.ok(sylvanMods.maxMana > plainMods.maxMana, 'Sylvani have deeper wells');
assert.ok(stoneMods.maxMana < plainMods.maxMana, 'Stoneborn distrust sky-magic');
assert.strictEqual(prog.startingPoints({ race: 'vaelwynian' }), 7, 'Vaelwynians get one extra starting point');
assert.strictEqual(prog.startingPoints({ race: 'stoneborn' }), 6);
assert.strictEqual(prog.classById.archmage.element, 'arcane');
assert.strictEqual(createState(0, { cls: 'druid' }).element, 'plant', 'calling sets a default attunement');

// calling bonuses: a Scout is faster than a Warden before anyone spends a point
const scoutStart = createState(6, { race: 'vaelwynian', cls: 'scout' });
const wardenStart = createState(6, { race: 'vaelwynian', cls: 'warden' });
assert.ok(modifiers(scoutStart).moveSpeed > modifiers(wardenStart).moveSpeed + 0.3, 'Scout outpaces Warden');
assert.ok(modifiers(wardenStart).armour > modifiers(scoutStart).armour + 0.05, 'Warden out-armours Scout');

// element affinity from a calling feeds spell damage
const druidMods = modifiers(createState(0, { cls: 'druid' }));
assert.ok(druidMods.elements.plant >= 1.15, 'Druid has a plant affinity');

// callings can still grow into another class
const shifted = createState(60, { race: 'sylvani', cls: 'battlemage' });
for (const id of ['arc-1', 'arc-2', 'arc-3', 'mana-1', 'mana-2', 'mana-3', 'arc-4', 'x-elementalist']) {
  assert.ok(allocate(shifted, id).ok, 'should buy ' + id);
}
assert.strictEqual(classOf(shifted).id, 'archmage', 'a Battlemage who masters the arcane becomes an Archmage');
assert.strictEqual(prog.callingOf(shifted).id, 'battlemage', 'the calling stays on record');

// callings are taken up mid-game: a fresh traveller starts unbound, then takes a class
const fresh = createState(6, { race: 'ironblood' });
assert.strictEqual(fresh.cls, null, 'a new traveller has no calling yet');
assert.strictEqual(classOf(fresh).id, 'wanderer');
const picked = prog.takeCalling(fresh, 'warden');
assert.ok(picked.ok && picked.cls.id === 'warden');
assert.strictEqual(fresh.allocated['def-1'], true, 'taking a calling grants its root node free');
assert.strictEqual(fresh.points, 6, 'taking a calling costs no points');
assert.strictEqual(fresh.element, 'earth', 'calling sets the attunement');
assert.strictEqual(classOf(fresh).id, 'warden');
assert.ok(modifiers(fresh).armour > modifiers(createState(6, { race: 'ironblood' })).armour, 'calling bonuses apply at once');
assert.strictEqual(prog.takeCalling(fresh, 'druid').ok, false, 'a calling cannot be swapped once taken');
const unbound = createState(6, { race: 'sylvani' });
assert.ok(prog.takeCalling(unbound, 'wanderer').ok);
assert.strictEqual(unbound.cls, 'wanderer');
assert.strictEqual(prog.takeCalling(unbound, 'scout').ok, false, 'staying unbound closes the choice');
// creation with cls omitted equals applyStart semantics legacy path still works
const legacy = createState(6, { race: 'sylvani', cls: 'druid' });
assert.strictEqual(legacy.allocated['util-1'], true);
assert.strictEqual(classOf(legacy).id, 'druid');


// ---------------------------------------------------------------- wardrobe rules
const look0 = prog.defaultLook();
assert.deepStrictEqual(look0.unlocked.slice().sort(), ['peasant', 'ranger'], 'only Peasant and Ranger are free at the start');
assert.strictEqual(look0.clothes.top, 'ranger_jerkin');
// only Peasant/Ranger pieces can be worn at creation; the rest stay locked
assert.strictEqual(prog.pieceUnlocked(look0, 'top', 'peasant_tunic'), true);
assert.strictEqual(prog.pieceUnlocked(look0, 'top', 'ranger_jerkin'), true);
assert.strictEqual(prog.pieceUnlocked(look0, 'top', 'mage_robe'), false, 'mage robe is locked at the start');
assert.strictEqual(prog.pieceUnlocked(look0, 'armour', 'rune_plate'), false);
assert.strictEqual(prog.pieceUnlocked(look0, 'cloak', 'royal_mantle'), false);
assert.strictEqual(prog.equipPiece(look0, 'top', 'mage_robe').ok, false, 'cannot equip a locked piece');
assert.strictEqual(prog.equipPiece(look0, 'top', 'peasant_tunic').ok, true, 'can equip a free piece');
assert.strictEqual(look0.outfit, 'modular', 'modular rig replaces majority-vote outfit switching');
assert.strictEqual(prog.rigParts(look0).peasantBody, true, 'peasant top renders immediately even alongside ranger pieces');
assert.strictEqual(prog.rigParts(look0).rangerLegs, true, 'ranger trousers stay active alongside peasant top');
// individual pieces equip independently of each other
const look1 = prog.defaultLook();
assert.strictEqual(prog.equipPiece(look1, 'gloves', 'none').ok, true);
assert.strictEqual(look1.clothes.top, 'ranger_jerkin', 'taking off gloves keeps the jerkin');
assert.strictEqual(prog.equipPiece(look1, 'hood', 'ranger_hood').ok, true);
assert.strictEqual(look1.clothes.hood, 'ranger_hood');
assert.strictEqual(prog.rigParts(look1).hood, true, 'ranger hood is shown on the ranger rig');
assert.strictEqual(prog.rigParts(look1).bracer, false, 'gloves off hides the bracers');
assert.strictEqual(prog.rigParts(look1).belt, false, 'no belt at the start hides the belt mesh');
assert.strictEqual(prog.rigParts(look1).pauldron, false, 'no armour at the start hides the pauldrons');
assert.strictEqual(prog.rigParts(prog.defaultLook()).hood, false, 'the default ranger is bare-headed');
// a full peasant outfit enables only peasant meshes; default ranger enables ranger meshes
const pe = prog.defaultLook();
prog.equipPiece(pe, 'top', 'peasant_tunic'); prog.equipPiece(pe, 'trousers', 'peasant_trousers');
prog.equipPiece(pe, 'boots', 'peasant_shoes'); prog.equipPiece(pe, 'gloves', 'none');
assert.strictEqual(pe.outfit, 'modular');
assert.strictEqual(prog.rigParts(pe).peasantBody, true);
assert.strictEqual(prog.rigParts(pe).peasantLegs, true);
assert.strictEqual(prog.rigParts(pe).peasantFeet, true);
assert.strictEqual(prog.rigParts(pe).rangerBody, false);
assert.strictEqual(prog.defaultLook().outfit, 'modular');
// conflicts take the clashing piece off (when unlocked in a test look)
const rich = prog.defaultLook();
rich.unlocked = rich.unlocked.concat(['mage', 'plate', 'rune', 'traveller']);
assert.strictEqual(prog.equipPiece(rich, 'top', 'mage_robe').ok, true);
const clash = prog.equipPiece(rich, 'armour', 'plate_cuirass');
assert.ok(clash.ok && clash.cleared.includes('top'), 'plate cuirass takes off the mage robe');
assert.ok(['peasant_tunic', 'ranger_jerkin'].includes(rich.clothes.top), 'slot falls back to an unlocked piece');
assert.strictEqual(rich.clothes.armour, 'plate_cuirass');
// sanitise: old saves with only `outfit` migrate, locked pieces are dropped, bad values clamped
const migrated = prog.sanitiseLook({ gender: 'female', outfit: 'peasant', hair: 'long', tint: 5, weapon: 'staff_A' });
assert.strictEqual(migrated.clothes.top, 'peasant_tunic');
assert.strictEqual(migrated.clothes.trousers, 'peasant_trousers');
assert.strictEqual(migrated.clothes.boots, 'peasant_shoes');
assert.strictEqual(migrated.outfit, 'modular');
assert.strictEqual(migrated.height, 1);
assert.strictEqual(migrated.weapon, 'staff_A', 'legacy save with a weapon preserves it');
assert.ok(migrated.ownedWeapons.includes('staff_A'), 'legacy weapon is migrated into ownedWeapons');
// new travellers start completely unarmed with zero owned weapons
const unarmedStart = prog.defaultLook();
assert.strictEqual(unarmedStart.weapon, '', 'new traveller starts unarmed');
assert.deepStrictEqual(unarmedStart.ownedWeapons, [], 'new traveller owns no starting weapons');
assert.strictEqual(prog.weaponOwned(unarmedStart, ''), true, 'bare hands are always available');
assert.strictEqual(prog.weaponOwned(unarmedStart, 'sword_A'), false, 'unowned sword cannot be equipped');
assert.strictEqual(prog.equipWeapon(unarmedStart, 'sword_A').ok, false, 'equipWeapon rejects unowned weapon');
assert.strictEqual(prog.grantWeapon(unarmedStart, 'sword_A'), true, 'grantWeapon adds weapon to inventory');
assert.strictEqual(prog.equipWeapon(unarmedStart, 'sword_A').ok, true, 'owned weapon can be equipped');
assert.strictEqual(unarmedStart.weapon, 'sword_A');
assert.strictEqual(prog.equipWeapon(unarmedStart, '').ok, true, 'can unequip back to bare hands');
assert.strictEqual(unarmedStart.weapon, '');
// crafted save with unowned weapon resets to unarmed
const forged = prog.sanitiseLook({ weapon: 'sword_E', ownedWeapons: ['dagger_A'] });
assert.strictEqual(forged.weapon, '', 'weapon not in ownedWeapons is cleared to unarmed');
const hacked = prog.sanitiseLook({ clothes: { top: 'mage_robe', hood: 'ranger_hood' }, height: 5, skin: 99, eye: -3, accessories: { belt: 'studded_belt', neck: 'copper_amulet' }, unlocked: 'nope' });
assert.strictEqual(hacked.clothes.top, 'ranger_jerkin', 'a locked top in storage is replaced');
assert.strictEqual(hacked.clothes.hood, 'ranger_hood', 'an unlocked hood survives');
assert.strictEqual(hacked.accessories.belt, 'none', 'a locked belt in storage is replaced');
assert.strictEqual(hacked.accessories.neck, 'none', 'a locked necklace in storage is replaced');
assert.strictEqual(hacked.height, prog.HEIGHT_MAX, 'height is clamped');
assert.strictEqual(hacked.skin, prog.SKIN_TONES.length - 1, 'skin index is clamped');
assert.strictEqual(hacked.eye, 0, 'eye index is clamped');
assert.deepStrictEqual(hacked.unlocked.slice().sort(), ['peasant', 'ranger'], 'unlocks cannot be granted by a crafted save? (only default list accepted)');
// stat sheet: eight labelled bars with exact numbers plus race / calling / points
const sheet = prog.statSheet(createState(0, { race: 'stoneborn' }));
assert.strictEqual(sheet.stats.length, 8);
assert.deepStrictEqual(sheet.stats.map((r) => r.key), ['maxHealth', 'maxMana', 'power', 'strength', 'agility', 'defence', 'moveSpeed', 'manaRegen']);
for (const row of sheet.stats) {
  assert.ok(row.label && row.label.indexOf('stat.') === 0, 'row has an i18n label key');
  assert.ok(typeof row.text === 'string' && row.text.length > 0, 'row shows an exact value');
  assert.ok(row.frac > 0 && row.frac <= 1, 'bar fill is bounded');
}
assert.strictEqual(sheet.stats[0].text, String(Math.round(modifiers(createState(0, { race: 'stoneborn' })).maxHealth)), 'health bar shows the exact value');
assert.strictEqual(sheet.race, 'stoneborn');
const sheet2 = prog.statSheet(createState(4, { race: 'sylvani', cls: 'scout' }));
assert.ok(Number(sheet2.stats.find((r) => r.key === 'agility').value) > Number(sheet.stats.find((r) => r.key === 'agility').value), 'a Scout rates higher in Agility than an unbound Stoneborn');
assert.strictEqual(typeof sheet2.points, 'number');

// weapon fit: every catalogued piece has a mount, target length and grip
const TARGET_RANGE = {
  swords: [0.9, 1.6], daggers: [0.35, 0.55], axes: [0.6, 1.1], hammers: [0.6, 1.1],
  polearms: [1.7, 2.2], bows: [1.3, 1.7], fighting_staffs: [1.55, 1.85], wizard_staffs: [1.55, 1.9],
  wands: [0.25, 0.65], shields: [0.65, 1.0], fists: [0.1, 0.3]
};
// source lengths of the weapons that ship at real-world scale (grip-pivoted);
// everything else is authored oversized and must be scaled down
const REAL_SCALE = { staff_crystal: 1.60, wand_wooden: 0.35 };
for (const cat of prog.WEAPON_CATS) {
  for (const id of cat.items) {
    if (!id) { assert.strictEqual(prog.weaponFit(id), null, 'empty hand has no weapon fit'); continue; }
    const fit = prog.weaponFit(id);
    assert.ok(fit, 'weapon ' + id + ' has fit data');
    assert.strictEqual(fit.cat, cat.id, id + ' sits in its catalogued category');
    assert.strictEqual(prog.weaponCategory(id), cat.id);
    assert.ok(fit.len > 0 && fit.target > 0 && fit.grip.length === 3 && fit.rot.length === 3 && fit.palm.length === 3, id + ' fit is complete');
    assert.ok(Math.abs(fit.scale - fit.target / fit.len) < 1e-9, id + ' scale matches target / source length');
    // the small real-scale wand is enlarged to stay readable in the hand
    if (REAL_SCALE[id]) assert.ok(fit.scale > 0.25 && fit.scale <= 1.5, id + ' keeps its authored scale');
    else assert.ok(fit.scale > 0.25 && fit.scale < 0.95, id + ' is rescaled into human proportions');
    const range = TARGET_RANGE[cat.id];
    assert.ok(fit.target >= range[0] && fit.target <= range[1], id + ' target length ' + fit.target + ' is in range');
  }
}
for (const id of Object.keys(REAL_SCALE)) {
  assert.ok(Math.abs(prog.WEAPON_FIT[id].len - REAL_SCALE[id]) < 1e-9, id + ' source length matches its GLB');
}
assert.ok(Object.keys(prog.WEAPON_FIT).length === 38, 'all weapon GLBs have fit entries');
assert.strictEqual(prog.WEAPON_FIT.bow_A_withString.cat, 'bows');
assert.deepStrictEqual(prog.WEAPON_MOUNT.bows.rot, [0, -90, -90]);
// baked skin and eye material naming matches extract-more.py
assert.strictEqual(prog.skinMaterialName(0), 'MI_Skin_0');
assert.strictEqual(prog.skinMaterialName(5), 'MI_Skin_5');
assert.strictEqual(prog.skinMaterialName(99), 'MI_Skin_5');
assert.strictEqual(prog.skinMaterialName(-2), 'MI_Skin_0');
assert.strictEqual(prog.eyeMaterialName(3, 4), 'MI_Eyes_3_4');
assert.strictEqual(prog.eyeMaterialName(99, -1), 'MI_Eyes_5_0');

// the Python bake and these tables must name the same tones, or a look would
// request a material that was never baked into the GLBs
const fs = require('node:fs');
const path = require('node:path');
const bake = fs.readFileSync(path.join(__dirname, '..', 'extract-more.py'), 'utf8');
function pyTones(name) {
  const m = bake.match(new RegExp('^' + name + '\\s*=\\s*\\[([^\\]]*)\\]', 'm'));
  return m ? m[1].match(/#[0-9a-fA-F]{6}/g) : null;
}
assert.deepStrictEqual(pyTones('SKIN_TONES'), prog.SKIN_TONES.map((t) => t[0]), 'skin tones match extract-more.py');
assert.deepStrictEqual(pyTones('EYE_TONES'), prog.EYE_TONES.map((t) => t[0]), 'eye tones match extract-more.py');
assert.ok(prog.defaultLook().skin >= 0 && prog.defaultLook().skin < prog.SKIN_TONES.length, 'default skin is a baked tone');
assert.ok(prog.defaultLook().eye >= 0 && prog.defaultLook().eye < prog.EYE_TONES.length, 'default eye is a baked tone');

console.log('PASS: progression — ' + Object.keys(NODES).length + ' nodes across ' + Object.keys(BRANCHES).length +
  ' branches, ' + allRaces.length + ' races, ' + CLASSES.length + ' callings, crossovers gated, builds diverge, ' +
  total + ' points to complete');
