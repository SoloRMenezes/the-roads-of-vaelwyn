const assert = require('node:assert');
const { Controller } = require('../src/physics.js');

// A test world: flat ground, one house wall, one tree trunk.
function world() {
  const w = {
    half: 100,
    waterLevel: -0.6,
    spawn: { x: 0, y: 0, z: 0 },
    objects: [
      { id: 'house-01', kind: 'building', x: 0, z: -6, y: 0, rotation: 0, width: 4.4, depth: 4.2, storeys: 1 },
      { id: 'tree-000', kind: 'tree', x: 6, z: 0, y: 0, scale: 1 },
      { id: 'prop-well', kind: 'prop', asset: 'well', x: -6, z: 0, y: 0 }
    ]
  };
  w.height = () => 0;
  w.slope = () => 0;
  w.surface = () => 'organic';
  return w;
}

function step(c, dt, frames, input) {
  for (let i = 0; i < frames; i++) c.update(dt, input || {});
  return c;
}

// --- stands on the ground ------------------------------------------------
let c = new Controller(world());
assert.ok(Math.abs(c.position.y) < 0.05, 'should start standing');
assert.strictEqual(c.grounded, true);

// --- walks forward -------------------------------------------------------
step(c, 1 / 60, 60, { wish: { x: 0, z: -1 } });
assert.ok(c.position.z < -3, 'should have walked forward, z=' + c.position.z.toFixed(2));

// --- blocked by the house wall (front wall, right of the doorway) --------
const wallC = new Controller(world());
wallC.position.x = 1.8;
step(wallC, 1 / 60, 240, { wish: { x: 0, z: -1 } });
assert.ok(wallC.position.z > -6, 'must not walk through the wall');
assert.ok(wallC.position.z < -6 + 3.3, 'should stop just short of it, z=' + wallC.position.z.toFixed(2));

// --- the doorway is walkable: in through the front door, stopped by the back wall
const doorC = new Controller(world());
step(doorC, 1 / 60, 180, { wish: { x: 0, z: -1 } });
assert.ok(doorC.position.z < -6, 'should walk in through the door, z=' + doorC.position.z.toFixed(2));
assert.ok(Math.abs(doorC.position.y - 0.085 * 0.98) < 0.03, 'should stand on the house floor, y=' + doorC.position.y.toFixed(3));
assert.ok(doorC.position.z > -9.5, 'the back wall should stop the player, z=' + doorC.position.z.toFixed(2));

// --- slides around the tree instead of sticking -------------------------
const treeC = new Controller(world());
treeC.position.x = 2.2;
step(treeC, 1 / 60, 120, { wish: { x: 1, z: 0 } });
assert.ok(Math.hypot(treeC.position.x - 6, treeC.position.z) > 0.7, 'tree must push the player out');
assert.ok(treeC.position.x > 3, 'forward progress should continue around the trunk');

// --- well blocks ---------------------------------------------------------
const wellC = new Controller(world());
wellC.position.x = -2;
step(wellC, 1 / 60, 180, { wish: { x: -1, z: 0 } });
assert.ok(wellC.position.x > -5.2, 'well should be solid, x=' + wellC.position.x.toFixed(2));

// --- jump leaves the ground and lands -----------------------------------
const jumpC = new Controller(world());
jumpC.update(1 / 60, { jump: true });
assert.ok(jumpC.velocity.y > 0, 'jump should give upward velocity');
assert.strictEqual(jumpC.grounded, false);
let peak = 0;
for (let i = 0; i < 120; i++) {
  jumpC.update(1 / 60, {});
  peak = Math.max(peak, jumpC.position.y);
}
assert.ok(peak > 0.9 && peak < 2.4, 'jump height should be plausible, got ' + peak.toFixed(2));
assert.ok(Math.abs(jumpC.position.y) < 0.05, 'should land back on the ground');
assert.strictEqual(jumpC.grounded, true);

