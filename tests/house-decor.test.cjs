const assert = require('node:assert/strict');
const P = require('../src/physics');
let rugs = 0, counters = 0;
for (const width of [7, 10, 12, 15]) for (const depth of [7, 9, 11.5])
for (let plan = 0; plan < 5; plan++) {
  const L = P.houseLayout({ id: 'decor' + plan, kind: 'building', x: 0, y: 0, z: 0,
    width, depth, storeys: 1, floorplan: plan });
  for (const d of L.decor || []) {
    assert.ok(d.w > 0 && d.d > 0);
    assert.ok(d.x - d.w / 2 >= L.innerL - 0.1 && d.x + d.w / 2 <= L.innerR + 0.1);
    assert.ok(d.z - d.d / 2 >= L.innerB - 0.1 && d.z + d.d / 2 <= L.innerF + 0.1);
    if (d.kind === 'rug') rugs++;
    if (d.kind === 'counter') counters++;
  }
}
assert.ok(rugs && counters);
console.log('PASS: house decor bounds, rugs and kitchen counters');
