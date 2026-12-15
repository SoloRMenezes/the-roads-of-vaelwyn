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

console.log('PASS: progression — ' + Object.keys(NODES).length + ' nodes across ' + Object.keys(BRANCHES).length +
  ' branches, ' + allRaces.length + ' races, ' + CLASSES.length + ' callings, crossovers gated, builds diverge, ' +
  total + ' points to complete');
