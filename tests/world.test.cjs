const assert = require('node:assert');
const { generate, CHUNK, GRID, STEP, BIOMES } = require('../src/world.js');

const base = { seed: 14281, radius: 2, auto: false, step: undefined };

// --- determinism ---------------------------------------------------------
const a = generate(base);
const b = generate(base);
const objs = (w) => w.objects.map((o) => JSON.stringify(o)).sort().join('\n');
assert.ok(a.objects.length > 100, 'should stream a real region of objects');
assert.strictEqual(objs(a), objs(b), 'same seed + radius -> identical objects');
assert.strictEqual(a.height(12, -34), b.height(12, -34));
for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
  const ca = a.chunkData(cx, cz), cb = b.chunkData(cx, cz);
  assert.strictEqual(objs(ca), objs(cb), 'chunk ' + cx + ',' + cz + ' must be deterministic');
  assert.strictEqual(ca.objects.length, cb.objects.length);
}

// --- seed variation ------------------------------------------------------
const c = generate({ ...base, seed: 99 });
let differing = 0, samples = 0;
for (let x = -200; x <= 200; x += 13) for (let z = -200; z <= 200; z += 13) {
  samples++;
  if (Math.abs(a.height(x, z) - c.height(x, z)) > 0.01) differing++;
}
assert.ok(differing > samples * 0.5, 'a new seed should change most of the terrain, changed ' + differing + '/' + samples);
assert.notStrictEqual(a.river(0), c.river(0), 'river should move with the seed');
assert.notStrictEqual(a.roadEW(310), c.roadEW(310), 'roads should bend differently with the seed');

// --- grid contract -------------------------------------------------------
assert.strictEqual(a.chunkSize, CHUNK);
assert.strictEqual(a.grid, GRID);
assert.strictEqual(a.step, STEP);

// --- chunk boundaries agree ----------------------------------------------
for (const [cx, cz] of [[0, 0], [-1, 0], [3, -2]]) {
  const gL = a.sampleGrid(cx, cz), gR = a.sampleGrid(cx + 1, cz);
  for (let j = 0; j < GRID; j++) {
    const z = cz * CHUNK + j * STEP;
    assert.ok(Math.abs(a.height(cx * CHUNK + CHUNK - 1e-6, z + 1e-4) - gR.heights[j * GRID]) < 0.05 ||
      Math.abs(a.height(cx * CHUNK + CHUNK + 1e-4, z) - gR.heights[j * GRID]) < 0.05,
      'east edge of chunk ' + cx + ',' + cz + ' must meet the next chunk');
    assert.ok(Math.abs(gL.heights[j * GRID + GRID - 1] - gR.heights[j * GRID]) < 1e-4, 'shared edge samples must match exactly');
  }
  const gD = a.sampleGrid(cx, cz + 1);
  for (let i = 0; i < GRID; i++) {
    assert.ok(Math.abs(gL.heights[(GRID - 1) * GRID + i] - gD.heights[i]) < 1e-4, 'shared north/south edge samples must match');
  }
}

// --- height sampling is continuous and finite ----------------------------
let worst = 0;
for (let i = 0; i < 600; i++) {
  const x = (Math.random() - 0.5) * 900, z = (Math.random() - 0.5) * 900;
  const y = a.height(x, z);
  const y2 = a.height(x + 1e-5, z + 1e-5);
  worst = Math.max(worst, Math.abs(y - y2));
  assert.ok(Number.isFinite(y), 'height must be finite at ' + x + ',' + z);
}
assert.ok(worst < 0.01, 'height sampling must be continuous, worst jump ' + worst);

// linked terrain: height() at a sample point is the grid sample
{
  const g = a.sampleGrid(2, -3);
  for (const [i, j] of [[0, 0], [5, 9], [16, 16], [8, 3]]) {
    const x = g.x0 + i * STEP, z = g.z0 + j * STEP;
    assert.ok(Math.abs(a.height(x, z) - g.heights[j * GRID + i]) < 1e-3, 'mesh and physics must share samples');
  }
}

