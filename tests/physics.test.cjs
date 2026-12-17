const assert = require('node:assert');
const P = require('../src/physics.js');
const { Controller } = P;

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

// --- jump clears a village fence (sw_fence at scale 1.18 = 1.18 m tall,
// 1.71 m half-length, 0.17 m half-depth; base mesh 2.90 × 0.28 × 1.00) ---
// The game drives the controller with S.mods.jump from the progression rules,
// so check the fence against that value, not the controller's own default.
const progRules = require('../src/progression.js');
const FENCE_SCALE = 1.18;
function fenceWorld() {
  const w = world();
  w.objects = [{ id: 'prop-fence', kind: 'prop', asset: 'sw_fence', x: 0, z: -4, y: 0, rotation: 0, scale: FENCE_SCALE }];
  return w;
}
const fenceTop = progRules.BASE_STATS.jump * progRules.BASE_STATS.jump / (2 * new Controller(fenceWorld()).gravity);
assert.ok(fenceTop > 1.25, 'base jump apex should clear a 1.18 m fence with clearance, apex=' + fenceTop.toFixed(2));
const fenceSpec = new Controller(fenceWorld()).colliders.find((k) => k.id === 'prop-fence');
assert.ok(fenceSpec && Math.abs(fenceSpec.top - fenceSpec.base - 1.18) < 1e-6, 'fence collider should be 1.18 m tall at scale 1.18');
assert.ok(Math.abs(fenceSpec.halfW - 1.45 * FENCE_SCALE) < 1e-6 && Math.abs(fenceSpec.halfD - 0.14 * FENCE_SCALE) < 1e-6, 'fence collider half extents match the scaled mesh');
// a walker on foot is stopped by the fence (0.38 body radius + 0.17 half-depth)
const walkFence = new Controller(fenceWorld());
walkFence.jumpSpeed = progRules.BASE_STATS.jump;
step(walkFence, 1 / 60, 150, { wish: { x: 0, z: -1 } });
assert.ok(walkFence.position.z > -3.5 && walkFence.position.z < -3.3, 'fence should stop a walker, z=' + walkFence.position.z.toFixed(2));
assert.ok(Math.abs(walkFence.position.y) < 0.05, 'the fence is too tall to step over on foot, y=' + walkFence.position.y.toFixed(2));
// walking at normal speed and jumping a stride before it clears the fence
const jumpFence = new Controller(fenceWorld());
jumpFence.jumpSpeed = progRules.BASE_STATS.jump;
let fenceJumped = false, fencePeak = 0, crossedFence = false;
for (let i = 0; i < 180; i++) {
  const inp = { wish: { x: 0, z: -1 } };
  if (!fenceJumped && jumpFence.position.z <= -1.9 && jumpFence.grounded) { inp.jump = true; fenceJumped = true; }
  jumpFence.update(1 / 60, inp);
  fencePeak = Math.max(fencePeak, jumpFence.position.y);
  if (jumpFence.position.z < -(4 + 0.17 + 0.38 + 0.1)) { crossedFence = true; break; }
}
assert.ok(fenceJumped, 'the jump should trigger before the fence');
assert.ok(fencePeak > 1.3, 'jump peak should rise above the 1.18 m fence top, peak=' + fencePeak.toFixed(2));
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
// --- river current: swimmers drift downstream with the flow --------------
const curWorld = world();
curWorld.surface = (x) => (x > 2 ? 'water' : 'organic');
curWorld.height = (x) => (x > 2 ? -9 : 0);
curWorld.currentAt = (x) => (x > 2 ? { x: 0, z: 1, speed: 1.2 } : null);
const curC = new Controller(curWorld);
curC.position.x = 3; curC.position.y = curWorld.waterLevel - 1.12;
step(curC, 1 / 60, 60, {});
assert.strictEqual(curC.swimming, true, 'current test swimmer is in deep water');
assert.ok(curC.position.z > 0.8, 'a resting swimmer drifts downstream with the current, z=' + curC.position.z.toFixed(2));
// swimming against the current makes much slower headway than calm water
const curCalm = world();
curCalm.surface = (x) => (x > 2 ? 'water' : 'organic');
curCalm.height = (x) => (x > 2 ? -9 : 0);
const calmC = new Controller(curCalm); calmC.position.x = 3; calmC.position.y = curCalm.waterLevel - 1.12;
const curUp = new Controller(curWorld); curUp.position.x = 3; curUp.position.y = curWorld.waterLevel - 1.12;
for (let i = 0; i < 60; i++) {
  calmC.update(1 / 60, { wish: { x: 0, z: -1 } });
  curUp.update(1 / 60, { wish: { x: 0, z: -1 } });
}
assert.ok(calmC.position.z < -1.8, 'calm-water swimmer advances upstream, z=' + calmC.position.z.toFixed(2));
assert.ok(curUp.position.z > calmC.position.z + 0.8, 'current slows upstream swimming: ' + curUp.position.z.toFixed(2) + ' vs ' + calmC.position.z.toFixed(2));
// a wader standing in the shallows is nudged too; flying above it is not
const wadeCur = world();
wadeCur.surface = (x) => (x > 2 ? 'water' : 'organic');
wadeCur.height = (x) => (x > 2 ? -1.4 : 0);
wadeCur.currentAt = (x) => (x > 2 ? { x: 0, z: 1, speed: 0.7 } : null);
const wcC = new Controller(wadeCur); wcC.position.x = 3; wcC.position.y = -1.0;
step(wcC, 1 / 60, 60, {});
assert.ok(wcC.wading && wcC.position.z > 0.3, 'wader is carried along the shallows, z=' + wcC.position.z.toFixed(2));
const flyC = new Controller(curWorld); flyC.position.x = 3; flyC.position.y = 8; flyC.grounded = false;
for (let i = 0; i < 60; i++) flyC.update(1 / 60, { fly: true });
assert.ok(Math.abs(flyC.position.z) < 0.05, 'no current drift while flying, z=' + flyC.position.z.toFixed(4));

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

