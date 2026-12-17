const assert = require('node:assert/strict');
const Geo = require('../src/geography.js');
for (const seed of [14281, 1, 8472]) {
  const geo = Geo.create({ seed });
  const points = geo.continentDestinations();
  assert.equal(points.length, 5);
  assert.deepEqual(points, geo.continentDestinations());
  for (const p of points) {
    const land = geo.continentAt(p.x, p.z);
    assert.equal(land.name, p.name);
    assert.equal(land.demon, p.demon);
    assert.ok(land.land && land.landness > 0.35);
  }
  if (seed === 14281) console.log(points.map(p => p.name + ' ' + p.x + ', ' + p.z).join(' | '));
}
console.log('PASS: continent travel destinations are dry, named and deterministic');
