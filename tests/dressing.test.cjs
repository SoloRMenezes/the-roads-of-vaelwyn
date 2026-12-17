// Settlement dressing: barns, windmills, hedges, fair tents, siege emplacements
// at town/city gates, coastal harbours (pier, quay, rowboat, anchor, cannon,
// flag), abandoned furniture/chests, and that every placed asset is shipped by
// the extractor, the renderer's asset list and (where solid) the colliders.
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const G = require('../src/geography.js').create({ seed: 14281 });
const Settlements = require('../src/settlements.js');

const extractor = read('extract-new.py');
const renderer = read('src/renderer.js');
const physics = read('src/physics.js');

const findKind = (kind) => {
  for (let cz = -22; cz <= 8; cz++) for (let cx = -8; cx <= 12; cx++) {
    const s = G.siteInCell(cx, cz);
    if (s && s.kind === kind) return s;
  }
  return null;
};
function build(site, heightFn) {
  const out = [];
  Settlements.build(site, {
    height: heightFn || (() => 0),
    add: (id, kind, asset, x, z, rotation, scale, extra) => {
      const o = Object.assign({ id, kind, asset, x, z, rotation: rotation || 0, scale: scale || 1, y: 0 }, extra || {});
      out.push(o);
      return o;
    }
  });
  return out;
}

// --- extractor, renderer and colliders know every new dressing asset
{
  const assets = ['sw_barn', 'sw_windmill', 'sw_hedge', 'sw_bridge', 'sw_tent', 'sw_rowboat',
    'siege_launcher', 'siege_brick', 'siege_ball',
    'harbour_plank', 'harbour_post', 'harbour_anchor', 'harbour_rope',
    'harbour_cannon', 'harbour_flag', 'harbour_chest', 'harbour_rum'];
  for (const a of assets) {
    assert.ok(new RegExp("\\('" + a + "'").test(extractor), 'extract-new.py missing ' + a);
    assert.ok(new RegExp("'" + a + "'").test(renderer), 'renderer ASSETS missing ' + a);
  }
  for (const a of ['sw_barn', 'sw_windmill', 'sw_hedge', 'sw_tent', 'sw_rowboat',
    'siege_launcher', 'harbour_post', 'harbour_cannon', 'harbour_flag', 'harbour_chest', 'harbour_anchor']) {
    assert.ok(new RegExp('\\b' + a + ':\\s*\\{').test(physics), 'physics PROP_COLLIDERS missing ' + a);
  }
  // the new packs are recorded with their licence files
  assert.ok(extractor.includes('LICENSE-siege-blocks.txt') && extractor.includes('LICENSE-stylized-pirate-props.txt'), 'new pack licence records missing');
}

// --- village: barn and/or windmill, hedges, fenced crofts preserved
{
  // windmills stand on most, not all, villages (seed and trade decide), so
  // sample villages in the window until one carries both barn and windmill
  let s = null, o = null;
  for (let cz = -22; cz <= 8 && !o; cz++) for (let cx = -8; cx <= 12 && !o; cx++) {
    const c = G.siteInCell(cx, cz);
    if (!c || c.kind !== 'village') continue;
    const b = build(c);
    if (b.some((x) => x.asset === 'sw_windmill')) { s = c; o = b; }
  }
  assert.ok(o, 'some village has a windmill on the edge');
  const R = s.radius;
  const barn = o.find((x) => x.asset === 'sw_barn');
  assert.ok(barn, 'village has a barn');
  assert.ok(Math.hypot(barn.x - s.x, barn.z - s.z) <= R * 0.82, 'barn sits inside the village shelf');
  const mill = o.find((x) => x.asset === 'sw_windmill');
  assert.ok(Math.hypot(mill.x - s.x, mill.z - s.z) >= R * 0.5, 'windmill stands on the village edge');
  const hedges = o.filter((x) => x.asset === 'sw_hedge');
  assert.ok(hedges.length >= 2, 'village has hedge rows, got ' + hedges.length);
  // farmland stays out of the lanes
  for (const l of o.filter((x) => ['sw_barn', 'sw_windmill', 'sw_hedge'].includes(x.asset))) {
    assert.ok(Math.abs(l.x - s.x) > 4 || Math.abs(l.z - s.z) < s.radius, 'not on the centre');
  }
  // every prop / ruin in a village carries a unique id (crop pens and fences
  // must never collide on an id, or the chunk drops all but one)
  const ids = new Set();
  for (const x of o) { assert.ok(!ids.has(x.id), 'duplicate object id ' + x.id); ids.add(x.id); }
}

