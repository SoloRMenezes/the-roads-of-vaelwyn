const assert = require('node:assert/strict');
const P = require('../src/physics');
const S = P.HOUSE_SCALE;
function walk(ctrl, x, z) {
  for (let i = 0; i < 1800; i++) {
    const dx = x * S - ctrl.position.x, dz = z * S - ctrl.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.12) return;
    ctrl.update(1 / 60, { wish: { x: dx / d, z: dz / d } });
  }
  assert.fail('blocked before reaching ' + x + ',' + z + ' from ' + ctrl.position.x + ',' + ctrl.position.z);
}
for (const width of [10, 12, 15]) for (const depth of [9, 11.5])
for (const storeys of [1, 2]) for (const floorplan of [0, 1, 2, 3, 4]) {
  const o = { id: 'plan', kind: 'building', x: 0, y: 0, z: 0, width, depth, storeys, floorplan };
  const L = P.houseLayout(o);
  for (const kind of ['bedroom', 'bathroom', 'entrance', 'corridor', 'kitchen', 'living'])
    assert.ok(L.rooms.some(r => r.kind === kind), kind);
  assert.equal(L.fixtures.length, 2);
  assert.ok(L.internalDoors.length >= 6);
  const hall = L.rooms.find(r => r.kind === 'corridor');
  const hallZ = (hall.back + hall.front) / 2;
  const world = { half: 400, waterLevel: -1.4, spawn: { x: 0, y: 0, z: 0 },
    objects: [o], height: () => 0, slope: () => 0, surface: () => 'organic' };
  const ctrl = new P.Controller(world, {});
  ctrl.position.z = (depth / 2 + 1.6) * S;
  ctrl.position.y = 0.02;
  walk(ctrl, 0, L.innerF - 0.65);
  walk(ctrl, 0, hallZ);
  for (const d of L.internalDoors.filter(d => d.axis === 'x' && !d.y)) {
    walk(ctrl, d.x, hallZ);
    walk(ctrl, d.x, d.z + d.swing * 0.7);
    walk(ctrl, d.x, hallZ);
  }
  walk(ctrl, 0, hallZ);
  walk(ctrl, 0, L.innerF - 0.65);
  // Check the connecting doorway from both sides independently of furniture
  // elsewhere in the room.
  const link = L.internalDoors.find(d => d.axis === 'z');
  ctrl.position.x = (link.x + 0.7) * S;
  ctrl.position.z = link.z * S;
  ctrl.position.y = L.floorTop * S;
  walk(ctrl, link.x - 0.7, link.z);
  walk(ctrl, link.x + 0.7, link.z);
}
console.log('PASS: reference house plans and corridor doorways');