// --- water stays in the channel -----------------------------------------
for (let z = -400; z <= 400; z += 20) {
  const x = a.river(z);
  assert.ok(a.height(x, z) < a.waterLevel, 'river centre must be underwater at z=' + z);
  assert.ok(a.surface(x, z) === 'water', 'river centre classifies as water at z=' + z);
  assert.ok(a.height(a.river(z) + 55, z) > a.waterLevel + 0.05, 'banks must be dry at z=' + z);
}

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
assert.ok(maxY - minY < 2.6, 'town ground should be near-flat, got ' + (maxY - minY).toFixed(2));
assert.ok(a.town.plazaY > a.waterLevel + 0.3, 'the square must sit above the water table');

// --- roads run dry except at the bridge ----------------------------------
for (let x = -500; x <= 500; x += 10) {
  const z = a.roadEW(x);
  if (Math.abs(x - a.bridge.x) < 15) continue;
  assert.ok(a.height(x, z) > a.waterLevel - 0.4, 'the east road must not run through deep water at x=' + x);
  assert.ok(a.surface(x, z) === 'stone', 'the east road reads as paved at x=' + x);
}
assert.ok(Math.abs(a.bridge.x - a.river(a.bridge.z)) < 0.5, 'the bridge spans the river');
assert.ok(a.bridge.y >= 0.35, 'the bridge deck sits above the banks');

// --- the north road bends around the river instead of fording it ----------
// Far from town the river swings west across the north road. The road yields
// to the water (it used to dive into the channel, e.g. around z=770 and
// z=2075 for the default seed), so the bridge stays the only river crossing.
for (const seed of [base.seed, 336, 1337, 42]) {
  const w = generate({ ...base, seed });
  for (let z = -2600; z <= 2600; z += 4) {
    const x = w.roadNS(z);
    assert.ok(Math.abs(x - w.river(z)) >= 26.9,
      `north road must keep 27 m clear of the river (seed ${seed}, z=${z}, road ${x.toFixed(1)}, river ${w.river(z).toFixed(1)})`);
    assert.ok(w.height(x, z) > w.waterLevel,
      `north road must stay above the water line (seed ${seed}, z=${z})`);
  }
}
{
  // the Windworn Thicket on seed 336: the spot from the screenshot where the
  // road used to drop into the gorge is now dry paving up on the bank
  const w = generate({ ...base, seed: 336 });
  const z = -1132, x = w.roadNS(z);
  assert.ok(Math.abs(x - w.river(z)) > 20, 'the north road bends away from the river at the Windworn Thicket');
  assert.strictEqual(w.surface(x, z), 'stone', 'the detour is still paved road');
  assert.ok(w.height(x, z) > w.waterLevel + 1, 'the detour stays up on the bank');
  assert.ok(w.roadDist(x, z) < 3.5, 'the detour is still the north road');
}

// --- ids and overrides ---------------------------------------------------
const ids = a.objects.map((o) => o.id);
assert.strictEqual(new Set(ids).size, ids.length, 'ids must be unique');
const firstHouse = a.objects.find((o) => o.id === 'house-01');
assert.ok(firstHouse, 'the town needs a house-01');
const moved = generate({ ...base, overrides: { 'house-01': { x: 4, z: -20, rotation: 45 } } });
const movedHouse = moved.objects.find((o) => o.id === 'house-01');
assert.strictEqual(movedHouse.x, 4);
assert.strictEqual(movedHouse.z, -20);
assert.strictEqual(movedHouse.rotation, 45);
assert.ok(Math.abs(movedHouse.y - moved.height(4, -20)) < 1e-6, 'moved object sits on the ground');
assert.notStrictEqual(firstHouse.x, 4);
const hidden = generate({ ...base, overrides: { 'house-01': { disabled: true } } });
assert.ok(!hidden.objects.some((o) => o.id === 'house-01'), 'disabled override removes the object');
const hiddenTree = a.objects.find((o) => o.kind === 'tree');
const overTree = generate({ ...base, overrides: { [hiddenTree.id]: { disabled: true } } });
assert.ok(!overTree.objects.some((o) => o.id === hiddenTree.id), 'wild scatter respects overrides too');

// --- spawn ---------------------------------------------------------------
assert.ok(Number.isFinite(a.spawn.x) && Number.isFinite(a.spawn.z));
assert.ok(a.spawn.y > a.waterLevel + 0.2, 'spawn must be dry, y=' + a.spawn.y.toFixed(2));
assert.notStrictEqual(a.surface(a.spawn.x, a.spawn.z), 'water');
assert.ok(Math.abs(a.spawn.y - a.height(a.spawn.x, a.spawn.z)) < 0.3, 'spawn sits on the sampled ground');

