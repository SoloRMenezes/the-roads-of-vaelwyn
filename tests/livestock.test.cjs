const assert = require('node:assert/strict');
const W = require('../src/world.js').generate({ seed: 14281, radius: 1, auto: false });
const L = require('../src/life.js');
for (const kind of ['hamlet', 'village', 'town', 'city']) {
  let site;
  for (let z = -16; z <= 16 && !site; z++) for (let x = -16; x <= 16; x++) {
    const s = W.geo.siteInCell(x, z);
    if (s && s.kind === kind && !s.home) { site = s; break; }
  }
  assert.ok(site, kind);
  const marker = W.siteMarker(site), objects = W.siteObjects(site);
  assert.ok(marker.livestockYards.length > 0, kind + ' has a yard');
  for (const yard of marker.livestockYards) {
    assert.ok(objects.some(o => o.asset === 'sw_barn' && o.livestockYard?.id === yard.id));
    assert.ok(objects.some(o => o.asset === 'sw_fence' && o.id.includes('livestock-fence')));
    const animals = L.planLivestock(yard, W.seed);
    assert.deepEqual(animals, L.planLivestock(yard, W.seed), 'deterministic');
    for (const species of ['cow', 'sheep', 'pig', 'goat', 'rooster'])
      assert.ok(animals.filter(a => a.species === species).length >= 2, species + ' group');
    for (const a of animals) {
      assert.ok(Math.abs(a.x - yard.x) <= yard.hx && Math.abs(a.z - yard.z) <= yard.hz);
      assert.equal(a.yard.id, yard.id);
    }
    const chunk = W.chunkData(Math.floor(yard.x / 64), Math.floor(yard.z / 64));
    assert.equal(chunk.livestockYards.filter(y => y.id === yard.id).length, 1, 'yard streams once');
  }
}
console.log('PASS: livestock — barns, fences, grouped animals and per-yard streaming');
