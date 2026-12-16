/*
 * Exploration rules (src/exploration.js): fog grid, exploration-based
 * knowledge, continent charts and the grand atlas, cartographer availability,
 * coin rewards, kindled-waypoint fast travel and persistence round-trips.
 */
const assert = require('node:assert');
const E = require('../src/exploration.js');
const Geo = require('../src/geography.js');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}

check('grid matches the 225.28 km torus exactly', () => {
  assert.strictEqual(E.SIZE, Geo.SIZE);
  assert.strictEqual(E.SIZE, 225280);
  assert.strictEqual(E.GRID * E.CELL, E.SIZE);
  assert.ok(Math.abs(E.CELL - 1760) < 1e-9);
  const c = E.cellOf(0, 0);
  const ctr = E.cellCenter(c.ix, c.iz);
  assert.ok(Math.abs(ctr.x) <= E.CELL / 2 && Math.abs(ctr.z) <= E.CELL / 2);
});

check('walking reveals a wrapped circle of squares', () => {
  const exp = E.newState();
  assert.strictEqual(exp.explored.size, 0);
  assert.strictEqual(exp.coins, 0);
  const added = E.touch(exp, 0, 0);
  // radius 2 Chebyshev within a circle: centre, 4 sides, 4 diagonals, 4 tips = 13
  assert.strictEqual(added, 13);
  assert.strictEqual(exp.explored.size, 13);
  assert.strictEqual(E.touch(exp, 0, 0), 0, 're-walking adds nothing');
  // crossing the torus seam adds new squares on the far edge
  const seam = E.touch(exp, E.HALF - 10, -E.HALF + 10, 1);
  assert.ok(seam > 0, 'cells wrap around the seam');
  for (const k of exp.explored) assert.ok(k >= 0 && k < E.GRID * E.GRID);
  assert.ok(E.exploredFraction(exp) > 0 && E.exploredFraction(exp) < 1);
});

check('a place is known only by walking near it, discovering it, or charting it', () => {
  const exp = E.newState();
  const place = { x: 4000, z: 4000, name: 'Somewhere', continent: 2 };
  assert.strictEqual(E.known(exp, place, new Set()), false);
  E.touch(exp, 4000, 4000, 1);
  assert.strictEqual(E.known(exp, place, new Set()), true, 'explored cell reveals the place');
  const exp2 = E.newState();
  assert.strictEqual(E.known(exp2, place, new Set(['Somewhere'])), true, 'named discovery reveals it');
  exp2.coins = E.CHART_PRICE;
  assert.strictEqual(E.buy(exp2, 'chart', 2).ok, true);
  assert.strictEqual(E.known(exp2, place, new Set()), true, 'continent chart reveals its places');
  assert.strictEqual(E.known(exp2, { x: 1, z: 1, name: 'Other', continent: 3 }, new Set()), false);
});

check('fog squares open for explored cells, charted continents and the atlas', () => {
  const exp = E.newState();
  assert.strictEqual(E.revealed(exp, 10, 10, 1), false);
  assert.strictEqual(E.revealed(exp, 10, 10, -1), false);
  E.touch(exp, E.cellCenter(10, 10).x, E.cellCenter(10, 10).z, 0);
  assert.strictEqual(E.revealed(exp, 10, 10, 1), true);
  assert.strictEqual(E.revealed(exp, 11, 10, 1), false);
  exp.coins = E.CHART_PRICE;
  E.buy(exp, 'chart', 1);
  assert.strictEqual(E.revealed(exp, 11, 10, 1), true, 'chart reveals that continent land');
  assert.strictEqual(E.revealed(exp, 11, 10, -1), false, 'chart leaves open ocean under fog');
  exp.coins = E.ATLAS_PRICE;
  E.buy(exp, 'atlas', null);
  assert.strictEqual(E.revealed(exp, 11, 10, -1), true, 'atlas reveals everything');
});

check('charts and the atlas cost crowns, never go negative, and cannot be bought twice', () => {
  const exp = E.newState();
  assert.strictEqual(E.price('chart'), E.CHART_PRICE);
  assert.strictEqual(E.price('atlas'), E.ATLAS_PRICE);
  assert.strictEqual(E.canBuy(exp, 'chart', 0), false);
  assert.deepStrictEqual(E.buy(exp, 'chart', 0), { ok: false, reason: 'coins', cost: E.CHART_PRICE, coins: 0 });
  exp.coins = 10;
  assert.strictEqual(E.buy(exp, 'chart', 0).ok, false);
  assert.strictEqual(exp.coins, 10, 'failed purchase charges nothing');
  exp.coins = 100;
  const r = E.buy(exp, 'chart', 0);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(exp.coins, 40);
  assert.strictEqual(E.owns(exp, 'chart', 0), true);
  assert.strictEqual(E.owns(exp, 'chart', 1), false);
  exp.coins = 500;
  assert.strictEqual(E.buy(exp, 'chart', 0).reason, 'owned');
  assert.strictEqual(exp.coins, 500, 'owned chart is not charged again');
  assert.strictEqual(E.buy(exp, 'atlas', null).ok, true);
  assert.strictEqual(exp.coins, 320);
  assert.strictEqual(E.owns(exp, 'atlas'), true);
  assert.strictEqual(E.owns(exp, 'chart', 4), true, 'atlas covers every continent');
  assert.strictEqual(E.buy(exp, 'atlas', null).reason, 'owned');
});

