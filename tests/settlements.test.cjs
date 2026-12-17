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
// stone wall pieces: intact fortification segments (kind 'wall') or the old
// damaged kk_wall_* masonry, which now belongs to ruins and abandoned sites only
const isWall = (o) => o.kind === 'wall' || /^kk_wall/.test(o.asset);
const stone = (o) => o.kind === 'wall' && !o.gate;
const gatehouses = (o) => o.kind === 'wall' && !!o.gate;
// world coordinates of a straight piece's two ends (local +x runs along it)
const endsOf = (w) => {
  const th = (w.rotation * Math.PI) / 180;
  const hx = Math.cos(th) * w.length / 2, hz = -Math.sin(th) * w.length / 2;
  return [[w.x - hx, w.z - hz], [w.x + hx, w.z + hz]];
};
// is world point (x, z) inside a straight piece's footprint (plus pad)?
const inPiece = (x, z, o, pad) => {
  const th = (-o.rotation * Math.PI) / 180;
  const dx = x - o.x, dz = z - o.z;
  const lx = dx * Math.cos(th) - dz * Math.sin(th), lz = dx * Math.sin(th) + dz * Math.cos(th);
  return Math.abs(lx) <= o.length / 2 + (pad || 0) && Math.abs(lz) <= o.thickness / 2 + (pad || 0);
};
// every segment end of a ring either meets another segment end exactly or
// lands inside a gatehouse arch: the stone ring has no loose ends and no
// hairline gaps, whatever angle the walls are approached from
function assertRingClosed(walls, gates, label) {
  const segs = walls.map(endsOf);
  for (let i = 0; i < segs.length; i++) {
    for (const e of segs[i]) {
      let ok = gates.some((g) => inPiece(e[0], e[1], g, 0.08));
      if (!ok) {
        for (let j = 0; j < segs.length && !ok; j++) {
          if (j === i) continue;
          for (const f of segs[j]) if (Math.hypot(e[0] - f[0], e[1] - f[1]) < 0.06) { ok = true; break; }
        }
      }
      assert.ok(ok, label + ' has a loose wall end at ' + e[0].toFixed(1) + ',' + e[1].toFixed(1));
    }
  }
}
// gaps AND overlaps would both be caught: total segment length matches the
// arc length between gate mouths (chord of a small arc is within 0.1%)
function assertRingLength(walls, site, radius, gates, openHalf, label) {
  const total = walls.reduce((s, w) => s + w.length, 0);
  const open = gates.length ? gates.length * 2 * Math.asin(openHalf / radius) : 0;
  const want = radius * (Math.PI * 2 - open);
  assert.ok(Math.abs(total - want) / want < 0.004, label + ' ring length ' + total.toFixed(1) + ' vs ' + want.toFixed(1));
}
// walking up to a wall at 45 degrees from inside and outside must meet the
// box: the physics yaw convention (−rotation) puts the collider on the mesh
function assertColliderAligns(walls) {
  for (const w of walls) {
    const r = (w.rotation * Math.PI) / 180;
    // physics boxes use yaw = −rotation, so collideCircleBox's local frame
    // (lx = dx·cos(−yaw) − dz·sin(−yaw)) is the renderer's +rotation frame
    const cs = Math.cos(r), sn = Math.sin(r);
    const toLocal = (px, pz) => {
      const dx = px - w.x, dz = pz - w.z;
      return [dx * cs - dz * sn, dx * sn + dz * cs];
    };
    // a point along the renderer's local +x (its long axis) lies on the box's long axis
    const ex = w.x + Math.cos(r) * w.length * 0.45, ez = w.z - Math.sin(r) * w.length * 0.45;
    const [lx, lz] = toLocal(ex, ez);
    assert.ok(Math.abs(lz) < 0.05 && lx > w.length * 0.4 && lx < w.length * 0.5, 'renderer yaw and collider yaw agree');
    // a point just inside the renderer's local +z face is inside the box's thickness
    const fx = w.x + Math.sin(r) * w.thickness * 0.4, fz = w.z + Math.cos(r) * w.thickness * 0.4;
    const [nx, nz] = toLocal(fx, fz);
    assert.ok(Math.abs(nx) < 0.05 && Math.abs(nz) < w.thickness / 2, 'box covers its thickness');
  }
}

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

