const assert = require('node:assert/strict');
const { generate } = require('../src/world.js');
const w = generate({ seed: 14281, radius: 0, auto: false });
let site;
for (let z = -60; z < 60 && !site; z++) for (let x = -60; x < 60 && !site; x++) {
  const s = w.geo.siteInCell(x, z);
  if (s && s.riverVillage && s.kind === 'village') site = s;
}
assert.ok(site, 'a village can retain a natural river');
const objects = w.siteObjects(site);
const bridges = objects.filter(o => o.kind === 'bridge');
assert.ok(bridges.length > 0, 'lanes have bridge decks across the river');
const overWater = bridges.find(b => w.height(b.x, b.z) < w.waterLevel);
assert.ok(overWater, 'riverbed stays below a bridge');
assert.equal(w.surface(overWater.x, overWater.z), 'stone', 'bridge is walkable');
assert.ok(objects.filter(o => o.residential).length >= 100, 'river village retains its population');
let water = 0;
for (let x = -site.radius; x <= site.radius; x += 8) for (let z = -site.radius; z <= site.radius; z += 8) {
  if (Math.hypot(x, z) < site.radius * 0.8 && w.height(site.x + x, site.z + z) < w.waterLevel) water++;
}
assert.ok(water > 0, 'river continues through the built-up area');
console.log('PASS river village', site.name, bridges.length, 'decks', water, 'wet samples');
