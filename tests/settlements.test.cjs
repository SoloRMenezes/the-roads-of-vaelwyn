// Settlement identity, fortifications, districts and ruins — pure data check.
// Builds real global sites for seed 14281 and inspects the objects the world
// would receive from Settlements.build (no renderer, no physics).
const assert = require('node:assert');
const G = require('../src/geography.js').create({ seed: 14281 });
const Settlements = require('../src/settlements.js');

function build(site) {
  const out = [];
  Settlements.build(site, {
    height: () => 0,
    add: (id, kind, asset, x, z, rotation, scale, extra) => {
      const o = Object.assign({ id, kind, asset, x, z, rotation: rotation || 0, scale: scale || 1 }, extra || {});
      out.push(o);
      return o;
    }
  });
  return out;
}
const near = (objs, site, r) => objs.filter((o) => Math.hypot(o.x - site.x, o.z - site.z) <= r);
const has = (list, asset) => list.some((o) => o.asset === asset);
const isWall = (o) => /^kk_wall/.test(o.asset);

// find one site of each kind within a 9x9 cell window
const want = {};
for (let cz = -22; cz <= 8; cz++) for (let cx = -8; cx <= 12; cx++) {
  const s = G.siteInCell(cx, cz);
  if (!s) continue;
  const k = s.kind;
  if (['hamlet', 'village', 'town', 'city', 'ruin', 'abandoned_hamlet', 'abandoned_village', 'abandoned_town', 'abandoned_city', 'inn'].includes(k) && !want[k]) want[k] = s;
}
for (const k of ['hamlet', 'village', 'town', 'city', 'ruin', 'abandoned_hamlet', 'abandoned_town', 'abandoned_city']) assert.ok(want[k], 'seed has a ' + k);

// residential plot count: a standing house (kind building) or the plaster
// shell a fallen house leaves behind; public buildings carry no `residential`
const resPlots = (objs) => objs.filter((o) => o.residential && (o.kind === 'building' || o.asset === 'Wall_Plaster_Straight')).length;

// --- village: fences, crops/livestock, small market, chief house, no walls/guards
{
  const s = want.village, o = build(s), R = s.radius;
  const fences = o.filter((x) => x.asset === 'sw_fence');
  assert.ok(fences.length >= 20, 'village has low wooden fences, got ' + fences.length);
  // fences ring the crofts and stay inside the flat shelf
  for (const f of fences) assert.ok(Math.hypot(f.x - s.x, f.z - s.z) <= R * 0.9, 'fence inside the shelf');
  assert.ok(o.some((x) => x.asset === 'sw_scarecrow'), 'crops have a scarecrow');
  assert.ok(o.some((x) => x.asset === 'sw_hay'), 'crops/hay in a field');
  assert.ok(o.some((x) => x.asset === 'sw_market'), 'village has a covered market stall');
  assert.ok(o.some((x) => x.asset === 'stall_small'), 'village weekly stalls');
  assert.ok(!o.some(isWall), 'villages have no stone walls');
  const chief = o.find((x) => x.kind === 'building' && x.chief);
  assert.ok(chief && chief.width >= 7, 'the chief lives in the largest house');
  assert.ok(!o.some((x) => x.asset === 'sw_watchtower'), 'no watchtowers in a village');
  const trades = new Set(o.filter((x) => x.trade).map((x) => x.trade));
  assert.strictEqual(trades.size, 1, 'a settlement has one identity/trade');
}