// --- real village fence ring: scaled colliders, aligned to the meshes, and
// neighbouring ring pieces overlap so there is no slot to slip through -------
{
  const G = require('../src/geography.js').create({ seed: 14281 });
  const Settlements = require('../src/settlements.js');
  let site = null;
  for (let cz = -20; cz <= 8 && !site; cz++) for (let cx = -8; cx <= 12 && !site; cx++) {
    const s = G.siteInCell(cx, cz);
    if (s && s.kind === 'village') site = s;
  }
  assert.ok(site, 'seed has a village');
  const objs = [];
  Settlements.build(site, {
    height: () => 0,
    add: (id, kind, asset, x, z, rotation, scale, extra) => { objs.push(Object.assign({ id, kind, asset, x, y: 0, z, rotation: rotation || 0, scale: scale || 1 }, extra || {})); }
  });
  const cols = P.collidersFor({ objects: objs });
  const fences = objs.filter((o) => o.asset === 'sw_fence');
  const fcols = fences.map((f) => cols.find((k) => k.id === f.id));
  assert.ok(fences.length >= 20 && fcols.every(Boolean), 'every village fence piece has a solid collider');
  const D = Math.PI / 180;
  for (let i = 0; i < fences.length; i++) {
    const f = fences[i], k = fcols[i], r = f.rotation * D;
    assert.ok(Math.abs(k.top - k.base - 1.18) < 1e-6, 'village fence collider is 1.18 m tall');
    assert.ok(Math.abs(k.halfW - 1.45 * 1.18) < 1e-6 && Math.abs(k.halfD - 0.14 * 1.18) < 1e-6, 'fence collider scales with the 1.18 mesh');
    assert.ok(Math.abs(k.yaw + r) < 1e-9, 'fence collider yaw = −rotation');
    // probes on the mesh's own long axis (renderer local ±x) hit the box near both ends; 0.5 m to the side misses
    for (const sgn of [-1, 1]) {
      const along = k.halfW - 0.04;
      assert.ok(P.collideCircleBox(f.x + sgn * Math.cos(r) * along, f.z - sgn * Math.sin(r) * along, 0.3, k), 'collider covers the fence mesh near its end');
    }
    assert.ok(!P.collideCircleBox(f.x + Math.sin(r) * (k.halfD + 0.5), f.z + Math.cos(r) * (k.halfD + 0.5), 0.3, k), 'collider does not bulge sideways off the fence line');
  }
  // ring continuity: consecutive laid ring pieces have overlapping colliders
  const ring = fences.map((f, i) => ({ f, k: fcols[i], idx: +f.id.replace(/.*-yardfence-/, '') })).filter((q) => /-yardfence-/.test(q.f.id)).sort((a, b) => a.idx - b.idx);
  const count = Math.max(8, Math.round((2 * Math.PI * site.radius * 0.84) / (2.90 * 1.18 - 0.045)));
  const boxesTouch = (a, b) => {
    const ra = -a.k.yaw, rb = -b.k.yaw, dx = b.k.x - a.k.x, dz = b.k.z - a.k.z;
    for (const [pr, hw, hd] of [[ra, a.k.halfW, a.k.halfD], [rb, b.k.halfW, b.k.halfD]]) {
      for (const ax of [[Math.cos(pr), -Math.sin(pr)], [Math.sin(pr), Math.cos(pr)]]) {
        const pa = hw * Math.abs(Math.cos(ra) * ax[0] - Math.sin(ra) * ax[1]) + hd * Math.abs(Math.sin(ra) * ax[0] + Math.cos(ra) * ax[1]);
        const pb = (pr === ra ? b.k.halfW : a.k.halfW) * Math.abs(Math.cos(rb) * ax[0] - Math.sin(rb) * ax[1]) + (pr === ra ? b.k.halfD : a.k.halfD) * Math.abs(Math.sin(rb) * ax[0] + Math.cos(rb) * ax[1]);
        if (Math.abs(dx * ax[0] + dz * ax[1]) > pa + pb) return false;
      }
    }
    return true;
  };
  let joined = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], prev = ring[(i + ring.length - 1) % ring.length];
    const steps = (a.idx - prev.idx + count) % count;
    if (steps !== 1) continue;                                // an opening (lane mouth, house, green)
    assert.ok(boxesTouch(a, prev), site.name + ': colliders of ring pieces ' + prev.idx + ' and ' + a.idx + ' leave a gap');
    joined++;
  }
  assert.ok(joined >= 40, 'ring has joined fence colliders, got ' + joined);
  // the ring around the village is taller than the step-up height: a walker on
  // foot cannot mount it from the ground (step height 0.55, fence 1.18)
  const ringC = ring[0].k;
  assert.ok(ringC.top - ringC.base > 0.55 + 0.4, 'fence rises well above the step-up height');
}