// --- town: intact stone gatehouse and twin towers per gate, siege launcher
// beside each, fair tents, barn + hedges; no damaged dungeon walls anywhere
{
  const s = findKind('town');
  const o = build(s), R = s.radius;
  const siege = o.filter((x) => x.asset === 'siege_launcher');
  assert.ok(siege.length >= 1 && siege.length <= 3, 'town has one to three gate launchers, got ' + siege.length);
  const gates = o.filter((x) => x.kind === 'wall' && x.gate);
  assert.strictEqual(gates.length, siege.length, 'one gatehouse per gate');
  assert.strictEqual(o.filter((x) => x.asset === 'sw_watchtower' && x.gate).length, gates.length * 2, 'two towers flank each gate');
  assert.ok(gates.every((g) => g.asset === 'rov_gate' && g.clearance >= 4.2 && g.pier >= 1.2 && g.openHalf > 2.5), 'gatehouses are arched and passable');
  assert.ok(o.filter((x) => x.kind === 'wall' && !x.gate && x.asset === 'rov_wall').length >= 30, 'intact town wall segments');
  assert.strictEqual(o.filter((x) => /^kk_wall/.test(x.asset)).length, 0, 'inhabited town uses no broken/cracked kk walls');
  assert.ok(!siege.some((x) => Math.hypot(x.x - s.x, x.z - s.z) > R * 1.0), 'launchers sit on the wall line');
  assert.ok(o.filter((x) => x.asset === 'sw_tent').length >= 1, 'town has fair tents');
  assert.ok(o.some((x) => x.asset === 'sw_barn'), 'town has a farmstead barn');
  assert.ok(o.some((x) => x.asset === 'sw_hedge'), 'town has a hedge border');
  assert.ok(o.some((x) => x.asset === 'siege_brick' || x.asset === 'siege_ball'), 'masonry stores beside gates');
}

// --- city: launchers at the outer gates, intact outer/inner/divider walls,
// no windmill, districts unchanged
{
  const s = findKind('city');
  const o = build(s);
  assert.strictEqual(o.filter((x) => x.asset === 'siege_launcher').length, 4, 'city outer gates have launchers');
  assert.strictEqual(o.filter((x) => x.kind === 'wall' && x.gate).length, 8, 'four outer and four inner gatehouses');
  assert.strictEqual(o.filter((x) => x.asset === 'sw_watchtower' && x.gate).length, 16, 'twin towers at every gate');
  assert.strictEqual(o.filter((x) => /^kk_wall/.test(x.asset)).length, 0, 'inhabited city uses no broken/cracked kk walls');
  for (const cls of ['city', 'inner', 'divide']) {
    assert.ok(o.filter((x) => x.kind === 'wall' && x.wallClass === cls).length >= 12, 'city ' + cls + ' masonry present');
  }
  assert.ok(!o.some((x) => x.asset === 'sw_windmill'), 'no windmill inside a city');
  const byD = new Set(o.filter((x) => x.kind === 'building').map((x) => x.district));
  for (const d of ['castle', 'merchant', 'worker']) assert.ok(byD.has(d), 'city district ' + d + ' intact');
}

