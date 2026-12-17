const assert = require('node:assert/strict');
const P = require('../src/physics.js');

const house = { id: 'test', kind: 'building', x: 10, y: 0, z: -4,
  rotation: 90, width: 10, depth: 9, storeys: 2 };
const S = P.HOUSE_SCALE;
const L = P.houseLayout(house);
const shell = P.houseLayout(house, true);
assert.equal(shell.furniture, undefined);
assert.equal(shell.W, L.W);
assert.equal(shell.hearth.x, L.hearth.x);
assert.equal(P.insideHouse(house, { x: 10, y: 0.1, z: -4 }), true);
assert.equal(P.insideHouse(house, { x: 10 + L.D / 2 * S + 0.1, y: 0.1, z: -4 }), false);
assert.equal(P.insideHouse(house, { x: 10, y: 20, z: -4 }), false);
assert.equal(P.insideHouse(house, { x: 10, y: 0.1, z: -4 + L.W / 2 * S + 0.1 }), false);
const wrap = (a, b) => ((b - a + 50) % 100 + 100) % 100 - 50;
assert.equal(P.insideHouse({ ...house, x: -49, rotation: 0 }, { x: 49, y: 0.1, z: -4 }, wrap), true);

const flatHouse = { ...house, x: 0, z: 0, rotation: 0 };
const world = { half: 400, waterLevel: -1.4, spawn: { x: 0, z: 0 },
  objects: [flatHouse], height: () => 0, slope: () => 0, surface: () => 'organic' };
function jump(floor, mult) {
  const c = new P.Controller(world);
  c.position = { x: 0, y: (floor * L.H + L.floorTop) * S, z: (L.innerF - 0.65) * S };
  let peak = c.position.y;
  for (let i = 0; i < 100; i++) {
    c.update(1 / 120, { jump: i === 0, jumpMult: mult });
    peak = Math.max(peak, c.position.y);
  }
  return peak;
}
const floorY = L.floorTop * S;
const underside = (L.H + L.floorTop - 0.3) * S;
assert.ok(jump(0, 1) - floorY > 1.4, 'normal jump has room for its full arc');
assert.ok(jump(0, 3) + 1.72 <= underside + 0.015, 'boosted jump stops at upper floor');
assert.ok(jump(1, 3) + 1.72 <= (L.storeys * L.H - 0.08) * S + 0.015, 'top ceiling stops boosted jump');
console.log('PASS: interior loading footprints, rotated/wrapped houses, jump headroom and ceilings');