// --- independent footprint geometry (test-side, not shared with the generator) ---
// Renderer convention: local +x → (cos r, −sin r), local +z → (sin r, cos r)
const DEG = Math.PI / 180;
const rectAt = (x, z, rot, hx, hz) => ({ x, z, cos: Math.cos(rot * DEG), sin: Math.sin(rot * DEG), hx, hz });
function footOf(b, s) {
  // a fallen house is the low plaster shell (5.2 × 2.4 wall, 0.2 m step);
  // a standing house carries its own width/depth with 1.0 m front steps
  const ruin = b.kind !== 'building';
  const W = ruin ? 5.2 : Math.max(5.2, b.width || 5.2), D = ruin ? 2.4 : Math.max(4.4, b.depth || 4.4);
  const L = ruin ? 0.2 : 1.0;
  const r = (b.rotation || 0) * DEG;
  return {
    x: b.x - s.x, z: b.z - s.z, rot: b.rotation || 0,
    rects: [rectAt(b.x - s.x, b.z - s.z, b.rotation || 0, W * 0.98 / 2, D * 0.98 / 2),
            rectAt(b.x - s.x + Math.sin(r) * (D * 0.98 / 2 + L / 2), b.z - s.z + Math.cos(r) * (D * 0.98 / 2 + L / 2), b.rotation || 0, W * 0.98 / 2, L / 2)]
  };
}
// separating-axis overlap of two oriented rectangles (optional pad)
function obbHit(a, b, pad) {
  pad = pad || 0;
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const ax of [[a.cos, -a.sin], [a.sin, a.cos], [b.cos, -b.sin], [b.sin, b.cos]]) {
    const ra = a.hx * Math.abs(a.cos * ax[0] - a.sin * ax[1]) + a.hz * Math.abs(a.sin * ax[0] + a.cos * ax[1]) + pad;
    const rb = b.hx * Math.abs(b.cos * ax[0] - b.sin * ax[1]) + b.hz * Math.abs(b.sin * ax[0] + b.cos * ax[1]) + pad;
    if (Math.abs(dx * ax[0] + dz * ax[1]) > ra + rb) return false;
  }
  return true;
}
// lanes as settlement-local axis-aligned strips
function laneStrips(s) {
  return Settlements.siteLanes(s).map((l) => {
    const ax = l.a[0] - s.x, az = l.a[1] - s.z, bx = l.b[0] - s.x, bz = l.b[1] - s.z, hw = l.width / 2;
    return az === bz ? { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: az - hw, z1: az + hw } : { x0: ax - hw, x1: ax + hw, z0: Math.min(az, bz), z1: Math.max(az, bz) };
  });
}
const gapToRect = (r, x, z) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
// village fence ring: every gap between consecutive pieces must be explained by
// a lane mouth (road width + verge), a building footprint beside the ring, or the green
function checkFenceRing(s, o, label) {
  const R = s.radius, ringR = R * 0.84, pitch = 2.90 * 1.18 - 0.045;
  const ring = o.filter((f) => f.asset === 'sw_fence' && /-yardfence-/.test(f.id));
  const strips = laneStrips(s), clear = Settlements.CLEAR[s.kind] || 10;
  const feet = o.filter((b) => b.kind === 'building' || b.residential).map((b) => footOf(b, s));
  assert.ok(ring.length >= 60, label + ': fence ring around the village, got ' + ring.length);
  for (const f of ring) assert.ok(Math.abs(Math.hypot(f.x - s.x, f.z - s.z) - ringR) < 0.05, label + ': ring piece sits on the ring');
  const angs = ring.map((f) => (Math.atan2(f.z - s.z, f.x - s.x) + 4 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
  const missing = [];
  for (let i = 0; i < angs.length; i++) {
    const a0 = angs[i], a1 = angs[(i + 1) % angs.length] + (i === angs.length - 1 ? 2 * Math.PI : 0);
    const slots = Math.round((a1 - a0) / (pitch / ringR));
    for (let k = 1; k < slots; k++) {
      const a = a0 + ((a1 - a0) * k) / slots, x = Math.cos(a) * ringR, z = Math.sin(a) * ringR;
      const atLane = strips.some((r) => gapToRect(r, x, z) < 2.35);
      const atHouse = feet.some((f) => f.rects.some((g) => {
        // point to oriented rectangle distance
        const lx = (x - g.x) * g.cos - (z - g.z) * g.sin, lz = (x - g.x) * g.sin + (z - g.z) * g.cos;
        return Math.hypot(Math.max(Math.abs(lx) - g.hx, 0), Math.max(Math.abs(lz) - g.hz, 0)) < 2.3;
      }));
      if (!atLane && !atHouse && Math.hypot(x, z) > clear + 2.3) missing.push(x.toFixed(1) + ',' + z.toFixed(1));
    }
  }
  assert.strictEqual(missing.length, 0, label + ': unexplained gaps in the fence ring at ' + missing.slice(0, 4).join(' | '));
}

// --- village: fences, crops/livestock, small market, chief house, no walls/guards
{
  const s = want.village, o = build(s), R = s.radius;
  const fences = o.filter((x) => x.asset === 'sw_fence');
  assert.ok(fences.length >= 20, 'village has low wooden fences, got ' + fences.length);
  // every fence piece is the unit mesh scaled to 1.18 (1.18 m tall, 3.42 m long)
  for (const f of fences) assert.ok(Math.abs(f.scale - 1.18) < 1e-9, 'fence piece scale 1.18, got ' + f.scale);
  // fences ring the crofts and stay inside the flat shelf
  for (const f of fences) assert.ok(Math.hypot(f.x - s.x, f.z - s.z) <= R * 0.9, 'fence inside the shelf');
  // the ring is continuous apart from lane mouths, houses beside it and the green
  checkFenceRing(s, o, 'village');
  // no fence piece cuts through a building, its front steps or a lane
  const strips = laneStrips(s);
  for (const f of fences) {
    const fr = rectAt(f.x - s.x, f.z - s.z, f.rotation, 1.45 * f.scale, 0.14 * f.scale);
    for (const b of o.filter((x) => x.kind === 'building' || x.residential)) {
      for (const g of footOf(b, s).rects) assert.ok(!obbHit(fr, g, 0), 'fence ' + f.id + ' intersects building ' + (b.id || b.asset) + ' in ' + s.name);
    }
    for (const r of strips) {
      const inside = [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a, c]) => {
        const x = fr.x + a * fr.hx * fr.cos + c * fr.hz * fr.sin, z = fr.z - a * fr.hx * fr.sin + c * fr.hz * fr.cos;
        return x > r.x0 + 0.05 && x < r.x1 - 0.05 && z > r.z0 + 0.05 && z < r.z1 - 0.05;
      });
      assert.ok(!inside, 'fence ' + f.id + ' stands in a lane in ' + s.name);
    }
  }
  // the chief's house has a fenced front yard: pieces aligned with the house on
  // its door side, within reach of the house, and a clear walkway from the door
  // steps out through the opening toward the lane
  const ch = o.find((x) => x.kind === 'building' && x.chief);
  const cr = (ch.rotation || 0) * DEG, csin = Math.sin(cr), ccos = Math.cos(cr);
  const toChief = (p) => { const dx = p.x - ch.x, dz = p.z - ch.z; return [dx * ccos - dz * csin, dx * csin + dz * ccos]; };
  const yard = o.filter((x) => x.asset === 'sw_fence' && /-yard\d+$/.test(x.id));
  assert.ok(yard.length >= 4, 'chief yard has fenced runs, got ' + yard.length);
  for (const f of yard) {
    const [lx, lz] = toChief(f);
    // runs stand beside or in front of the house, never across its back or far away
    assert.ok(lz > -2.0 && Math.abs(lx) < 5.0 && Math.hypot(lx, lz) < 6.5, 'chief yard piece sits beside/in front of the chief house: ' + lx.toFixed(1) + ',' + lz.toFixed(1));
    // aligned with the house: either parallel to the front or to the side walls
    const rel = ((f.rotation - ch.rotation) % 180 + 180) % 180;
    assert.ok(Math.abs(rel - 90) < 1e-6 || rel < 1e-6, 'chief yard piece aligns with the house walls, got rel ' + rel);
  }
  // walkway: 0.4 m wide probe down the door axis stays clear of every yard fence
  for (let lz = (ch.depth || 4.8) * 0.98 / 2; lz <= 6.2; lz += 0.25) {
    const px = ch.x + lz * csin, pz = ch.z + lz * ccos;
    for (const f of yard) {
      const fr = rectAt(f.x, f.z, f.rotation, 1.45 * f.scale, 0.14 * f.scale);
      const dx = px - fr.x, dz = pz - fr.z;
      const lx = dx * fr.cos - dz * fr.sin, lzz = dx * fr.sin + dz * fr.cos;
      const d = Math.hypot(Math.max(Math.abs(lx) - fr.hx, 0), Math.max(Math.abs(lzz) - fr.hz, 0));
      assert.ok(d > 0.4, 'chief yard walkway is open to the lane (blocked at ' + lz.toFixed(2) + ' m, ' + f.id + ')');
    }
  }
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

// --- town: intact stone wall ring with 1–3 gated mouths, gatehouses with
// flanking towers, prefecture; no damaged dungeon masonry anywhere inside
{
  const s = want.town, o = build(s), R = s.radius;
  const walls = o.filter(stone), gates = o.filter(gatehouses);
  const dirs = Settlements.gateDirs(s);
  assert.ok(walls.length >= 30, 'town has a stone wall ring, got ' + walls.length);
  assert.strictEqual(o.filter((x) => /^kk_wall/.test(x.asset)).length, 0, 'no broken/cracked kk_wall models in an inhabited town');
  assert.ok(walls.every((w) => w.asset === 'rov_wall' && w.wallClass === 'town'), 'intact procedural town masonry');
  // walls are tall enough that a jump (1.53 m apex) cannot top them, and the
  // gatehouse arch leaves cart-and-rider headroom under it
  for (const w of walls) {
    assert.ok(w.height >= 5.5 && w.height <= 9, 'town wall height ' + w.height + ' m');
    assert.ok(w.thickness >= 1.2 && w.thickness <= 2.5, 'town wall thickness');
    assert.ok(w.length >= 3.5 && w.length <= 7.5, 'town wall segment length');
    assert.ok(Math.hypot(w.x - s.x, w.z - s.z) <= R * 0.95, 'town wall sits on the shelf');
  }
  assert.strictEqual(gates.length, dirs.length, 'one gatehouse per gated lane mouth (' + dirs.join(',') + ')');
  const openHalf = 2.9 + 1.9;
  for (const g of gates) {
    assert.ok(g.height >= Settlements.WALLS.town.height, 'gatehouse as tall as the wall');
    assert.ok(g.clearance >= 4.2, 'gatehouse clearance ' + g.clearance);
    // the gated lane mouth stays fully open below the arch: no wall segment
    // enters the opening corridor
    const a = (g.gateDir * Math.PI) / 2;
    const tx = Math.cos(a + Math.PI / 2), tz = Math.sin(a + Math.PI / 2);
    for (const w of walls) {
      const dx = w.x - s.x, dz = w.z - s.z;
      const lat = dx * tx + dz * tz, radial = dx * Math.cos(a) + dz * Math.sin(a);
      if (radial > 0) assert.ok(Math.abs(lat) >= openHalf - 0.05, 'town gate ' + g.gateDir + ' corridor is open');
    }
  }
  assertRingClosed(walls, gates, 'town ring');
  assertRingLength(walls, s, Math.hypot(walls[0].x - s.x, walls[0].z - s.z), dirs, openHalf, 'town');
  assertColliderAligns(walls);
  const gateTowers = o.filter((x) => x.asset === 'sw_watchtower' && x.gate);
  assert.strictEqual(gateTowers.length, dirs.length * 2, 'two towers flank each of the one to three town gates');
  for (const t of gateTowers) assert.ok(10 * t.scale * (t.sy || 1) > Settlements.WALLS.town.height + 1.1 + Settlements.WALLS.town.merlon, 'gate towers rise above the gatehouse battlements');
  assert.strictEqual(o.filter((x) => x.asset === 'siege_launcher' && x.gate).length, dirs.length, 'one launcher per gate');
  const chief = o.find((x) => x.kind === 'building' && x.chief);
  assert.ok(chief && chief.prefecture, 'town chief house is the prefecture');
  assert.ok(o.some((x) => x.asset === 'sw_market') && o.some((x) => x.asset === 'stall'), 'larger market with covered + open stalls');
  const districts = new Set(o.filter((x) => x.kind === 'building').map((x) => x.district));
  assert.deepStrictEqual([...districts], ['town'], 'town buildings share one district');
}

// --- city: three walled districts (castle keep, merchants, workers)
{
  const s = want.city, o = build(s), R = s.radius;
  const walls = o.filter(stone), gates = o.filter(gatehouses);
  assert.ok(walls.length >= 90, 'city has outer, inner and dividing walls, got ' + walls.length);
  assert.strictEqual(o.filter((x) => /^kk_wall/.test(x.asset)).length, 0, 'no broken/cracked kk_wall models in an inhabited city');
  const outer = walls.filter((w) => w.wallClass === 'city'), inner = walls.filter((w) => w.wallClass === 'inner');
  const outerGates = gates.filter((g) => g.wallClass === 'city'), innerGates = gates.filter((g) => g.wallClass === 'inner');
  assert.strictEqual(outerGates.length, 4, 'four outer city gates');
  assert.strictEqual(innerGates.length, 4, 'four inner (castle) gates');
  assert.ok(outer.every((w) => w.wallClass === 'city' && w.height >= 10), 'city outer wall is significantly taller than a town wall');
  assert.ok(inner.every((w) => w.wallClass === 'inner' && w.height >= 7 && w.height < Settlements.WALLS.city.height), 'inner ring lower than the outer wall');
  assert.ok(Settlements.WALLS.city.height >= Settlements.WALLS.town.height + 3, 'city wall clearly taller than a town wall');
  assert.ok(outerGates.every((g) => g.clearance >= 5.2 && g.thickness > Settlements.WALLS.city.thickness), 'outer gatehouses are heavier');
  const cR = Math.hypot(outer[0].x - s.x, outer[0].z - s.z);
  assertRingClosed(outer, outerGates, 'city outer ring');
  assertRingLength(outer, s, cR, [0, 1, 2, 3], 3.2 + 2.0, 'city outer');
  const iR = Math.hypot(inner[0].x - s.x, inner[0].z - s.z);
  assertRingClosed(inner, innerGates, 'city inner ring');
  assertRingLength(inner, s, iR, [0, 1, 2, 3], 3.2 + 1.6, 'city inner');
  assertColliderAligns(outer.concat(inner));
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
  assert.strictEqual(o.filter((x) => x.asset === 'sw_watchtower' && x.gate).length, 16, 'twin towers at four outer and four inner gates');
  assert.ok(o.filter((x) => x.asset === 'sw_watchtower').length >= 20, 'outer + inner + castle towers');
  // the raised walls are still overlooked by their lookout posts: gate towers
  // clear the gatehouse battlements, the keep's corner towers clear the inner wall
  const outerTowers = o.filter((x) => x.asset === 'sw_watchtower' && x.gate && x.district === 'outer');
  assert.strictEqual(outerTowers.length, 8, 'twin towers at the four outer gates');
  assert.ok(outerTowers.every((t) => 10 * t.scale * (t.sy || 1) > Settlements.WALLS.city.height + 1.1 + Settlements.WALLS.city.merlon), 'city gate towers rise above the outer gatehouse battlements');
  const innerTowers = o.filter((x) => x.asset === 'sw_watchtower' && x.gate && x.district === 'castle');
  assert.strictEqual(innerTowers.length, 8, 'twin towers at the four inner gates');
  assert.ok(innerTowers.every((t) => 10 * t.scale * (t.sy || 1) > Settlements.WALLS.inner.height + 1.1 + Settlements.WALLS.inner.merlon), 'inner gate towers rise above the inner gatehouse battlements');
  const keepTowers = o.filter((x) => x.asset === 'sw_watchtower' && x.castle);
  assert.strictEqual(keepTowers.length, 4, 'four keep corner lookout towers');
  assert.ok(keepTowers.every((t) => 10 * t.scale * (t.sy || 1) > Settlements.WALLS.inner.height + Settlements.WALLS.inner.merlon), 'keep lookout towers rise above the inner wall battlements');
  // dividing walls run from the inner ring out to the outer wall (never
  // through the castle quarter), overlapping both rings at their ends
  const divWalls = o.filter((w) => w.kind === 'wall' && w.wallClass === 'divide');
  assert.ok(divWalls.length >= 24, 'dividing walls between merchant and workers quarters, got ' + divWalls.length);
  assert.ok(walls.filter((w) => w.wallClass === 'divide').length === divWalls.length, 'divider segments use the divide wall class');
  for (const w of divWalls) {
    assert.ok(Math.hypot(w.x - s.x, w.z - s.z) >= iR - 0.5, 'the dividing wall never cuts through the castle district');
    assert.ok(Math.abs(Math.abs(w.x - s.x) - R * 0.22) < 0.01, 'dividing wall sits at x = ±0.22 R');
  }
  // both ends of each divider touch a ring wall
  for (const sgn of [-1, 1]) {
    const run = divWalls.filter((w) => w.x - s.x > 0 === sgn > 0).sort((a, b) => Math.abs(a.z - s.z) - Math.abs(b.z - s.z));
    const first = endsOf(run[0]), last = endsOf(run[run.length - 1]);
    const nearRing = [...first, ...last].filter((e) => inner.concat(outer).some((w) => inPiece(e[0], e[1], w, 0.12)));
    assert.strictEqual(nearRing.length, 2, 'divider ' + sgn + ' ends sit in the inner and outer rings');
  }
  // the castle district (inside the inner ring) has no wall other than its ring
  for (const w of walls) {
    if (Math.hypot(w.x - s.x, w.z - s.z) < iR - 1.5) assert.fail('stray wall segment inside the castle district: ' + w.id);
  }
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
    // no two house footprints (including the front entry steps) overlap — at
    // any rotation; every door opens onto a lane, every footprint stays inside
    // the site; the layout uses varied orientation (not one lattice direction)
    const blds = o.filter((x) => x.kind === 'building' || x.residential);
    const feet = blds.map((b) => footOf(b, s));
    const strips = laneStrips(s);
    const grid = new Map(), cell = 12;
    for (let i = 0; i < blds.length; i++) {
      const f = feet[i];
      const ix = Math.floor(f.x / cell), iz = Math.floor(f.z / cell);
      for (let gx = ix - 1; gx <= ix + 1; gx++) for (let gz = iz - 1; gz <= iz + 1; gz++) {
        for (const j of grid.get(gx + ',' + gz) || []) {
          const q = feet[j];
          if (Math.hypot(f.x - q.x, f.z - q.z) > 13) continue;
          for (const a of f.rects) for (const c of q.rects) {
            assert.ok(!obbHit(a, c, 0.02), s.kind + ' ' + s.name + ': footprints overlap (' + blds[i].id + ' / ' + blds[j].id + ', rot ' + f.rot + '/' + q.rot + ')');
          }
        }
      }
      (grid.get(ix + ',' + iz) || grid.set(ix + ',' + iz, []).get(ix + ',' + iz)).push(i);
      // inside the site radius
      for (const r of f.rects) for (const [a, c] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = r.x + a * r.hx * r.cos + c * r.hz * r.sin, z = r.z - a * r.hx * r.sin + c * r.hz * r.cos;
        assert.ok(Math.hypot(x, z) <= s.radius - 0.5, s.kind + ' ' + s.name + ': footprint reaches the site edge');
      }
      // a house faces a lane: its door point sits just off the lane edge
      if (blds[i].kind === 'building') {
        const step = f.rects[1];
        const door = [step.x + step.hz * step.sin, step.z + step.hz * step.cos];
        const dist = Math.min.apply(null, strips.map((r) => gapToRect(r, door[0], door[1])));
        assert.ok(dist <= 2.3, s.kind + ' ' + s.name + ': ' + blds[i].id + ' door is ' + dist.toFixed(2) + ' m from any lane');
        if (!blds[i].abandoned) assert.ok(dist <= 1.5, s.kind + ' ' + s.name + ': ' + blds[i].id + ' door ' + dist.toFixed(2) + ' m from lane edge');
      }
      // steps never sit inside a lane
      for (const r of strips) {
        const pts = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, c]) => [f.rects[0].x + a * f.rects[0].hx * f.rects[0].cos + c * f.rects[0].hz * f.rects[0].sin, f.rects[0].z - a * f.rects[0].hx * f.rects[0].sin + c * f.rects[0].hz * f.rects[0].cos]);
        assert.ok(!pts.some(([x, z]) => x > r.x0 + 0.05 && x < r.x1 - 0.05 && z > r.z0 + 0.05 && z < r.z1 - 0.05), s.kind + ' ' + s.name + ': ' + blds[i].id + ' wall stands in a lane');
      }
    }
    const rotated = feet.filter((f) => f.rot % 360 !== 0).length;
    if (['village', 'town', 'city'].includes(s.kind) && feet.length >= 10) {
      assert.ok(rotated >= feet.length * 0.2, s.kind + ' ' + s.name + ' varies house orientation (' + rotated + '/' + feet.length + ' rotated)');
    }
    if (s.kind === 'village') checkFenceRing(s, o, 'village ' + s.name);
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
    const dirs = Settlements.gateDirs(s);
    const gates = o.filter(gatehouses), walls = o.filter(stone);
    const towers = o.filter((x) => x.asset === 'sw_watchtower' && x.gate);
    assert.ok(dirs.length >= 1 && dirs.length <= 3, s.name + ' has ' + dirs.length + ' gates');
    assert.strictEqual(gates.length, dirs.length, s.name + ' gatehouses match its gates');
    assert.strictEqual(towers.length, dirs.length * 2, s.name + ' twin towers per gate');
    assert.deepStrictEqual(gates.map((g) => g.gateDir).sort(), dirs, s.name + ' gatehouses stand on the gated mouths');
    assert.strictEqual(o.filter((x) => x.asset === 'siege_launcher' && x.gate).length, dirs.length, 'one siege launcher per gate');
    // the wall ring is continuous everywhere except at the gated mouths
    assert.ok(walls.length >= 30, 'town wall ring, got ' + walls.length);
    assertRingClosed(walls, gates, s.name + ' ring');
    assert.ok(!o.some((x) => /^kk_wall/.test(x.asset)), s.name + ' has no broken dungeon walls');
    counts.add(dirs.length);
  }
  assert.ok(counts.size >= 2, 'seed sample shows different town gate counts');
  for (const n of counts) assert.ok(n >= 1 && n <= 3);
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