// --- content -------------------------------------------------------------
const wide = generate({ seed: 14281, radius: 3, auto: false });
assert.ok(wide.objects.filter((o) => o.kind === 'building').length >= 20,
  'town needs a real cluster of houses');
assert.ok(wide.objects.filter((o) => o.kind === 'tree').length > 300, 'forests need density, got ' +
  wide.objects.filter((o) => o.kind === 'tree').length);
assert.ok(wide.markers.length >= 2, 'at least the town and a landmark are marked');
assert.ok(wide.objects.filter((o) => o.kind === 'ruin').length >= 11, 'the Fallen Ring stands');
assert.strictEqual(wide.objects.filter((o) => o.kind === 'building').length, 32, 'all 32 town houses are placed');

// --- surface variety (drives environmental magic) ------------------------
const seen = new Set();
for (let x = -640; x <= 640; x += 6) for (let z = -640; z <= 640; z += 6) seen.add(a.surface(x, z));
for (const s of ['water', 'organic', 'stone', 'rock']) {
  assert.ok(seen.has(s), 'expected surface type ' + s);
}

// --- biomes and regions --------------------------------------------------
const biomes = new Set();
for (let x = -2400; x <= 2400; x += 72) for (let z = -2400; z <= 2400; z += 72) biomes.add(a.biomeAt(x, z).id);
for (const id of Object.keys(BIOMES)) assert.ok(biomes.has(id), 'biome ' + id + ' should appear across the world');
assert.ok(biomes.size >= 5, 'the open world should have several biomes, got ' + biomes.size);
const names = new Set();
for (let x = -2400; x <= 2400; x += 640) for (let z = -2400; z <= 2400; z += 640) names.add(a.regionAt(x + 40, z + 40).name);
assert.ok(names.size >= 8, 'regions should carry distinct names, got ' + names.size);
assert.strictEqual(a.regionAt(0, 0).name, 'Hollowmere');
assert.match(a.regionAt(40, 40).name, /^the /, 'wild regions read as "the <Name>"');

// --- hamlets and ruins exist out in the world ----------------------------
let hamlet = null, ruin = null;
for (let gx = -4; gx <= 4 && !hamlet; gx++) for (let gz = -4; gz <= 4 && !hamlet; gz++) {
  const x = (gx + 0.5) * 240, z = (gz + 0.5) * 240;
  const h = a.nearestHamlet(x, z);
  if (h && Math.hypot(h.x, h.z) > 250) hamlet = h;
}
assert.ok(hamlet, 'the world should have hamlets away from town');
const hcx = Math.floor(hamlet.x / CHUNK), hcz = Math.floor(hamlet.z / CHUNK);
const hChunk = a.chunkData(hcx, hcz);
const hHouses = hChunk.objects.filter((o) => o.kind === 'building' && o.site === hamlet.name);
assert.ok(hHouses.length >= 3, 'a hamlet needs several houses, got ' + hHouses.length);
assert.ok(hChunk.markers.some((m) => m.kind === 'hamlet' && m.label === hamlet.name), 'hamlets are marked');
assert.ok(a.lanesForChunk(hcx, hcz).some((l) => l.surface === 'dirt'), 'hamlets have a dirt lane');
assert.strictEqual(a.regionAt(hamlet.x, hamlet.z + 1).name, hamlet.name, 'standing in the hamlet names it');
// hamlet houses sit level with the lane
for (const h of hHouses) assert.ok(Math.abs(h.y - a.height(hamlet.x, hamlet.z)) < 2.2, 'hamlet houses sit on the lane shelf');
for (let gx = -5; gx <= 5 && !ruin; gx++) for (let gz = -5; gz <= 5 && !ruin; gz++) {
  const r = a.nearestRuin((gx + 0.5) * 300, (gz + 0.5) * 300);
  if (r && !r.fixed) ruin = r;
}
assert.ok(ruin, 'procedural ruins should exist in the wilds');
const rChunk = a.chunkData(Math.floor(ruin.x / CHUNK), Math.floor(ruin.z / CHUNK));
assert.ok(rChunk.objects.filter((o) => o.kind === 'ruin' && o.site === ruin.name).length >= 8, 'ruins are built out of walls');
assert.ok(rChunk.markers.some((m) => m.kind === 'ruins' && m.label === ruin.name));