// --- jump clears a village fence (sw_fence: 1.0 m tall, 1.45 m half-width) ---
// The game drives the controller with S.mods.jump from the progression rules,
// so check the fence against that value, not the controller's own default.
const progRules = require('../src/progression.js');
function fenceWorld() {
  const w = world();
  w.objects = [{ id: 'prop-fence', kind: 'prop', asset: 'sw_fence', x: 0, z: -4, y: 0, rotation: 0, scale: 1 }];
  return w;
}
const fenceTop = progRules.BASE_STATS.jump * progRules.BASE_STATS.jump / (2 * new Controller(fenceWorld()).gravity);
assert.ok(fenceTop > 1.25, 'base jump apex should clear a 1.0 m fence with clearance, apex=' + fenceTop.toFixed(2));
const fenceSpec = new Controller(fenceWorld()).colliders.find((k) => k.id === 'prop-fence');
assert.ok(fenceSpec && Math.abs(fenceSpec.top - fenceSpec.base - 1.0) < 1e-6, 'fence collider should be 1.0 m tall');
// a walker on foot is stopped by the fence
const walkFence = new Controller(fenceWorld());
walkFence.jumpSpeed = progRules.BASE_STATS.jump;
step(walkFence, 1 / 60, 150, { wish: { x: 0, z: -1 } });
assert.ok(walkFence.position.z > -3.5 && walkFence.position.z < -2.7, 'fence should stop a walker, z=' + walkFence.position.z.toFixed(2));
// walking at normal speed and jumping a stride before it clears the fence
const jumpFence = new Controller(fenceWorld());
jumpFence.jumpSpeed = progRules.BASE_STATS.jump;
let fenceJumped = false, fencePeak = 0, crossedFence = false;
for (let i = 0; i < 180; i++) {
  const inp = { wish: { x: 0, z: -1 } };
  if (!fenceJumped && jumpFence.position.z <= -1.9 && jumpFence.grounded) { inp.jump = true; fenceJumped = true; }
  jumpFence.update(1 / 60, inp);
  fencePeak = Math.max(fencePeak, jumpFence.position.y);
  if (jumpFence.position.z < -(4 + 0.14 + 0.38 + 0.1)) { crossedFence = true; break; }
}
assert.ok(fenceJumped, 'the jump should trigger before the fence');
assert.ok(fencePeak > 1.2, 'jump peak should rise above the fence top, peak=' + fencePeak.toFixed(2));
assert.ok(crossedFence, 'a running jump must clear the fence, stopped at z=' + jumpFence.position.z.toFixed(2));
step(jumpFence, 1 / 60, 120, {});
assert.ok(Math.abs(jumpFence.position.y) < 0.05 && jumpFence.grounded, 'should land on the far side, y=' + jumpFence.position.y.toFixed(2));
assert.ok(jumpFence.position.z < -4.6, 'should stand beyond the fence, z=' + jumpFence.position.z.toFixed(2));

// --- cannot jump again mid-air ------------------------------------------
const airC = new Controller(world());
airC.update(1 / 60, { jump: true });
const vy = airC.velocity.y;
airC.update(1 / 60, { jump: true });
assert.ok(airC.velocity.y < vy, 'no double jump while airborne');

// --- steps up a small lip ------------------------------------------------
const lipWorld = world();
lipWorld.height = (x) => (x > 3 ? 0.4 : 0);
const lipC = new Controller(lipWorld);
lipC.position.x = 0;
step(lipC, 1 / 60, 180, { wish: { x: 1, z: 0 } });
assert.ok(lipC.position.x > 3, 'a low lip should be climbable');
assert.ok(Math.abs(lipC.position.y - 0.4) < 0.06, 'should end up on top of the lip, y=' + lipC.position.y.toFixed(2));

// --- refuses a cliff -----------------------------------------------------
const cliff = world();
cliff.height = (x) => (x > 3 ? 3 : 0);
cliff.slope = (x) => (x > 3 ? 1 : 0);
const cliffC = new Controller(cliff);
cliffC.position.x = 0;
step(cliffC, 1 / 60, 180, { wish: { x: 1, z: 0 } });
assert.ok(cliffC.position.x < 3.5, 'a cliff face must block movement, x=' + cliffC.position.x.toFixed(2));

// --- wading --------------------------------------------------------------
const riverWorld = world();
riverWorld.surface = (x) => (x > 2 ? 'water' : 'organic');
riverWorld.height = (x) => (x > 2 ? -1.4 : 0);
const riverC = new Controller(riverWorld);
step(riverC, 1 / 60, 30, { wish: { x: 1, z: 0 } });
assert.ok(riverC.position.y > -1.0, 'wading should not sink the capsule, y=' + riverC.position.y.toFixed(2));

