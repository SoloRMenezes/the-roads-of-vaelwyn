const assert = require('node:assert');
const { generate } = require('../src/world.js');

const base = { seed: 14281, size: 256, step: 2 };

// --- determinism ---------------------------------------------------------
const a = generate(base);
const b = generate(base);
assert.strictEqual(a.objects.length, b.objects.length, 'object count must be stable');
for (let i = 0; i < a.objects.length; i++) {
  assert.deepStrictEqual(a.objects[i], b.objects[i], 'object ' + i + ' must match');
}
assert.strictEqual(a.height(12, -34), b.height(12, -34));

// --- seed variation ------------------------------------------------------
const c = generate({ ...base, seed: 99 });
const ha = a.grid.heights, hc = c.grid.heights;
let differing = 0;
for (let i = 0; i < ha.length; i++) if (Math.abs(ha[i] - hc[i]) > 0.01) differing++;
assert.ok(differing > ha.length * 0.5, 'a new seed should change most of the terrain');
assert.notStrictEqual(a.river(0), c.river(0), 'river should move with the seed');

// --- mesh/physics agreement ---------------------------------------------
let worst = 0;
for (let i = 0; i < 400; i++) {
  const x = (Math.random() - 0.5) * 240;
  const z = (Math.random() - 0.5) * 240;
  const y = a.height(x, z);
  const y2 = a.height(x + 1e-6, z);
  worst = Math.max(worst, Math.abs(y - y2));
  assert.ok(Number.isFinite(y), 'height must be finite');
}
assert.ok(worst < 0.01, 'height sampling must be continuous');

// --- water stays in the channel -----------------------------------------
for (let z = -120; z <= 120; z += 12) {
  const x = a.river(z);
  assert.ok(a.height(x, z) < a.waterLevel, 'river centre must be underwater at z=' + z);
  assert.ok(a.surface(x, z) === 'water', 'river centre classifies as water at z=' + z);
}
assert.ok(a.height(a.river(0) + 60, 0) > a.waterLevel + 0.2, 'banks must be dry');

// --- town is walkable ----------------------------------------------------
let minY = Infinity, maxY = -Infinity;
for (let i = 0; i < 60; i++) {
  const t = (i / 60) * Math.PI * 2;
  for (const r of [6, 12, 20, 30]) {
    const y = a.height(Math.cos(t) * r, Math.sin(t) * r);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
}
assert.ok(maxY - minY < 3.2, 'town ground should be near-flat, got ' + (maxY - minY).toFixed(2));

// --- roads stay above water and out of houses ---------------------------
for (const road of a.roads) {
  for (let i = 0; i <= 20; i++) {
    const f = i / 20;
    const [ax, az] = road.points[0], [bx, bz] = road.points[road.points.length - 1];
    const x = ax + (bx - ax) * f, z = az + (bz - az) * f;
    if (road.id === 'east-west' && Math.abs(x - a.bridge.x) < a.bridge.length / 2) continue;
    if (Math.abs(x) > a.half - 4 || Math.abs(z) > a.half - 4) continue;
    assert.ok(a.height(x, z) > a.waterLevel - 0.4, road.id + ' must not run through deep water');
  }
}

// --- ids and overrides ---------------------------------------------------
const ids = a.objects.map((o) => o.id);
assert.strictEqual(new Set(ids).size, ids.length, 'ids must be unique');
const firstHouse = a.objects.find((o) => o.id === 'house-01');
const moved = generate({ ...base, overrides: { 'house-01': { x: 4, z: -20, rotation: 45 } } });
const movedHouse = moved.objects.find((o) => o.id === 'house-01');
assert.strictEqual(movedHouse.x, 4);
assert.strictEqual(movedHouse.z, -20);
assert.strictEqual(movedHouse.rotation, 45);
assert.ok(Math.abs(movedHouse.y - moved.height(4, -20)) < 1e-6, 'moved object sits on the ground');
assert.notStrictEqual(firstHouse.x, 4);
const hidden = generate({ ...base, overrides: { 'house-01': { disabled: true } } });
assert.ok(!hidden.objects.some((o) => o.id === 'house-01'), 'disabled override removes the object');

// --- spawn ---------------------------------------------------------------
assert.ok(Math.abs(a.spawn.x) < a.half && Math.abs(a.spawn.z) < a.half);
assert.ok(a.spawn.y > a.waterLevel, 'spawn must be dry');
assert.ok(a.surface(a.spawn.x, a.spawn.z) !== 'water');

// --- content -------------------------------------------------------------
assert.ok(a.buildings.length >= 20, 'town needs a real cluster of houses, got ' + a.buildings.length);
assert.ok(a.objects.filter((o) => o.kind === 'tree').length > 300, 'forest needs density');
assert.ok(a.markers.length >= 1, 'at least one discoverable marker');

// --- surface variety (drives environmental magic) ------------------------
const seen = new Set();
for (let x = -120; x <= 120; x += 4) for (let z = -120; z <= 120; z += 4) seen.add(a.surface(x, z));
for (const s of ['water', 'organic', 'stone', 'rock']) {
  assert.ok(seen.has(s), 'expected surface type ' + s);
}

console.log('PASS: world — determinism, heightfield, river, town, roads, overrides, surfaces');
console.log('     ' + a.objects.length + ' objects, ' + a.buildings.length + ' houses, ' + a.markers.length + ' landmark(s)');
