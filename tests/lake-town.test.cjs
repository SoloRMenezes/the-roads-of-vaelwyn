/* The permanent lake town, causeway and converging settlement approaches. */
const assert = require('node:assert/strict');
const { generate } = require('../src/world.js');
const Settlements = require('../src/settlements.js');
const world = generate({ seed: 14281, radius: 1, auto: false });
const G = world.geo, lake = G.lake, site = G.siteInCell(8, -6);
assert.equal(site.id, 'site-merehold');
assert.equal(site.examSite, 'first-class-wizard');
assert.equal(world.siteMarker(site).examSite, site.examSite);
assert.deepEqual(Settlements.gateDirs(site), [1]);
assert.equal(G.siteAt(lake.x, lake.z).id, site.id);
assert.equal(world.siteFloor(site), lake.floor);
for (let a = 0; a < 16; a++) {
  const t = a * Math.PI / 8;
  const x = r => lake.x + r * Math.cos(t), z = r => lake.z + r * Math.sin(t);
  assert.ok(Math.abs(world.height(x(180), z(180)) - lake.floor) < 0.02, 'level island');
  assert.ok(world.height(x(400), z(400)) < world.waterLevel, 'submerged lake bed');
  if (a !== 4) assert.equal(world.surface(x(400), z(400)), 'water', 'open water surrounds the town');
  assert.ok(world.height(x(565), z(565)) > world.waterLevel, 'dry shore');
}
const link = G.siteLinks(site)[0];
assert.ok(link && link.id === 'merehold-road', 'town has a road connection');
const bridge = link.bridges[0];
assert.equal(bridge.id, 'merehold-causeway');
assert.ok(bridge.y > world.waterLevel + 0.9 && bridge.span > 250);
assert.equal(world.surface(bridge.cx, bridge.cz), 'stone', 'walkable deck over lake');
assert.ok(world.bridgesForChunk(Math.floor(bridge.cx / 64), Math.floor(bridge.cz / 64))
  .some(b => b.bridge === bridge.id));
// Each end and the middle must remain walkable when the centre chunk is unloaded.
const Physics = require('../src/physics.js');
for (const dz of [280, 320, 417, 520, 555]) {
  const x = lake.x, z = lake.z + dz;
  const chunk = world.chunkData(Math.floor(x / 64), Math.floor(z / 64));
  const deck = Physics.collidersFor(chunk).find(c => c.id.startsWith('merehold-causeway'));
  assert.ok(deck && Math.abs(deck.top - bridge.y) < 1e-6, 'streamed causeway collider at ' + dz);
}
const lanes = Settlements.siteLanes(site);
const distanceTo = (p, l) => {
  const dx = l.b[0] - l.a[0], dz = l.b[1] - l.a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - l.a[0]) * dx + (p[1] - l.a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p[0] - l.a[0] - t * dx, p[1] - l.a[1] - t * dz);
};
for (const l of lanes.filter(l => l.id.includes('lane-z-join'))) {
  const p = l.b;
  assert.ok(lanes.some(q => q.id.includes('lane-x') && distanceTo(p, q) < 0.01), 'branch meets main street');
}
assert.ok(lanes.some(l => l.id.includes('lane-z-join')), 'staggered junctions exist');
console.log('PASS: lake town — island, water, causeway, gate and converging lanes');