// --- deep water is swum, not walked ------------------------------------
const seaWorld = world();
seaWorld.surface = (x) => (x > 2 ? 'water' : 'organic');
seaWorld.height = (x) => (x > 2 ? -9 : 0);
const seaC = new Controller(seaWorld);
seaC.height = (x, z) => seaWorld.height(x, z);
seaC.position.x = 2.5;
seaC.position.y = seaWorld.waterLevel - 1.12;
step(seaC, 1 / 60, 30, { wish: { x: 1, z: 0 } });
assert.strictEqual(seaC.swimming, true, 'deep water sets the swimming state');
assert.strictEqual(seaC.wading, false, 'swimming is not wading');
assert.ok(Math.abs(seaC.position.y - (seaWorld.waterLevel - 1.12)) < 0.02, 'swimmer floats at the surface, y=' + seaC.position.y.toFixed(2));
assert.ok(seaC.position.x > 2.8, 'swimmer moves through open water');
assert.strictEqual(seaC.grounded, false, 'no ground support while swimming');
// a jump press cannot launch the swimmer out of the water
const beforeY = seaC.position.y;
step(seaC, 1 / 60, 10, { wish: { x: 1, z: 0 }, jump: true });
assert.ok(seaC.position.y <= beforeY + 0.05, 'no jumping from deep water');
// sprint stroke is faster than a resting stroke
const swimSlow = new Controller(seaWorld); swimSlow.position.x = 2.5; swimSlow.position.y = seaWorld.waterLevel - 1.12;
const swimFast = new Controller(seaWorld); swimFast.position.x = 2.5; swimFast.position.y = seaWorld.waterLevel - 1.12;
for (let i = 0; i < 45; i++) {
  swimSlow.update(1 / 60, { wish: { x: 1, z: 0 } });
  swimFast.update(1 / 60, { wish: { x: 1, z: 0 }, sprint: true });
}
assert.ok(swimFast.position.x > swimSlow.position.x + 0.4, 'sprint-swim covers more water');
// shallow water still wades (no swim state below the depth threshold)
const shelf = world();
shelf.surface = (x) => (x > 1 ? 'water' : 'organic');
shelf.height = (x) => (x > 1 ? -1.4 : 0);
const wadeC = new Controller(shelf);
wadeC.position.x = 1.6;
wadeC.position.y = -1.1;
step(wadeC, 1 / 60, 5, { wish: { x: 1, z: 0 } });
assert.strictEqual(wadeC.swimming, false, 'shallow river stays wading');
assert.strictEqual(wadeC.wading, true, 'shallow water sets wading');
assert.ok(wadeC.position.y >= shelf.waterLevel - 0.56, 'wader is held at chest depth');

// --- stays inside the region -------------------------------------------
const edge = new Controller(world());
edge.position.x = 98;
step(edge, 1 / 60, 60, { wish: { x: 1, z: 0 } });
assert.ok(edge.position.x <= 98.5, 'cannot leave the map');

// --- sprint is faster ----------------------------------------------------
const walk = new Controller(world());
step(walk, 1 / 60, 45, { wish: { x: 0, z: 1 } });
const run = new Controller(world());
step(run, 1 / 60, 45, { wish: { x: 0, z: 1 }, sprint: true });
assert.ok(run.position.z > walk.position.z + 0.5, 'sprint should cover more ground');

// --- stable at large dt (tab-out) --------------------------------------
const lag = new Controller(world());
lag.update(2.5, { wish: { x: 0, z: -1 } });
assert.ok(Number.isFinite(lag.position.y), 'huge dt must not explode the simulation');

// --- wind flight: hover, climb, dive, land, ceiling ----------------------
const fly = new Controller(world());
step(fly, 1 / 60, 90, { fly: true, ascend: true });
assert.ok(fly.position.y > 6, 'Space climbs while flying, y=' + fly.position.y.toFixed(2));
assert.strictEqual(fly.grounded, false, 'flying is never grounded');
const hoverY = fly.position.y;
step(fly, 1 / 60, 45, { fly: true, wish: { x: 0, z: -1 } });
assert.ok(Math.abs(fly.position.y - hoverY) < 0.6, 'letting go hovers at altitude');
assert.ok(fly.position.z < -3, 'flying still travels over the ground');
step(fly, 1 / 60, 45, { fly: true, descend: true });
assert.ok(fly.position.y < hoverY - 3, 'Ctrl/C dives while flying');
// no altitude ceiling: climbing keeps going well past the old 36 m cap
step(fly, 1 / 60, 600, { fly: true, ascend: true });      // 10 s of climbing
assert.ok(fly.position.y > 36 + 14, 'climbing 10 s at 5.6 m/s passes the old 36 m cap, y=' + fly.position.y.toFixed(1));
const topY = fly.position.y;
step(fly, 1 / 60, 300, { fly: true, ascend: true });      // 5 s more
assert.ok(fly.position.y > topY + 20, 'still climbing freely high above the ground, y=' + fly.position.y.toFixed(1));
// letting the working lapse drops the traveller back under gravity
step(fly, 1 / 60, 240, {});
assert.ok(Math.abs(fly.position.y) < 0.1 && fly.grounded, 'gravity lands the traveller when flight ends');
// flight never sinks into water
const sea = world();
sea.surface = () => 'water';
sea.height = () => -8;
const seabird = new Controller(sea);
step(seabird, 1 / 60, 60, { fly: true, descend: true });
assert.ok(seabird.position.y >= sea.waterLevel, 'flight hovers at the surface, not under it');

console.log('PASS: physics — ground, walls, sliding, jump, step-up, cliffs, wading, swimming, sprint, wind flight, lag safety');
