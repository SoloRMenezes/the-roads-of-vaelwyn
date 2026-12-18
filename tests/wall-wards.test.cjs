const assert = require('node:assert/strict');
const { crossesCrest } = require('../src/wallmesh');
const { WALLS } = require('../src/settlements');

assert.ok(WALLS.inner.height > WALLS.city.height);
assert.ok(WALLS.inner.thickness > WALLS.city.thickness);
assert.ok(WALLS.city.height > WALLS.town.height);
for (const rotation of [0, 37, 90, 180, 270]) {
  const wall = { wallClass: 'city', rotation, length: 6, height: 18, y: 3 };
  const r = rotation * Math.PI / 180;
  const point = (x, z, y) => ({ x: x * Math.cos(r) + z * Math.sin(r), z: -x * Math.sin(r) + z * Math.cos(r), y });
  assert.ok(crossesCrest(wall, point(0, -2, 22), point(0, 2, 22)));
  assert.ok(!crossesCrest(wall, point(4, -2, 22), point(4, 2, 22)));
  assert.ok(!crossesCrest(wall, point(0, -2, 5), point(0, 2, 5)));
  assert.ok(!crossesCrest({ ...wall, gate: true }, point(0, -2, 22), point(0, 2, 22)));
}
console.log('PASS: wall dimensions and crest wards');
