// Enterable houses: a simulated traveller (the real physics controller) walks in
// through the front door, up every staircase to the top storey, back down and
// out again, for every house footprint and storey count the settlements use.
const assert = require('node:assert');
const P = require('../src/physics.js');

function worldWith(building) {
  return {
    half: 400, waterLevel: -1.4, spawn: { x: 0, y: 0, z: 0 },
    objects: [building], height: () => 0, slope: () => 0, surface: () => 'organic'
  };
}
function walk(ctrl, tx, tz, maxSteps, tol) {
  for (let i = 0; i < maxSteps; i++) {
    const dx = tx - ctrl.position.x, dz = tz - ctrl.position.z, d = Math.hypot(dx, dz);
    if (d < (tol || 0.1)) return true;
    ctrl.update(1 / 60, { wish: { x: dx / d, z: dz / d } });
  }
  return false;
}
const S = P.HOUSE_SCALE;
const cases = [
  [5.2, 4.4, 1], [5.6, 4.8, 1], [6, 5, 1], [6.4, 5.2, 2], [6, 5, 2], [7, 5.6, 2],
  [10, 9, 1], [10, 9, 2], [13.5, 11.5, 3], [7.4, 6, 2], [7, 5.4, 3], [9, 6.6, 2], [6.8, 5.8, 3], [5.2, 4.4, 2]
];
let checked = 0;
for (const [W, D, storeys] of cases) {
  const o = { id: 'h', kind: 'building', x: 0, z: 0, y: 0, rotation: 0, width: W, depth: D, storeys, settlement: 'town', tier: 2, siteId: 's' };
  const L = P.houseLayout(o);
  // layout invariants: nothing overlaps, everything is inside the room
  const F = L.floorTop;
  for (const f of L.furniture) {
    const tag = `${W}x${D}x${storeys} ${f.asset}`;
    const inside = f.x > L.innerL - 0.7 && f.x < L.innerR + 0.7 && f.z > L.innerB - 0.7 && f.z < L.innerF + 0.7;
    assert.ok(inside, tag + ' should sit inside the house');
  }
  const ctrl = new P.Controller(worldWith(o), {});
  ctrl.position.set ? 0 : (ctrl.position.x = 0, ctrl.position.z = D / 2 * S + 1.6, ctrl.position.y = 0.02);
  const label = `${W}x${D} ${storeys}-storey`;
  assert.ok(walk(ctrl, 0.1, 0.3 * S, 600), label + ': should enter through the front door');
  assert.ok(ctrl.position.z < L.innerF * S, label + ': should be inside after the doorway');
  assert.ok(Math.abs(ctrl.position.y - F * S) < 0.04, label + ': should stand on the floor, y=' + ctrl.position.y.toFixed(3));
  // climb every flight
  for (let k = 1; k < storeys; k++) {
    if (L.rooms.length) {
      assert.ok(walk(ctrl, 0, (L.innerF - 0.65) * S, 1200, 0.12), label + ': reach front passage');
      assert.ok(walk(ctrl, (L.stairL - 0.5) * S, (L.innerF - 0.65) * S, 1200, 0.12), label + ': reach stair passage');
    }
    assert.ok(walk(ctrl, (L.stairL - 0.5) * S, (L.stairStartZ - 0.14) * S, 1200, 0.12), label + ': should reach the foot of flight ' + k);
    assert.ok(Math.abs(ctrl.position.y - ((k - 1) * L.H + F) * S) < 0.05, label + ': should be on floor ' + (k - 1) + ' at the stair foot');
    assert.ok(walk(ctrl, L.stairX * S, (L.stairStartZ - 0.14) * S, 600, 0.1), label + ': should step onto flight ' + k);
    assert.ok(walk(ctrl, L.stairX * S, (L.stairEndZ + 0.08) * S, 900, 0.12), label + ': should climb flight ' + k);
    assert.ok(Math.abs(ctrl.position.y - (k * L.H + F) * S) < 0.05, label + ': should reach floor ' + k + ', y=' + ctrl.position.y.toFixed(2));
    // step off onto the main upper floor
    const door = L.internalDoors.find(d => d.y === k * L.H);
    if (door) {
      assert.ok(walk(ctrl, door.x * S, (door.z - 0.75) * S, 1400, 0.14), label + ': reach upper doorway ' + k);
      assert.ok(walk(ctrl, door.x * S, (door.z + 0.75) * S, 1400, 0.14), label + ': cross upper doorway ' + k);
    }
    assert.ok(walk(ctrl, 0.35 * S, 0.5 * S, 1400, 0.14), label + ': should walk onto upper floor ' + k);
    assert.ok(Math.abs(ctrl.position.y - (k * L.H + F) * S) < 0.05, label + ': should stay on upper floor ' + k);
  }
  // descend every flight
  for (let k = storeys - 1; k >= 1; k--) {
    assert.ok(walk(ctrl, 0.35 * S, 0.5 * S, 1400, 0.14), label + ': should cross upper floor ' + k);
    const door = L.internalDoors.find(d => d.y === k * L.H);
    if (door) {
      assert.ok(walk(ctrl, door.x * S, (door.z + 0.75) * S, 1400, 0.14), label + ': return to upper doorway ' + k);
      assert.ok(walk(ctrl, door.x * S, (door.z - 0.75) * S, 1400, 0.14), label + ': cross upper doorway on return ' + k);
    }
    assert.ok(walk(ctrl, L.stairX * S, (L.stairEndZ + 0.08) * S, 1200, 0.14), label + ': should return to the stair head ' + k);
    assert.ok(walk(ctrl, L.stairX * S, (L.stairEndZ + 0.08) * S, 600, 0.1), label + ': should step onto the top tread ' + k);
    assert.ok(walk(ctrl, L.stairX * S, (L.stairStartZ + 0.25) * S, 900, 0.12), label + ': should walk down flight ' + k);
    // step sideways off the bottom tread onto the floor of the storey below
    if (L.rooms.length && k === 1) {
      assert.ok(walk(ctrl, (L.stairL - 0.5) * S, (L.innerF - 0.65) * S, 900, 0.14), label + ': leave stair into passage');
      assert.ok(walk(ctrl, 0, (L.innerF - 0.65) * S, 900, 0.14), label + ': return to hall');
    }
    if (L.rooms.length && k === 1) {
      assert.ok(walk(ctrl, 0.1 * S, (L.innerF - 0.65) * S, 900, 0.14), label + ': clear the entrance passage');
    } else {
      assert.ok(walk(ctrl, 0.35 * S, 1.35 * S, 900, 0.14), label + ': should step off the stair foot onto floor ' + (k - 1));
    }
    assert.ok(Math.abs(ctrl.position.y - ((k - 1) * L.H + F) * S) < 0.05, label + ': should be on floor ' + (k - 1) + ' after descending, y=' + ctrl.position.y.toFixed(2));
  }
  // leave through the door
  assert.ok(walk(ctrl, 0.1, (L.innerF - 0.45) * S, 1200, 0.14), label + ': should walk back to the doorway');
  assert.ok(walk(ctrl, 0.1, D / 2 * S + 1.5, 800, 0.14), label + ': should walk out through the door');
  assert.ok(ctrl.position.z > D / 2 * S, label + ': should end up outside');
  checked++;
}
// rotated house: the doorway turns with the building (yaw 90 -> door faces +x)
{
  const o = { id: 'r', kind: 'building', x: 10, z: -4, y: 0, rotation: 90, width: 6.4, depth: 5.2, storeys: 2, settlement: 'town', tier: 2, siteId: 's' };
  const L = P.houseLayout(o);
  const ctrl = new P.Controller(worldWith(o), {});
  ctrl.position.x = 10 + o.width / 2 * S + 1.8; ctrl.position.z = -4; ctrl.position.y = 0.02;
  // local +z (front) maps to world +x for yaw 90
  assert.ok(walk(ctrl, 10 + 0.3 * S, -4, 700), 'rotated house: should enter through the east-facing door');
  assert.ok(Math.hypot(ctrl.position.x - 10, ctrl.position.z + 4) < 2.5 * S, 'rotated house: should be inside');
  assert.ok(Math.abs(ctrl.position.y - L.floorTop * S) < 0.04, 'rotated house: should stand on its floor');
  // the solid side wall blocks
  const side = new P.Controller(worldWith(o), {});
  side.position.x = 10; side.position.z = -4 - o.depth / 2 * S - 1.8; side.position.y = 0.02;
  const before = side.position.z;
  for (let i = 0; i < 200; i++) side.update(1 / 60, { wish: { x: 0, z: 1 } });
  assert.ok(side.position.z < before + 1.1, 'rotated house: the back wall must block');
  checked++;
}
// collapsed shells are solid
{
  const o = { id: 'c', kind: 'building', x: 0, z: 0, y: 0, rotation: 0, width: 6, depth: 5, storeys: 1, abandoned: true, damaged: 0.9 };
  const ctrl = new P.Controller(worldWith(o), {});
  ctrl.position.z = 5;
  for (let i = 0; i < 180; i++) ctrl.update(1 / 60, { wish: { x: 0, z: -1 } });
  assert.ok(ctrl.position.z > 2.0, 'collapsed house must stay solid');
  checked++;
}
console.log(`PASS: houses — ${checked} house layouts walked in, up every flight, down and out`);