// --- global bridge deck: a collider box spanning the river ---------------
{
  const bcols = P.collidersFor({ objects: [{ id: 'gribridge-1-deck', kind: 'bridge', x: 10, z: 5, y: 2.4, length: 30, width: 8, yaw: 0.5 }] });
  const deck = bcols.find((c) => c.id === 'gribridge-1-deck');
  assert.ok(deck && deck.type === 'box', 'bridge object becomes a box collider');
  assert.ok(Math.abs(deck.halfW - 15) < 1e-9 && Math.abs(deck.halfD - 4) < 1e-9, 'deck footprint from span/width');
  assert.ok(Math.abs(deck.base - 1.5) < 1e-9 && Math.abs(deck.top - 2.4) < 1e-9, 'deck top is the walkable surface, body hangs below it');
  assert.strictEqual(deck.yaw, 0.5, 'deck yaw preserved');
  // walk from the bank ramp onto the deck and across; stepping off the far
  // end drops the traveller into the river (swim state)
  const bw = world();
  bw.objects = [{ id: 'gribridge-2-deck', kind: 'bridge', x: 12, z: 0, y: 1.2, length: 20, width: 7, yaw: 0 }];
  bw.height = (x) => (x < 2 ? 0.9 : -3);
  bw.surface = (x) => (x > 1.6 && x < 22.4 ? 'stone' : 'water');
  const bc = new Controller(bw);
  bc.position.x = 0; bc.position.y = 0.9;
  for (let i = 0; i < 90; i++) bc.update(1 / 60, { wish: { x: 1, z: 0 }, sprint: true });
  assert.ok(bc.position.x > 4 && bc.position.x < 22, 'walked out along the bridge deck, x=' + bc.position.x.toFixed(2));
  assert.ok(Math.abs(bc.position.y - 1.2) < 0.03, 'stand on the deck top above the river, y=' + bc.position.y.toFixed(2));
  assert.ok(bc.grounded && !bc.swimming, 'deck is firm ground over the channel');
  for (let i = 0; i < 150; i++) bc.update(1 / 60, { wish: { x: 1, z: 0 } });
  assert.ok(bc.position.x > 22.5 && bc.swimming, 'stepping past the far abutment drops into the river and swims, x=' + bc.position.x.toFixed(2));
}

console.log('PASS: physics — ground, walls, sliding, jump, step-up, cliffs, wading, swimming, sprint, wind flight, lag safety, village fence ring');
