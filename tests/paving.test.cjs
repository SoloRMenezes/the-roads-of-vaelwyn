// Settlement paving — pure data check.
// Verifies the procedural paving pipeline in src/world.js: street lanes carry
// the right material per settlement kind (cobblestone for towns/cities,
// dirt/gravel for smaller and abandoned sites), houses get door→street paths
// that start at the door and never cut through another house, lane mouths link
// to the external road network (through a gate for walled sites), surface()
// reports paving as stone (so grass never grows through it), and chunks
// receive every paving segment that crosses them.
const assert = require('node:assert');
const { generate, CHUNK } = require('../src/world.js');
const Settlements = require('../src/settlements.js');

const SEED = 14281;
const a = generate({ seed: SEED, radius: 1, auto: false });
const b = generate({ seed: SEED, radius: 1, auto: false });
const G = a.geo;
const wrap = G.wrap, wrapDelta = G.wrapDelta;

const PAVER = {
  city: 'cobblestone', town: 'cobblestone',
  village: 'cobblestone', hamlet: 'dirt', inn: 'dirt',
  abandoned_city: 'dirt', abandoned_town: 'dirt', abandoned_village: 'dirt', abandoned_hamlet: 'dirt'
};
const S = 0.98;
const doorPoint = (o) => {
  const r = ((o.rotation || 0) * Math.PI) / 180;
  const D = Math.max(4.4, o.depth || 4.8);
  return { x: o.x + Math.sin(r) * (D * S / 2 + 1.0), z: o.z + Math.cos(r) * (D * S / 2 + 1.0) };
};
const toLocal = (o, x, z) => {
  const r = ((o.rotation || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const dx = x - o.x, dz = z - o.z;
  return [dx * c - dz * s, dx * s + dz * c];
};
// does segment p→q (wrapped world coords) cross the footprint of house o (padded)?
function crossesHouse(ax, az, bx, bz, o, pad) {
  const W = Math.max(5.2, o.width || 6), D = Math.max(4.4, o.depth || 4.8);
  const hx = W * S / 2 + 0.35 + pad, hz = D * S / 2 + 0.3 + pad;
  const [p0x, p0z] = toLocal(o, ax, az);
  const [p1x, p1z] = toLocal(o, bx, bz);
  let t0 = 0, t1 = 1;
  const dx = p1x - p0x, dz = p1z - p0z;
  const P = [-dx, dx, -dz, dz], Q = [p0x + hx, hx - p0x, p0z + hz, hz - p0z];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(P[i]) < 1e-9) { if (Q[i] < 0) return false; continue; }
    const r = Q[i] / P[i];
    if (P[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t1 - t0 >= 0;
}
const nearestOnSeg = (px, pz, ax, az, bx, bz) => {
  const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2));
  return { x: ax + vx * t, z: az + vz * t };
};
const distW = (x1, z1, x2, z2) => Math.hypot(wrapDelta(x1, x2), wrapDelta(z1, z2));

// ---- collect a sample of global sites of every kind ----------------------
const samples = {};
for (let cz = -22; cz <= 8; cz++) for (let cx = -8; cx <= 12; cx++) {
  const s = G.siteInCell(cx, cz);
  if (!s || s.home || !PAVER[s.kind]) continue;
  if ((samples[s.kind] || []).length >= 2) continue;
  (samples[s.kind] = samples[s.kind] || []).push(s);
}
for (const kind of Object.keys(PAVER)) assert.ok(samples[kind] && samples[kind].length, 'sample site for ' + kind);

let totalDoors = 0, totalLinks = 0, totalLanes = 0, totalPathsInChunks = 0, walledLinks = 0;

for (const kind of Object.keys(PAVER)) {
  for (const site of samples[kind]) {
    const segs = a.sitePaving(site);
    const segs2 = b.sitePaving(b.geo.siteInCell(site.cx, site.cz));
    assert.strictEqual(JSON.stringify(segs), JSON.stringify(segs2), kind + ' paving must be deterministic');

    const lanes = segs.filter((s) => !s.door && !s.link);
    const doors = segs.filter((s) => s.door);
    const links = segs.filter((s) => s.link);
    totalLanes += lanes.length; totalDoors += doors.length; totalLinks += links.length;

    // lanes: every siteLanes entry is present with its material
    const baseLanes = Settlements.siteLanes(site);
    assert.ok(lanes.length >= baseLanes.length, kind + ' keeps all street lanes');
    for (const l of lanes) assert.strictEqual(l.surface, PAVER[kind], kind + ' lane material');
    if (kind === 'town' || kind === 'city' || kind === 'village') {
      assert.ok(lanes.some((l) => l.surface === 'cobblestone'), kind + ' streets are cobblestone');
    } else {
      assert.ok(lanes.every((l) => l.surface === 'dirt'), kind + ' lanes are dirt/gravel');
    }

    const objs = a.siteObjects(site);
    const blds = objs.filter((o) => o.kind === 'building');
    const byId = new Map(blds.map((o) => [o.id, o]));

    if (kind.startsWith('abandoned')) {
      assert.strictEqual(doors.length, 0, 'abandoned sites add no new door paths');
    }

    // door→street paths
    for (const d of doors) {
      assert.strictEqual(d.surface, PAVER[kind], 'door path material matches its settlement');
      const o = byId.get(d.building);
      assert.ok(o, 'door path names an existing house, got ' + d.building);
      assert.ok(!o.abandoned, 'no door paths on abandoned houses');
      const dp = doorPoint(o);
      assert.ok(distW(d.a[0], d.a[1], dp.x, dp.z) < 0.05, d.id + ' starts at the house door');
      const len = distW(d.a[0], d.a[1], d.b[0], d.b[1]);
      assert.ok(len >= 0.4 && len <= 14.01, d.id + ' length ' + len.toFixed(2) + ' should be a short footpath');
      // ends at the edge of a street (within its half-width of some lane centreline)
      let onStreet = false;
      for (const l of baseLanes) {
        const q = nearestOnSeg(d.b[0], d.b[1], l.a[0], l.a[1], l.b[0], l.b[1]);
        if (distW(d.b[0], d.b[1], q.x, q.z) <= l.width / 2 + 0.05) { onStreet = true; break; }
      }
      assert.ok(onStreet, d.id + ' must end on a street edge');
      // never crosses any other house (independent footprint test)
      for (const other of blds) {
        if (other.id === o.id) continue;
        if (distW(other.x, other.z, d.a[0], d.a[1]) > 24) continue;
        assert.ok(!crossesHouse(d.a[0], d.a[1], d.b[0], d.b[1], other, 0.4),
          d.id + ' cuts through house ' + other.id);
      }
      // and never crosses its own house
      assert.ok(!crossesHouse(d.a[0], d.a[1], d.b[0], d.b[1], o, 0.05), d.id + ' cuts through its own house');
      // surface() reports paving so grass tufts skip it
      for (const t of [0.15, 0.5, 0.85]) {
        const px = d.a[0] + (d.b[0] - d.a[0]) * t, pz = d.a[1] + (d.b[1] - d.a[1]) * t;
        assert.strictEqual(a.surface(px, pz), 'stone', d.id + ' midpoint surface must be stone');
      }
      assert.ok(a.pavingAt((d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2), 'pavingAt finds the path');
    }

    // lane-mouth → external-road links
    for (const l of links) {
      assert.strictEqual(l.surface, PAVER[kind], 'connector material matches its settlement');
      assert.ok(l.width >= 2.4 && l.width <= 3.8, 'connector width sensible');
    }
    // every connector chain starts at a lane mouth and ends on the road network
    const chains = new Map();
    for (const l of links) {
      const base = l.id.replace(/-\d+$/, '');
      if (!chains.has(base)) chains.set(base, []);
      chains.get(base).push(l);
    }
    for (const [base, parts] of chains) {
      const first = parts[0];
      let mouth = null, bestD = 1e9;
      for (const l of lanes) for (const k of ['a', 'b']) {
        const d = distW(l[k][0], l[k][1], first.a[0], first.a[1]);
        if (d < bestD) { bestD = d; mouth = l; }
      }
      assert.ok(mouth && bestD < 0.05, base + ' starts at a lane mouth');
      const last = parts[parts.length - 1];
      const ends = [last.a, last.b];
      let roadD = Infinity;
      for (const e of ends) { const r = G.roadAt(e[0], e[1]); if (r) roadD = Math.min(roadD, r.dist); }
      assert.ok(roadD <= 0.5, base + ' ends on the continental road network, got ' + roadD);
      // no connector runs through a house
      for (const p of parts) for (const o of blds) {
        if (distW(o.x, o.z, p.a[0], p.a[1]) > 70) continue;
        assert.ok(!crossesHouse(p.a[0], p.a[1], p.b[0], p.b[1], o, 0.3), p.id + ' cuts through house ' + o.id);
      }
      if (kind === 'town' || kind === 'city') {
        walledLinks++;
        // the mouth sits on a gate axis (cardinal direction) and that direction has a gate
        const dx = wrapDelta(site.x, first.a[0]), dz = wrapDelta(site.z, first.a[1]);
        const q = ((Math.round(Math.atan2(dz, dx) / (Math.PI / 2)) % 4) + 4) % 4;
        assert.ok(Settlements.gateDirs(site).indexOf(q) >= 0, base + ' leaves through a gate');
        assert.ok(Math.abs(dx) < 0.5 || Math.abs(dz) < 0.5, base + ' mouth is on a cardinal lane axis');
      }
    }

    // chunks receive the paving: sample door paths and check lanesForChunk covers them
    for (const d of doors.slice(0, 6)) {
      const px = d.a[0] + (d.b[0] - d.a[0]) * 0.5, pz = d.a[1] + (d.b[1] - d.a[1]) * 0.5;
      const cxc = Math.floor(wrap(px) / CHUNK), czc = Math.floor(wrap(pz) / CHUNK);
      let hit = false;
      for (let dx = -1; dx <= 1 && !hit; dx++) for (let dz = -1; dz <= 1 && !hit; dz++) {
        for (const piece of a.lanesForChunk(cxc + dx, czc + dz)) {
          if (!piece.door) continue;
          const q = nearestOnSeg(px, pz, piece.a[0], piece.a[1], piece.b[0], piece.b[1]);
          if (distW(px, pz, q.x, q.z) <= piece.width / 2 && piece.surface === d.surface) hit = true;
        }
      }
      assert.ok(hit, d.id + ' is delivered to the chunks it crosses');
      totalPathsInChunks++;
    }
  }
}

assert.ok(totalLanes >= 20 && totalDoors >= 100 && totalLinks >= 10,
  'expected real paving coverage, got lanes=' + totalLanes + ' doors=' + totalDoors + ' links=' + totalLinks);
assert.ok(walledLinks > 0, 'walled towns/cities connect a gate to the external road');
assert.ok(totalPathsInChunks > 20, 'door paths reach chunk builders');

// ---- lanesForChunk: every street lane reaches the chunks it crosses ------
{
  const city = samples.city[0];
  const lanes = Settlements.siteLanes(city);
  const ccx = Math.floor(wrap(city.x) / CHUNK), ccz = Math.floor(wrap(city.z) / CHUNK);
  let pieces = 0;
  const covered = new Set();
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
    for (const p of a.lanesForChunk(ccx + dx, ccz + dz)) {
      pieces++;
      // each piece stays inside its chunk (with a small pad for the ribbon edge)
      const x0 = (ccx + dx) * CHUNK, z0 = (ccz + dz) * CHUNK;
      const pad = p.width + 5;
      for (const pt of [p.a, p.b]) {
        assert.ok(pt[0] >= x0 - pad && pt[0] <= x0 + CHUNK + pad && pt[1] >= z0 - pad && pt[1] <= z0 + CHUNK + pad,
          'lane piece ' + p.id + ' stays near its chunk');
      }
      if (!p.door && !p.link && /-lane-/.test(p.id)) covered.add(p.id.split('@')[0]);
      assert.ok(Number.isFinite(p.sA) && Number.isFinite(p.sB));
    }
  }
  assert.ok(pieces > 40, 'a city delivers many paving pieces, got ' + pieces);
  // a global settlement inside the 4.2 km home radius still renders its paving
  // (the renderer paints ribbons only from lanesForChunk): find such a site and
  // require its lanes in the chunks around it
  let inAnnulus = null;
  for (let cz = -40; cz <= 40 && !inAnnulus; cz++) for (let cx = -40; cx <= 40 && !inAnnulus; cx++) {
    const s = G.siteInCell(cx, cz);
    if (!s || s.home || s.kind === 'inn' || s.kind === 'ruin') continue;
    const d = a.torusDistance(0, 0, s.x, s.z);
    if (d > 1000 && d < 4200 && a.sitePaving(s).some((p) => /-lane-/.test(p.id) && !p.back)) inAnnulus = s;
  }
  if (inAnnulus) {
    const s = inAnnulus, qx = Math.floor(wrap(s.x) / CHUNK), qz = Math.floor(wrap(s.z) / CHUNK);
    const got = new Set();
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
      for (const p of a.lanesForChunk(qx + dx, qz + dz)) if (/-lane-/.test(p.id) && !p.door && !p.link) got.add(p.id.split('@')[0]);
    }
    const want = a.sitePaving(s).filter((p) => /-lane-/.test(p.id) && !p.back && !p.link && !p.door);
    assert.ok(want.length > 0 && want.every((p) => got.has(p.id)), 'site ' + s.id + ' inside the home radius delivers its lanes to chunks (got ' + got.size + ')');
  }
  for (const l of lanes) {
    const x = Math.floor((l.a[0] + l.b[0]) / (2 * CHUNK));
    const z = Math.floor((l.a[1] + l.b[1]) / (2 * CHUNK));
    assert.ok(a.lanesForChunk(x, z).some(p => p.id.split('@')[0] === l.id), 'lane reaches its midpoint chunk: ' + l.id);
  }
  // material in chunks matches the site
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    for (const p of a.lanesForChunk(ccx + dx, ccz + dz)) {
      assert.ok(p.surface === 'cobblestone' || p.surface === 'dirt', 'known paving material');
      if (/lane-x|lane-z/.test(p.id)) assert.strictEqual(p.surface, PAVER[city.kind]);
    }
  }
}