// --- town: stone wall ring with open lane gates, gate tower, prefecture
{
  const s = want.town, o = build(s), R = s.radius;
  const walls = o.filter(isWall);
  assert.ok(walls.length >= 30, 'town has a stone wall ring, got ' + walls.length);
  // lane mouths stay open: no wall inside the gap zone on either axis
  for (const w of walls) {
    const dx = Math.abs(w.x - s.x), dz = Math.abs(w.z - s.z);
    assert.ok(Math.max(dx, dz) > 3.0, 'a wall blocks a lane mouth at ' + dx.toFixed(1) + ',' + dz.toFixed(1));
    assert.ok(Math.hypot(dx, dz) <= R * 0.95, 'town wall sits on the shelf');
  }
  const gateTowers = o.filter((x) => x.asset === 'sw_watchtower' && x.gate);
  assert.ok(gateTowers.length >= 1 && gateTowers.length <= 3, 'one to three gate towers');
  assert.strictEqual(o.filter(x => x.asset === 'siege_launcher' && x.gate).length, gateTowers.length, 'one launcher per gate');
  const chief = o.find((x) => x.kind === 'building' && x.chief);
  assert.ok(chief && chief.prefecture, 'town chief house is the prefecture');
  assert.ok(o.some((x) => x.asset === 'sw_market') && o.some((x) => x.asset === 'stall'), 'larger market with covered + open stalls');
  const districts = new Set(o.filter((x) => x.kind === 'building').map((x) => x.district));
  assert.deepStrictEqual([...districts], ['town'], 'town buildings share one district');
}

// --- city: three walled districts (castle keep, merchants, workers)
{
  const s = want.city, o = build(s), R = s.radius;
  const walls = o.filter(isWall), R2 = R;
  assert.ok(walls.length >= 90, 'city has outer, inner and dividing walls, got ' + walls.length);
  const buildings = o.filter((x) => x.kind === 'building');
  const byD = { castle: 0, merchant: 0, worker: 0 };
  for (const b of buildings) { assert.ok(b.district in byD, 'city building has a district'); byD[b.district]++; }
  for (const d of Object.keys(byD)) assert.ok(byD[d] >= 5, 'district ' + d + ' has houses, got ' + byD[d]);
  // districts are separated: castle inside the inner wall, merchant to +x, workers to -x
  for (const b of buildings) {
    const dx = b.x - s.x, dz = b.z - s.z, d = Math.hypot(dx, dz);
    if (b.district === 'castle') assert.ok(d < R * 0.5 + 1, 'castle district is inside the inner wall');
    if (b.district === 'merchant') assert.ok(dx > 0, 'merchant quarter lies east');
    if (b.district === 'worker') assert.ok(dx < 0, 'workers quarter lies west');
  }
  const keep = o.find((x) => x.kind === 'building' && x.chief);
  assert.ok(keep && keep.castleKeep && keep.storeys === 3, 'the keep is the 3-storey castle at the centre');
  assert.ok(Math.hypot(keep.x - s.x, keep.z - s.z) < R * 0.5, 'keep sits inside the inner wall');
  assert.strictEqual(o.filter((x) => x.castle).length, 4, 'four castle corner towers');
  assert.ok(o.filter((x) => x.asset === 'sw_watchtower').length >= 12, 'outer + inner + castle towers');
  // dividing walls run beside the x lane, leaving a gate
  const divWalls = o.filter((x) => /-divwall-/.test(x.id));
  assert.ok(divWalls.length >= 12, 'dividing walls between merchant and workers quarters');
  for (const w of divWalls) assert.ok(Math.abs(w.z - s.z) >= 4.5, 'the dividing wall has a gate beside the lane');
  // inns stay modest
  const inn = build(want.inn);
  assert.ok(inn.filter((x) => x.kind === 'building').length === 1, 'an inn is one building');
}

// --- ruins: real ruin masonry, chapel, shrine, chest; no intact plaster walls
{
  const s = want.ruin, o = build(s);
  assert.ok(o.filter(isWall).length >= 8, 'ruin ring built from ruin walls');
  assert.ok(o.some((x) => x.asset === 'kk_pillar' || x.asset === 'kk_column'), 'pillars/columns');
  assert.ok(o.some((x) => x.asset === 'kk_rubble_large') && o.some((x) => x.asset === 'kk_rubble_half'), 'rubble');
  assert.ok(o.some((x) => x.asset === 'sw_chapel'), 'ruined chapel');
  assert.ok(o.some((x) => x.asset === 'sw_shrine'), 'shrine altar');
  assert.ok(o.some((x) => x.asset === 'kk_chest'), 'a chest in the ruins');
  assert.ok(!o.some((x) => x.asset === 'Wall_Plaster_Straight' || x.asset === 'well'), 'no intact walls or wells');
}