check('cartographer is only at inhabited safe settlements', () => {
  const world = { siteAt: (x) => (x === 0 ? null : x === 1 ? { inhabited: false, safe: true } : x === 2 ? { inhabited: true, safe: false } : { inhabited: true, safe: true, continent: 2, continentName: 'X' }) };
  assert.strictEqual(E.cartographerAt(world, 0, 0), null);
  assert.strictEqual(E.cartographerAt(world, 1, 0), null);
  assert.strictEqual(E.cartographerAt(world, 2, 0), null);
  const c = E.cartographerAt(world, 3, 0);
  assert.ok(c && c.continent === 2 && c.chartPrice === E.CHART_PRICE && c.atlasPrice === E.ATLAS_PRICE);
  assert.strictEqual(E.cartographerAt(null, 3, 0), null);
});

check('shade kills pay crowns', () => {
  assert.strictEqual(E.rewardFor({}), E.REWARD_SHADE);
  assert.strictEqual(E.rewardFor({ elite: true }), E.REWARD_ELITE);
  assert.strictEqual(E.rewardFor(null), 0);
});

check('kindled waypoints list visited sites nearest-first and de-duplicated', () => {
  const markers = [
    { id: 'a', wpId: 'wp-a', label: 'A', waypoint: true, x: 0, z: 0, continent: 0 },
    { id: 'b', wpId: 'wp-b', label: 'B', waypoint: true, x: 500, z: 0, continent: 0 },
    { id: 'c', wpId: 'wp-c', label: 'C', waypoint: false, x: 100, z: 0, continent: 0 },
    { id: 'a2', wpId: 'wp-a', label: 'A again', waypoint: true, x: 0, z: 0, continent: 0 }
  ];
  const list = E.kindledWaypoints(markers, ['wp-a', 'wp-b', 'wp-c'], 0, 0);
  assert.strictEqual(list.length, 2, 'un-kindled and non-waypoint markers stay out');
  assert.strictEqual(list[0].wpId, 'wp-a');
  assert.strictEqual(list[1].wpId, 'wp-b');
  assert.strictEqual(list[0].dist, 0);
  // wrapping distance: a site at -HALF is near +HALF
  const wrapList = E.kindledWaypoints([{ id: 'e', wpId: 'wpe', label: 'E', waypoint: true, x: -E.HALF + 5, z: 0, continent: 0 }], ['wpe'], E.HALF - 5, 0);
  assert.ok(wrapList[0].dist < 20, 'distance wraps across the seam');
});

check('fast-travel picks a free ring spot around the waypoint stone', () => {
  const none = E.travelSpot(0, 0, () => false);
  assert.strictEqual(none, null, 'no free spot means no travel');
  const first = E.travelSpot(0, 0, (x, z) => Math.hypot(x, z) >= 4 && !(x < 0 && z > 0));
  assert.ok(first && Math.hypot(first.x, first.z) >= 4, 'respects the caller free-spot test');
  // seam-safe wrapping
  const seam = E.travelSpot(E.HALF - 1, 0, (x, z) => Math.abs(x) < E.HALF && Math.abs(z) < E.HALF);
  assert.ok(seam && Math.abs(seam.x) < E.HALF, 'travel spot stays inside the world bounds');
});

check('saved exploration survives a JSON round-trip and is sanitised', () => {
  const exp = E.newState();
  E.touch(exp, 120, -400, 1);
  exp.coins = 73;
  exp.coins += 0;
  const exp2 = E.newState();
  exp2.coins = 200;
  E.buy(exp2, 'chart', 3);
  exp2.explored = exp.explored;
  const raw = JSON.parse(JSON.stringify(E.serialize(exp2)));
  const back = E.deserialize(raw);
  assert.strictEqual(back.coins, 200 - E.CHART_PRICE);
  assert.strictEqual(back.charts.has(3), true);
  assert.strictEqual(back.explored.size, exp.explored.size);
  assert.strictEqual(back.atlas, false);
  const junk = E.deserialize({ explored: [1, -5, 1e9, 'x', 2.5], coins: -40, charts: [0, 99, 'a'], atlas: 1 });
  assert.deepStrictEqual([...junk.explored].sort((a, b) => a - b), [1]);
  assert.strictEqual(junk.coins, 0);
  assert.deepStrictEqual([...junk.charts], [0]);
  assert.strictEqual(junk.atlas, true);
  assert.deepStrictEqual(E.deserialize(null), { explored: new Set(), coins: 0, charts: new Set(), atlas: false });
});

console.log('PASS: exploration — fog grid, discovery, charts/atlas, waypoints, travel spots (' + n + ' checks)');
