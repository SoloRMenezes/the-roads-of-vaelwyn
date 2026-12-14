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

console.log('PASS: progression — ' + Object.keys(NODES).length + ' nodes across ' + Object.keys(BRANCHES).length +
  ' branches, crossovers gated, builds diverge, ' + total + ' points to complete');