// --- abandoned sites: broken masonry, rubble and a ruined chapel
{
  const s = want.abandoned_town, o = build(s);
  assert.ok(o.some((x) => x.asset === 'sw_chapel'), 'abandoned town keeps a ruined chapel');
  assert.ok(o.some((x) => x.asset === 'kk_rubble_half') || o.some((x) => x.asset === 'kk_rubble_large'), 'rubble strewn');
  assert.ok(o.filter((x) => x.kind === 'building' && x.abandoned).length >= 5, 'damaged houses remain');
}

// --- hamlet: 5-15 homes, a chief's house, no walls/watchtower/waypoint, one stall
{
  const s = want.hamlet, o = build(s), R = s.radius;
  const plots = resPlots(o);
  assert.ok(plots >= 5 && plots <= 15, 'hamlet has 5-15 residential houses, got ' + plots);
  assert.ok(!o.some(isWall), 'hamlets have no stone walls');
  assert.ok(!o.some((x) => x.asset === 'sw_watchtower'), 'no watchtower in a hamlet');
  assert.ok(!o.some((x) => x.asset === 'waypoint'), 'hamlets have no waypoint');
  assert.ok(!o.some((x) => x.asset === 'sw_market' || x.asset === 'stall'), 'no covered market in a hamlet');
  const chief = o.find((x) => x.kind === 'building' && x.chief);
  assert.ok(chief && chief.width >= 7 && chief.residential, 'the hamlet chief lives in the largest house');
  for (const b of o.filter((x) => x.kind === 'building')) {
    assert.ok(Math.hypot(b.x - s.x, b.z - s.z) <= R, 'hamlet house inside the shelf');
  }
}

// --- residential bands for every kind, on every site sampled around the seed
{
  const bands = G.RESIDENTIAL, seenKinds = {};
  let checked = 0;
  for (let cz = -20; cz <= 8; cz++) for (let cx = -6; cx <= 12; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s || !bands[s.kind]) continue;
    seenKinds[s.kind] = (seenKinds[s.kind] || 0) + 1;
    if (seenKinds[s.kind] > 6) continue;                 // up to 6 sites per kind
    const o = build(s), n = resPlots(o), band = bands[s.kind];
    assert.ok(n >= band[0] && n <= band[1], s.kind + ' ' + s.name + ' residential ' + n + ' outside ' + band.join('-'));
    for (const b of o.filter((x) => x.kind === 'building')) {
      assert.ok(Math.hypot(b.x - s.x, b.z - s.z) <= s.radius, s.kind + ' building outside the site radius');
    }
    // no two house footprints (including the front entry steps) overlap
    const grid = new Map();
    const key = (x, z) => Math.floor(x / 10) + ',' + Math.floor(z / 10);
    for (const b of o.filter((x) => x.kind === 'building')) {
      if (b.rotation) continue;                          // lattice houses all face +z
      const W = Math.max(5.2, b.width || 6) * 0.98, D = Math.max(4.4, b.depth || 4.8) * 0.98;
      const box = { x: b.x - s.x, z0: b.z - s.z - D / 2, z1: b.z - s.z + D / 2 + 0.75, hx: W / 2 };
      const cx0 = Math.floor((s.x + box.x) / 10), cz0 = Math.floor((s.z + box.z0) / 10), cz1 = Math.floor((s.z + box.z1) / 10);
      for (let ix = cx0 - 1; ix <= cx0 + 1; ix++) for (let iz = cz0 - 1; iz <= cz1 + 1; iz++) {
        for (const q of grid.get(ix + ',' + iz) || []) {
          const dz = Math.min(box.z1, q.z1) - Math.max(box.z0, q.z0);
          const dx = (box.hx + q.hx) - Math.abs(box.x - q.x);
          assert.ok(!(dx > 0.02 && dz > 0.02), s.kind + ' houses overlap (' + dx.toFixed(2) + ' x ' + dz.toFixed(2) + ')');
        }
      }
      for (let ix = cx0 - 1; ix <= cx0 + 1; ix++) for (let iz = cz0 - 1; iz <= cz1 + 1; iz++) {
        const k = ix + ',' + iz;
        (grid.get(k) || grid.set(k, []).get(k)).push(box);
      }
    }
    checked++;
  }
  for (const k of Object.keys(bands)) assert.ok(seenKinds[k], 'seed sample includes ' + k);
  assert.ok(checked >= 30, 'checked sites across all kinds, got ' + checked);
}