// ---- Hollowmere: home town houses get door paths to the great roads -------
{
  const home = [];
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
    for (const o of a.chunkData(cx, cz).objects) if (o.kind === 'building') home.push(o);
  }
  assert.ok(home.length >= 20, 'Hollowmere houses are in its chunks');
  const homeDoors = new Map();
  for (let cx = -2; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
    for (const p of a.lanesForChunk(cx, cz)) {
      if (!p.door || !p.id.startsWith('home-')) continue;
      homeDoors.set(p.id.split('@')[0], p);
    }
  }
  assert.ok(homeDoors.size >= 16, 'Hollowmere houses get paved door paths, got ' + homeDoors.size);
  for (const p of homeDoors.values()) {
    assert.strictEqual(p.surface, 'cobblestone');
    const mx = (p.a[0] + p.b[0]) / 2, mz = (p.a[1] + p.b[1]) / 2;
    assert.strictEqual(a.surface(mx, mz), 'stone', p.id + ' is stone under foot');
  }
  // and every door path starts at one of the home houses' doors
  for (const p of homeDoors.values()) {
    let ok = false;
    for (const o of home) {
      const dp = doorPoint(o);
      // the piece may be clipped at a chunk seam, so the door is at most one path-length away
      if (distW(dp.x, dp.z, p.a[0], p.a[1]) < 14.5 || distW(dp.x, dp.z, p.b[0], p.b[1]) < 14.5) { ok = true; break; }
    }
    assert.ok(ok, p.id + ' belongs to a Hollowmere door path');
  }
}

// ---- surface(): grass suppression only on real paving, not open ground ----
{
  const village = samples.village[0];
  // a point well outside every settlement and road is still organic somewhere
  const far = { x: village.x + 140, z: village.z + 140 };
  assert.notStrictEqual(a.surface(far.x, far.z), 'stone', 'paving does not leak outside settlements');
  // lanes in far settlements are stone under foot (no grass through paving)
  for (const l of Settlements.siteLanes(village)) {
    const mx = (l.a[0] + l.b[0]) / 2, mz = (l.a[1] + l.b[1]) / 2;
    assert.strictEqual(a.surface(mx, mz), 'stone', l.id + ' lane centre is paved');
  }
}

// ---- reload keeps paving deterministic -----------------------------------
{
  const city = samples.city[0];
  const before = JSON.stringify(a.sitePaving(city));
  a.reload();
  assert.strictEqual(JSON.stringify(a.sitePaving(city)), before, 'reload rebuilds identical paving');
}

console.log('PASS: paving — lanes by settlement kind, ' + totalDoors + ' door paths, ' + totalLinks + ' road links, ' +
  totalPathsInChunks + ' chunk-written paths, ' + walledLinks + ' gate aprons, grass suppressed');