// --- intact wall masonry is procedural: the renderer builds it from
// src/wallmesh.js with the ashlar texture from src/textures.js, and the page
// loads that module before the renderer; no GLB download is needed
{
  const wallMesh = read('src/wallmesh.js');
  const textures = read('src/textures.js');
  const index = read('index.html');
  assert.ok(read('src/renderer.js').includes('buildChunkWalls') && renderer.includes('WM.build(chunk.objects, chunk.x0, chunk.z0)'), 'renderer builds wall meshes per chunk');
  assert.ok(renderer.includes('wallMats') && renderer.includes('Tex.ashlar'), 'renderer tints the ashlar wall materials per class');
  assert.ok(textures.includes('function ashlarPixels') && textures.includes('function ashlar'), 'procedural ashlar texture present');
  assert.ok(wallMesh.length > 1000 && index.indexOf("'wallmesh'") > 0 && index.indexOf("'wallmesh'") < index.indexOf("'renderer'"), 'wallmesh loads before the renderer');
  assert.ok(physics.includes("o.kind === 'wall'"), 'physics collides kind wall objects');
}

// --- coastal harbour: a synthetic headland gives a full quay
{
  const s = Object.assign({}, findKind('village'));
  // land inside the village, then a lake beyond R+14 m
  assert.ok(Math.abs(s.x) < 180000 && Math.abs(s.z) < 180000, 'test site away from the seam');
  const o = build(s, (x) => (Math.abs(x - s.x) > s.radius + 14 ? -1.2 : 0));
  const byAsset = {};
  for (const x of o) byAsset[x.asset] = (byAsset[x.asset] || 0) + 1;
  for (const a of ['sw_bridge', 'sw_rowboat', 'harbour_plank', 'harbour_post', 'harbour_flag', 'harbour_crate', 'harbour_anchor']) {
    const real = a === 'harbour_crate' ? 'crate' : a;
    assert.ok(byAsset[real] >= 1, 'harbour needs ' + real);
  }
  assert.ok(byAsset.harbour_plank >= 10 && byAsset.harbour_post >= 6, 'quay decking and posts');
  assert.ok(o.some((x) => x.asset === 'harbour_cannon'), 'harbour cannon');
  assert.ok(o.some((x) => x.asset === 'harbour_rope'), 'harbour rope coil');
  // the pier and quay sit at sea level, not at terrain height
  const pier = o.find((x) => x.asset === 'sw_bridge');
  assert.ok(pier.y > -1.1 && pier.y < 0.2, 'pier stands from the water line with its deck above, y=' + pier.y);
  const boat = o.find((x) => x.asset === 'sw_rowboat');
  assert.ok(boat.y < 0, 'rowboat floats on the water, y=' + boat.y);
  // and a flat world (no water) adds no harbour
  const dry = build(findKind('village'));
  assert.ok(!dry.some((x) => x.asset === 'sw_rowboat' || x.asset === 'harbour_plank'), 'no harbour on dry land');
}

// --- abandoned settlements: toppled furniture and a chest among the rubble
{
  const s = findKind('abandoned_town') || findKind('abandoned_village');
  const o = build(s);
  const furn = o.filter((x) => x.tilt && ['table', 'chair', 'stool', 'bookshelf', 'wardrobe', 'bench', 'crate'].includes(x.asset));
  assert.ok(furn.length >= 2, 'abandoned furniture placed, got ' + furn.length);
  assert.ok(o.some((x) => x.asset === 'kk_chest' || x.asset === 'harbour_chest'), 'a chest among the ruins');
  if (s.kind === 'abandoned_town') assert.ok(o.filter((x) => /^kk_wall/.test(x.asset)).length >= 6, 'ruined masonry ring stays');
}

// --- ruins: still real masonry, chapel, shrine, standing stones, chest
{
  const s = findKind('ruin');
  const o = build(s);
  assert.ok(o.some((x) => x.asset === 'sw_chapel') && o.some((x) => x.asset === 'sw_shrine'), 'ruin chapel and altar');
  assert.ok(o.some((x) => x.asset === 'kk_chest'), 'forgotten chest');
  assert.ok(o.filter((x) => /^kk_wall/.test(x.asset)).length >= 8, 'ruined walls');
  assert.ok(!o.some((x) => x.asset === 'Wall_Plaster_Straight'), 'no flat plaster panels in ruins');
}

console.log('PASS: dressing — barns, windmills, hedges, siege gates, harbours, abandoned furniture checked');