// --- every town on the lattice gets 1-3 gates, each with a tower and a launcher
{
  const counts = new Set();
  for (let cz = -22; cz <= 8; cz++) for (let cx = -8; cx <= 12; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s || s.kind !== 'town') continue;
    const o = build(s);
    const towers = o.filter((x) => x.asset === 'sw_watchtower' && x.gate);
    assert.ok(towers.length >= 1 && towers.length <= 3, s.name + ' has ' + towers.length + ' gates');
    assert.strictEqual(o.filter((x) => x.asset === 'siege_launcher' && x.gate).length, towers.length, 'one siege launcher per gate');
    // the wall ring stays closed everywhere except the gated lane mouths
    const walls = o.filter(isWall);
    assert.ok(walls.length >= 30, 'town wall ring, got ' + walls.length);
    counts.add(towers.length);
  }
  assert.ok(counts.size >= 1, 'towns evaluated');
}

// --- abandoned hamlet and abandoned city: no living keep, but the old bones remain
{
  const h = want.abandoned_hamlet, ho = build(h);
  const hp = resPlots(ho);
  assert.ok(hp >= 5 && hp <= 15, 'abandoned hamlet residential plots 5-15, got ' + hp);
  assert.ok(!ho.some((x) => x.kind === 'building' && !x.damaged), 'no undamaged house in an abandoned hamlet');
  assert.ok(ho.some((x) => x.asset === 'kk_chest' || x.asset === 'harbour_chest'), 'a chest waits among the ruins');

  const c = want.abandoned_city, co = build(c), R = c.radius;
  const cp = resPlots(co);
  assert.ok(cp >= 1000 && cp <= 1300, 'abandoned city residential plots 1000-1300, got ' + cp);
  assert.ok(co.filter(isWall).length >= 60, 'broken outer and inner walls of the old city');
  assert.ok(co.some((x) => x.asset === 'sw_chapel'), 'ruined chapel');
  assert.ok(!co.some((x) => x.asset === 'waypoint'), 'no waypoint in an abandoned city');
  assert.ok(!co.some((x) => x.kind === 'building' && (x.castleKeep || x.prefecture)), 'no living keep or prefecture');
  for (const b of co.filter((x) => x.kind === 'building')) {
    assert.ok(b.abandoned && b.damaged > 0, 'abandoned city houses are damaged');
    assert.ok(Math.hypot(b.x - c.x, b.z - c.z) <= R, 'abandoned city house inside the shelf');
  }
}

// --- procedural settlement names never double a syllable ("Hollowhollow")
{
  const doubled = /([a-z]{3,})\1$/;
  const bad = [];
  let count = 0;
  for (let cz = -30; cz <= 30; cz++) for (let cx = -30; cx <= 30; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s || !/^(village|town|city|abandoned_village|abandoned_town)$/.test(s.kind)) continue;
    count++;
    if (doubled.test(String(s.name).toLowerCase())) bad.push(s.name);
  }
  assert.ok(count > 500, 'expected plenty of named settlements, got ' + count);
  assert.strictEqual(bad.length, 0, 'doubled syllable in settlement names: ' + bad.slice(0, 6).join(', '));
}

// --- determinism: same site builds the same objects
{
  const s = want.city;
  const a = build(s).map((x) => JSON.stringify(x)).join('\n');
  const b = build(s).map((x) => JSON.stringify(x)).join('\n');
  assert.strictEqual(a, b, 'settlement layout is deterministic');
}

console.log('PASS: settlements — village fences/crops, town walls/gates/prefecture, city three districts + castle, ruin masonry, determinism');