// --- streaming: load, unload, return -------------------------------------
const live = a.active.size;
assert.strictEqual(live, 25, 'radius 2 should hold 5x5 chunks');
const originIds = new Set(a.objects.map((o) => o.id));
const moved1 = a.update(520, -380, 2);
assert.strictEqual(moved1.active, 25);
assert.ok(moved1.loaded.length > 0 && moved1.removed.length > 0, 'walking far unloads old chunks and loads new ones');
assert.strictEqual(a.objects.length, new Set(a.objects.map((o) => o.id)).size, 'no duplicate objects after streaming');
const isFar = a.objects.every((o) => Math.abs(o.x - 520) < 220 && Math.abs(o.z + 380) < 220);
assert.ok(isFar, 'only chunks around the player stay live');
const farSnapshot = objs(a);
const back = a.update(a.spawn.x, a.spawn.z, 2);
assert.ok(back.loaded.length > 0, 'returning reloads the origin chunks');
for (const id of originIds) assert.ok(a.objects.some((o) => o.id === id), 'returning restores ' + id);
assert.strictEqual(objs(a), objs(b), 'the town region is identical after leaving and coming back');
a.update(520, -380, 2);
assert.strictEqual(objs(a), farSnapshot, 'distant regions reload byte-for-byte');
assert.strictEqual(a.chunkData(1, 1).objects.length, b.chunkData(1, 1).objects.length);
// reload() rebuilds live chunks after overrides change
a.reload();
assert.strictEqual(a.active.size, 25);

// --- biome-driven scatter differences ------------------------------------
const forest = generate({ seed: 14281, radius: 4, auto: false });
const byBiome = {};
for (const a of forest.active.values()) {
  const ch = forest.chunkData(a.cx, a.cz);
  const biome = ch.biome.id;
  if (!byBiome[biome]) byBiome[biome] = { chunks: 0, trees: 0 };
  byBiome[biome].chunks++;
  byBiome[biome].trees += ch.objects.filter((o) => o.kind === 'tree').length;
}
const woods = Object.values(byBiome).filter((v) => v.chunks >= 3).sort((x, y) => y.trees / y.chunks - x.trees / x.chunks)[0];
const bare = Object.values(byBiome).filter((v) => v.chunks >= 3).sort((x, y) => x.trees / x.chunks - y.trees / y.chunks)[0];
assert.ok(woods && bare && woods.trees / woods.chunks > bare.trees / bare.chunks, 'wetter biomes should carry more trees');
// pine-heavy biomes really use pine assets
let pineSeen = 0, leafSeen = 0;
for (const o of forest.objects) {
  const p = forest.biomeAt(o.x, o.z).id;
  if (!o.biome) continue;
  if (o.biome === 'pinewood' && /Pine/.test(o.asset)) pineSeen++;
  if (o.biome === 'woodland' && /Pine/.test(o.asset)) leafSeen++;
  if (o.biome === 'woodland' && /CommonTree/.test(o.asset)) leafSeen++;
}
assert.ok(pineSeen > 0, 'pinewoods should grow pines');

// --- street furniture sized against the tallest traveller ----------------
// lamp.glb is 1.25 m tall and well.glb 1.514 m; placed scales must land lamps
// at 3–3.5 m and wells at 2.5–3 m (ruined altar wells are half-buried ruins)
const lamps = forest.objects.filter((o) => o.kind === 'prop' && o.asset === 'lamp');
const wells = forest.objects.filter((o) => o.kind === 'prop' && o.asset === 'well');
assert.ok(lamps.length > 4 && wells.length >= 1, 'region should contain lamps and wells');
for (const o of lamps) {
  const h = 1.25 * (o.scale || 1);
  assert.ok(h >= 3 && h <= 3.5, `lamp ${o.id} is ${h.toFixed(2)} m, expected 3–3.5 m`);
}
for (const o of wells) {
  const h = 1.514 * (o.scale || 1);
  assert.ok(h >= 2.5 && h <= 3, `well ${o.id} is ${h.toFixed(2)} m, expected 2.5–3 m`);
}

console.log('PASS: world — deterministic chunks, boundaries, river, roads, town, hamlets, ruins, overrides, streaming, biomes');
console.log('     ' + a.chunkData(0, 0).objects.length + ' objects in the home chunk; regions: ' + [...names].slice(0, 4).join(', ') + ' …');
