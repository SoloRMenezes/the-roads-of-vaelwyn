const assert = require('node:assert/strict');
const W = require('../src/wild-spawns.js');
const L = require('../src/life.js');
const E = require('../src/encounters.js');
const D = (a, b) => {
  const d = Math.abs(a - b) % W.WORLD_CHUNKS;
  return Math.min(d, W.WORLD_CHUNKS - d) * 64;
};
for (const seed of [14281, 1, 8472]) {
  const slots = W.slots(seed);
  assert.deepEqual(slots, W.slots(seed));
  assert.ok(slots.length > 200 && slots.length <= 484);
  let nearest = Infinity, wildlife = 0, encounters = 0;
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i];
    assert.equal(W.slotFor(seed, a.cx, a.cz).kind, a.kind);
    assert.deepEqual(W.slotFor(seed, a.cx + W.WORLD_CHUNKS, a.cz), W.slotFor(seed, a.cx, a.cz));
    for (let j = 0; j < i; j++) {
      const b = slots[j], d = Math.hypot(D(a.cx, b.cx), D(a.cz, b.cz));
      nearest = Math.min(nearest, d);
      assert.ok(d >= W.MIN_SPACING, 'slots must stay apart across world seams');
    }
    const wild = W.wildlife(seed, a.cx, a.cz, 'woodland', L);
    const ctx = { biome: 'woodland', x0: a.cx * 64, z0: a.cz * 64, size: 64, safe: false };
    const plan = W.encounters(seed, a.cx, a.cz, ctx, E);
    const herds = new Set(wild.animals.map(x => x.species)).size;
    assert.ok(herds + wild.packs.length + plan.groups.length <= 1, 'one group or singleton per slot');
    if (wild.animals.length || wild.packs.length) wildlife++;
    if (plan.groups.length) encounters++;
    assert.deepEqual(W.encounters(seed, a.cx, a.cz, { ...ctx, safe: true }, E).groups, []);
  }
  assert.ok(wildlife > 20 && encounters > 20);
  console.log('seed', seed, 'slots', slots.length, 'nearest km', (nearest / 1000).toFixed(2), 'wildlife', wildlife, 'encounters', encounters);
}
assert.deepEqual(W.wildlife(14281, 0, 0, 'woodland', L), { animals: [], packs: [] });
console.log('PASS: sparse wild spawns, grouping, determinism and torus spacing');
const Geo = require('../src/geography.js');
assert.equal(Geo.SIZE / Geo.CHUNK, W.WORLD_CHUNKS);
const geo = Geo.create({ seed: 14281 });
const slots = W.slots(14281);
const guards = [{ x: -96, z: -108, id: 'ruin-fallen-ring' }];
for (let z = -24; z <= 24; z++) for (let x = -24; x <= 24; x++) {
  const site = geo.siteInCell(x, z);
  if (site && site.ruin && W.guardianAllowed(14281, site, geo)) guards.push(site);
}
assert.ok(guards.length > 1, 'some remote ruins have guardians');
for (const g of guards) {
  assert.ok(W.guardianAllowed(14281, g, geo));
  const dist = (x, z) => Math.hypot(geo.wrapDelta(g.x, x), geo.wrapDelta(g.z, z));
  for (const s of slots) assert.ok(dist((s.cx + 0.5) * 64, (s.cz + 0.5) * 64) >= W.MIN_SPACING);
  for (const other of guards) if (g !== other) assert.ok(dist(other.x, other.z) >= W.MIN_SPACING);
}
console.log('PASS: ruin guardians also respect spacing', guards.length);
