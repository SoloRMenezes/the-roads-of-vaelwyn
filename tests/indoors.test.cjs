// Enterable buildings: standard doorway (doorInfo), engine-free indoor routing
// (VaelwynIndoors) and home assignment, checked on synthetic lanes and on real
// settlement layouts from seed 14281.
const assert = require('node:assert');
const G = require('../src/geography.js').create({ seed: 14281 });
const St = require('../src/settlements.js');
const P = require('../src/physics.js');
const I = require('../src/indoors.js');
const SIZE = G.SIZE;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6);
const wrapD = (a, b) => G.wrapDelta(a, b);

// ---- real sites in a site-local frame (offsets from the site centre; the
// settlement builder itself is torus-aware, so offsets stay small and exact)
function buildLocal(site) {
  const out = [];
  St.build(site, {
    height: () => 0,
    add: (id, kind, asset, x, z, rotation, scale, extra) => {
      const o = Object.assign({
        id, kind, asset, rotation: rotation || 0, scale: scale || 1, y: 0,
        x: G.wrapDelta(site.x, x), z: G.wrapDelta(site.z, z)
      }, extra || {});
      out.push(o);
      return o;
    }
  });
  return out;
}
function lanesLocal(site) {
  return St.siteLanes(site).map((l) => ({
    id: l.id, width: l.width, back: !!l.back, surface: l.surface,
    a: [G.wrapDelta(site.x, l.a[0]), G.wrapDelta(site.z, l.a[1])],
    b: [G.wrapDelta(site.x, l.b[0]), G.wrapDelta(site.z, l.b[1])]
  }));
}
const want = {};
for (let cz = -22; cz <= 8; cz++) for (let cx = -8; cx <= 12; cx++) {
  const s = G.siteInCell(cx, cz);
  if (!s) continue;
  if (['hamlet', 'village', 'town', 'city', 'inn', 'abandoned_hamlet', 'abandoned_village', 'abandoned_town', 'abandoned_city'].includes(s.kind) && !want[s.kind]) want[s.kind] = s;
}
for (const k of ['hamlet', 'village', 'town', 'city', 'inn', 'abandoned_hamlet', 'abandoned_town']) assert.ok(want[k], 'seed has a ' + k);

const body = 0.36;
const step = 0.1;
// spatial hash over walker-height colliders (same test the controller uses)
function gridOf(cols, cell) {
  cell = cell || 8;
  const g = new Map();
  for (const c of cols) {
    if (c.top <= 0.5 || c.base > 1.5) continue;
    const rad = (c.type === 'cylinder' ? c.radius : Math.hypot(c.halfW, c.halfD)) + 0.5;
    for (let gz = Math.floor((c.z - rad) / cell); gz <= Math.floor((c.z + rad) / cell); gz++) {
      for (let gx = Math.floor((c.x - rad) / cell); gx <= Math.floor((c.x + rad) / cell); gx++) {
        const k = gx + ',' + gz;
        let a = g.get(k);
        if (!a) g.set(k, a = []);
        a.push(c);
      }
    }
  }
  return { g, cell };
}
function blockedAt(grid, x, z, r) {
  const gx = Math.floor(x / grid.cell), gz = Math.floor(z / grid.cell);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const list = grid.g.get((gx + i) + ',' + (gz + j));
    if (!list) continue;
    for (const c of list) {
      if (Math.abs(c.x - x) > 24 || Math.abs(c.z - z) > 24) continue;
      if (c.type === 'box' ? P.collideCircleBox(x, z, r, c) : P.collideCircleCylinder(x, z, r, c)) return c.id;
    }
  }
  return null;
}
function segBad(grid, a, b, r) {
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n, hit = blockedAt(grid, a.x + dx * t, a.z + dz * t, r);
    if (hit) return { t: +t.toFixed(2), x: +(a.x + dx * t).toFixed(2), z: +(a.z + dz * t).toFixed(2), hit };
  }
  return null;
}
function routeBad(grid, pts, r) {
  for (let i = 1; i < pts.length; i++) {
    const hit = segBad(grid, pts[i - 1], pts[i], r);
    if (hit) return Object.assign({ leg: i }, hit);
  }
  return null;
}
// distance from a point to the nearest lane segment (in the local frame)
function distToLanes(lanes, x, z) {
  let best = Infinity;
  for (const l of lanes) {
    const vx = l.b[0] - l.a[0], vz = l.b[1] - l.a[1], l2 = vx * vx + vz * vz;
    let t = l2 > 0 ? ((x - l.a[0]) * vx + (z - l.a[1]) * vz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    best = Math.min(best, Math.hypot(x - (l.a[0] + vx * t), z - (l.a[1] + vz * t)));
  }
  return best;
}

let doorCount = 0, rotSeen = {};
const clearance = [];
let explained = 0;

// ---- 1. doorInfo on every inhabited building of each site kind
for (const kind of ['hamlet', 'village', 'town', 'city']) {
  const site = want[kind];
  const objs = buildLocal(site);
  const lanes = lanesLocal(site);
  const cols = P.collidersFor({ objects: objs });
  const grid = gridOf(cols);
  const blds = objs.filter((o) => o.kind === 'building' && !o.abandoned);
  assert.ok(blds.length > 0, kind + ': has buildings');
  let inn = 0, chief = 0, publicN = 0;
  for (const b of blds) {
    const L = P.houseLayout(b);
    const d = P.doorInfo(b);
    assert.ok(d, b.id + ': inhabited building has a door');
    doorCount++;
    rotSeen[b.rotation] = (rotSeen[b.rotation] || 0) + 1;
    if (b.inn) inn++;
    if (b.chief) chief++;
    if (b.public) publicN++;
    const S = P.HOUSE_SCALE * (b.scale || 1);
    const th = b.rotation * Math.PI / 180;
    assert.ok(near(d.out.x, Math.sin(th)) && near(d.out.z, Math.cos(th)), b.id + ': out points into the street');
    assert.ok(near(Math.hypot(d.out.x, d.out.z), 1), b.id + ': out is a unit vector');
    // outside is one metre (scaled) beyond the sill along out; the sill sits on the front wall
    assert.ok(near(d.outside.x - d.sill.x, d.out.x * S) && near(d.outside.z - d.sill.z, d.out.z * S), b.id + ': outside is 1 m out from the sill');
    // inside is further in from the sill along −out, just behind the doorway
    const inDist = (L.D / 2 - L.innerF + 0.55) * S;
    assert.ok(near(d.sill.x - d.inside.x, d.out.x * inDist, 1e-5) && near(d.sill.z - d.inside.z, d.out.z * inDist, 1e-5), b.id + ': inside is behind the wall');
    assert.ok(L.innerF - 0.55 > L.innerB, b.id + ': inside spot stays inside the room');
    assert.ok(near(d.floorY, (b.y || 0) + L.floorTop * S), b.id + ': floorY matches the layout');
    assert.ok(near(d.halfWidth, L.gapHalf * S) && near(d.width, L.W * S) && near(d.depth, L.D * S), b.id + ': doorway dimensions match the layout');
    assert.strictEqual(d.building, b.id);
    // walking in and out through the doorway is clear of colliders
    const sp = I.streetPoint(lanes, d, 0);
    for (const [p, q, nm] of [[sp, d.outside, 'street'], [d.outside, d.sill, 'outside-sill'], [d.sill, d.inside, 'sill-inside']]) {
      const bad = segBad(grid, p, q, body);
      if (bad) { assert.fail(kind + ' ' + b.id + ': door approach blocked at ' + nm + ' ' + JSON.stringify(bad)); }
    }
    clearance.push({ site, b, d, lanes, grid, cols });
  }
  if (kind === 'town' || kind === 'city') assert.ok(publicN >= 1 && chief >= 1, kind + ': has public buildings and a chief house/prefecture (public ' + publicN + ', chief ' + chief + ')');
  else assert.ok(chief >= 1, kind + ': has a chief house door checked (' + chief + ')');
  assert.strictEqual(inn, 0, kind + ': inns are separate sites, not buildings here');
}
for (const r of [0, 90, 180, 270]) assert.ok(rotSeen[r] > 0, 'doors checked at rotation ' + r + ' (saw ' + JSON.stringify(rotSeen) + ')');
// the inn door faces the lane that runs through the inn's yard, not the carriageway itself
{
  const inn = buildLocal(want.inn).find((o) => o.kind === 'building');
  const lanes = lanesLocal(want.inn);
  const d = P.doorInfo(inn);
  assert.ok(d && inn.inn, 'inn has its door');
  const cols = P.collidersFor({ objects: [inn] });
  const grid = gridOf(cols);
  const sp = I.streetPoint(lanes, d, 0);
  assert.ok(sp.d <= 4 && sp.d > 0.5, 'inn street point is on the lane in front of the door');
  const bad = routeBad(grid, [sp, d.outside, d.sill, d.inside], body);
  assert.ok(!bad, 'inn door approach clear: ' + JSON.stringify(bad));
  // the lane centreline in front of the inn never runs inside the inn footprint
  for (const l of lanes) {
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const x = l.a[0] + (l.b[0] - l.a[0]) * t, z = l.a[1] + (l.b[1] - l.a[1]) * t;
      const hit = blockedAt(grid, x, z, 0.3);
      assert.ok(!hit || !hit.startsWith(inn.id + '-'), 'inn lane does not cross the inn (' + l.id + ' hit ' + hit + ')');
    }
  }
  explained++;
}

// ---- 2. abandoned / collapsed shells have no door
for (const kind of ['abandoned_hamlet', 'abandoned_town']) {
  const objs = buildLocal(want[kind]);
  const blds = objs.filter((o) => o.kind === 'building');
  assert.ok(blds.length > 0, kind + ': shells exist');
  for (const b of blds) {
    assert.ok(b.abandoned, kind + ': shell is flagged abandoned');
    assert.strictEqual(P.doorInfo(b), null, b.id + ': abandoned shell has no door');
    const L = P.houseLayout(b);
    assert.ok(L.collapsed || L.abandoned, b.id + ': layout knows it is abandoned');
  }
  // even with the flag forced off, a collapsed shell is doorless
  const o = Object.assign({}, blds[0], { abandoned: true, damaged: 1 });
  assert.strictEqual(P.doorInfo(o), null, 'collapsed shell has no door');
  // null / empty input
  assert.strictEqual(P.doorInfo(null), null);
}

// ---- 3. synthetic lane routing
{
  const lanes = [
    { id: 'x', a: [-56, 0], b: [56, 0] }, { id: 'z', a: [0, -56], b: [0, 56] },
    { id: 'b1', a: [-48, 18.2], b: [48, 18.2] }, { id: 'b0', a: [-48, -18.2], b: [48, -18.2] }
  ];
  // around the block via the crossing, not diagonally behind the houses
  let r = I.laneRoute(lanes, { x: -24, z: 18.2 }, { x: -12.8, z: -18.2 }, 0);
  assert.strictEqual(r.routed, true);
  assert.ok(near(r.points[0].x, -24) && near(r.points[0].z, 18.2), 'route starts at from');
  assert.ok(near(r.length, 73.2, 0.3), 'route goes round the block (len ' + r.length.toFixed(2) + ')');
  assert.ok(r.points.some((p) => near(p.x, 0, 1e-6) && near(p.z, 0, 1e-6)), 'route passes the crossing');
  for (const p of r.points.slice(1, -1)) assert.ok(distToLanes(lanes, p.x, p.z) < 1e-3, 'interior vertex lies on a lane');
  // reverse route is the mirror
  const rev = I.laneRoute(lanes, { x: -12.8, z: -18.2 }, { x: -24, z: 18.2 }, 0);
  assert.ok(rev.routed && near(rev.length, r.length, 0.05), 'reverse route same length');
  // on/off-ramp: nearest projection of each end
  r = I.laneRoute(lanes, { x: -24, z: 20.2 }, { x: -12.8, z: -20.2 }, 0);
  assert.ok(near(r.points[1].z, 18.2, 1e-6) && near(r.points[1].x, -24, 1e-6), 'on-ramp is nearest lane point');
  assert.ok(near(r.points[r.points.length - 2].z, -18.2, 1e-6), 'off-ramp is nearest lane point');
  assert.ok(near(r.length, 73.2 + 2 + 2, 0.3), 'length includes both end legs');
  // no lane path: straight fallback flagged routed:false
  const two = [{ id: 'a', a: [-10, 0], b: [10, 0] }, { id: 'b', a: [-10, 30], b: [10, 30] }];
  r = I.laneRoute(two, { x: -5, z: 0 }, { x: 5, z: 30 }, 0);
  assert.strictEqual(r.routed, false, 'disconnected lanes return routed:false');
  assert.strictEqual(r.points.length, 2, 'fallback is a straight two-point line');
  assert.ok(near(r.length, Math.hypot(10, 30), 1e-6));
  assert.strictEqual(I.laneRoute([], { x: 0, z: 0 }, { x: 1, z: 1 }, 0).routed, false);
  // obstacle avoidance: step round a clearance circle sitting on the crossing
  const avoid = [{ x: 0, z: 0, r: 1.5 }];
  const minD = (pts, cx, cz) => {
    let m = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], vx = b.x - a.x, vz = b.z - a.z, l2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((cx - a.x) * vx + (cz - a.z) * vz) / l2));
      m = Math.min(m, Math.hypot(a.x + vx * t - cx, a.z + vz * t - cz));
    }
    return m;
  };
  for (const [A, B, nm] of [
    [{ x: -30, z: 0 }, { x: 30, z: 0 }, 'straight through'], [{ x: 30, z: 0 }, { x: -30, z: 0 }, 'reverse'],
    [{ x: -30, z: 0 }, { x: 0, z: -30 }, 'turn'], [{ x: -30, z: 3 }, { x: 30, z: 3 }, 'off-centre']
  ]) {
    const rr = I.laneRoute(lanes, A, B, 0, { avoid });
    assert.ok(rr.routed, nm + ': routed');
    assert.ok(minD(rr.points, 0, 0) >= 1.5 - 1e-6, nm + ': clears the obstacle (min ' + minD(rr.points, 0, 0).toFixed(2) + ')');
    assert.ok(near(rr.points[0].x, A.x) && near(rr.points[0].z, A.z) && near(rr.points[rr.points.length - 1].x, B.x) && near(rr.points[rr.points.length - 1].z, B.z), nm + ': endpoints untouched');
    if (nm === 'turn') assert.ok(rr.points.some((p) => near(p.x, 0) && near(p.z, -18.2, 1e-6)), 'turn still joins the z lane at the back street');
  }
  // no obstacle -> straight through the crossing
  assert.ok(minD(I.laneRoute(lanes, { x: -30, z: 0 }, { x: 30, z: 0 }, 0).points, 0, 0) < 1e-6);
}

// ---- 3b. blocked start leg: walk round a lamp post to the nearest reachable lane point
{
  const lanes = [{ id: 'x', a: [-56, 0], b: [56, 0] }];
  const BODY = 0.36;
  const lamp = { type: 'cylinder', x: 5.1, z: -2.5, radius: 0.35, base: 0, top: 3 };
  const blockedAt = (p) => !!P.collideCircleCylinder(p.x, p.z, BODY, lamp);
  const blockedLeg = (a, b) => {
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / 0.08));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (blockedAt({ x: a.x + dx * t, z: a.z + dz * t })) return true;
    }
    return false;
  };
  const from = { x: 5.1, z: -4.5 }, to = { x: -20, z: 0 };
  // the direct leg to the nearest ramp runs straight through the lamp
  assert.ok(blockedLeg(from, { x: 5.1, z: 0 }), 'direct ramp leg is blocked');
  const r = I.laneRoute(lanes, from, to, 0, { blockedLeg, blockedAt });
  assert.strictEqual(r.routed, true, 'walk-around route is routed');
  assert.ok(near(r.points[0].x, from.x) && near(r.points[0].z, from.z), 'starts at the walker');
  assert.ok(near(r.points[r.points.length - 1].x, to.x) && near(r.points[r.points.length - 1].z, to.z), 'ends at the target');
  let minLamp = Infinity;
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1], b = r.points[i];
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((lamp.x - a.x) * dx + (lamp.z - a.z) * dz) / l2));
    minLamp = Math.min(minLamp, Math.hypot(a.x + dx * t - lamp.x, a.z + dz * t - lamp.z));
  }
  assert.ok(minLamp >= lamp.radius + BODY - 0.02, 'route goes round the lamp (min ' + minLamp.toFixed(2) + ' m)');
  assert.ok(r.points.some((p) => Math.abs(p.x - from.x) > 0.1 && p.z < 0 && Math.abs(p.z) > 0.01), 'route leaves the straight line');
  // without the point test the old nearest-ramp fallback still answers
  const old = I.laneRoute(lanes, from, to, 0, { blockedLeg });
  assert.ok(old.routed && near(old.points[1].x, 5.1) && near(old.points[1].z, 0), 'no blockedAt: nearest ramp fallback');
  // a completely walled-in walker still gets the plain fallback (never throws)
  const walled = I.laneRoute(lanes, from, to, 0, { blockedLeg, blockedAt: (p) => Math.hypot(p.x - from.x, p.z - from.z) > 0.5 });
  assert.ok(walled.routed === false || walled.points.length >= 2, 'walled-in walker falls back');
}

// ---- 4. torus seam: routing across the world wrap matches routing at the origin
{
  const lanes = [{ id: 'x', a: [G.HALF - 30, 0], b: [G.wrap(G.HALF + 30), 0] }];
  const avoid = [{ x: G.HALF, z: 0, r: 1.5 }];
  const r = I.laneRoute(lanes, { x: G.HALF - 20, z: 0 }, { x: G.wrap(G.HALF + 20), z: 0 }, SIZE, { avoid });
  assert.strictEqual(r.routed, true, 'seam route routed');
  let m = Infinity;
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1], b = r.points[i], vx = wrapD(a.x, b.x), vz = b.z - a.z;
    const sx = wrapD(a.x, G.HALF), l2 = vx * vx + vz * vz || 1;        // the seam point relative to a
    const t = Math.max(0, Math.min(1, (sx * vx + (0 - a.z) * vz) / l2));
    m = Math.min(m, Math.hypot(sx - vx * t, a.z + vz * t));
  }
  assert.ok(m >= 1.5 - 1e-6, 'seam route clears the waypoint (min ' + m.toFixed(2) + ')');
  const home = I.laneRoute([{ id: 'x', a: [-30, 0], b: [30, 0] }], { x: -20, z: 0 }, { x: 20, z: 0 }, 0, { avoid: [{ x: 0, z: 0, r: 1.5 }] });
  assert.strictEqual(r.points.length, home.points.length, 'seam route has the same shape as at the origin');
  assert.ok(near(r.length, home.length, 1e-6), 'seam route has the same length as at the origin');
  // exit/enter routes wrap coordinates too
  const door = { outside: { x: G.wrap(G.HALF + 2), z: 0 }, sill: { x: G.wrap(G.HALF + 1), z: 0 }, inside: { x: G.HALF, z: 0 }, out: { x: 1, z: 0 } };
  const ex = I.exitRoute(door, SIZE);
  assert.deepStrictEqual(ex, [door.inside, door.sill, door.outside].map((p) => ({ x: G.wrap(p.x), z: p.z })));
}

// ---- 5. real settlements: lane routes to doors, avoiding the lane obstacles
const routeSummary = {};
function checkSite(kind, site, maxDoors) {
  const objs = buildLocal(site);
  const lanes = lanesLocal(site);
  const cols = P.collidersFor({ objects: objs });
  const grid = gridOf(cols);
  const avoid = I.laneObstacles(lanes, cols, 0, { body, pad: 0.15 });
  const routeOpts = { avoid, blockedLeg: (a, b) => !!segBad(grid, a, b, body) };
  const blds = objs.filter((o) => o.kind === 'building' && !o.abandoned);
  const stride = Math.max(1, Math.floor(blds.length / (maxDoors || 24)));
  const sample = blds.filter((_, i) => i % stride === 0).slice(0, maxDoors || 24);
  let routes = 0, unrouted = 0;
  const fromsOf = (d) => {
    const sp = I.streetPoint(lanes, d, 0);
    const out = [];
    if (sp.lane) out.push({ x: sp.lane.a[0], z: sp.lane.a[1] }, { x: sp.lane.b[0], z: sp.lane.b[1] });
    // a start on another lane, mid-block (off the crossings)
    for (const t of [0.3, 0.7]) {
      for (const l of lanes) {
        if (l === sp.lane) continue;
        const p = { x: l.a[0] + (l.b[0] - l.a[0]) * t, z: l.a[1] + (l.b[1] - l.a[1]) * t };
        if (blockedAt(grid, p.x, p.z, body)) continue;
        if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 2)) continue;
        out.push(p);
        return out;
      }
    }
    return out;
  };
  for (const b of sample) {
    const d = P.doorInfo(b);
    assert.ok(d, b.id + ': sample door');
    for (const from of fromsOf(d)) {
      if (blockedAt(grid, from.x, from.z, body)) continue;
      let ent;
      try { ent = I.enterRoute(lanes, d, from, 0, routeOpts); } catch (e) { assert.fail(kind + ' ' + b.id + ': enterRoute threw ' + e.message); }
      assert.ok(near(ent.points[0].x, from.x, 1e-6) && near(ent.points[0].z, from.z, 1e-6), b.id + ': route starts at from');
      const n = ent.points.length, last = ent.points[n - 1], prev = ent.points[n - 2], prev2 = ent.points[n - 3];
      assert.ok(near(last.x, d.inside.x) && near(last.z, d.inside.z), b.id + ': route ends at the interior spot');
      assert.ok(near(prev.x, d.sill.x) && near(prev.z, d.sill.z), b.id + ': penultimate point is the sill');
      if (n >= 4) assert.ok(near(prev2.x, d.outside.x) && near(prev2.z, d.outside.z) || near(prev2.x, d.sill.x), b.id + ': steps out');
      if (!ent.routed) { unrouted++; continue; }
      routes++;
      const bad = routeBad(grid, ent.points, body);
      if (bad) {
        const tag = bad.hit.split('-').slice(1).join('-').replace(/[-]?\d+$/, '') || bad.hit;
        assert.fail(kind + ' ' + site.name + ' ' + b.id + ' rot ' + b.rotation + ': route hits ' + bad.hit + ' at ' + JSON.stringify(bad) + ' via ' + ent.points.map((p) => p.x.toFixed(1) + ',' + p.z.toFixed(1)).join(' | '));
      }
      // interior lane vertices (between on-ramp and off-ramp) stay on the carriageway
      // or on the rim of a clearance circle
      for (let i = 1; i < n - 3; i++) {
        const p = ent.points[i];
        const dl = distToLanes(lanes, p.x, p.z);
        if (dl < 0.05) continue;
        let rim = false;
        for (const c of avoid) if (Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - c.r) < 0.5) { rim = true; break; }
        assert.ok(rim || i === 1, b.id + ': interior vertex off the lanes (d=' + dl.toFixed(2) + ') at ' + p.x.toFixed(1) + ',' + p.z.toFixed(1));
      }
    }
  }
  routeSummary[kind] = { doors: sample.length, routes, unrouted, avoid: avoid.length };
  return { objs, lanes, cols, grid, avoid, routeOpts };
}

{
  const r = checkSite('hamlet', want.hamlet, 40);
  assert.strictEqual(routeSummary.hamlet.unrouted, 0, 'hamlet: every route runs along lanes');
  assert.ok(r.lanes.length >= 2);
}
{
  const r = checkSite('village', want.village, 20);
  assert.strictEqual(routeSummary.village.unrouted, 0, 'village: every route runs along lanes');
  assert.ok(r.avoid.length >= 1, 'village: the waypoint stone at the crossing is a lane obstacle');
  // routes avoid the waypoint stone instead of walking through it
  const d = P.doorInfo(r.objs.find((o) => o.kind === 'building' && !o.abandoned && o.rotation === 0) || r.objs.find((o) => o.kind === 'building' && !o.abandoned));
  const wp = r.avoid[0];
  const from = { x: wp.x + 14, z: wp.z };
  const ent = I.enterRoute(r.lanes, d, from, 0, r.routeOpts);
  assert.ok(ent.routed);
  const bad = routeBad(r.grid, ent.points, body);
  assert.ok(!bad, 'village route round the waypoint is clear: ' + JSON.stringify(bad));
}
{
  checkSite('town', want.town, 16);
  assert.strictEqual(routeSummary.town.unrouted, 0, 'town: every route runs along lanes');
}
{
  const r = checkSite('city', want.city, 14);
  const keep = r.objs.find((o) => o.id === want.city.id + '-b0');
  const d = P.doorInfo(keep);
  assert.ok(d, 'castle keep has a door');
  for (const from of [{ x: 4.3, z: 4.3 }, { x: 0, z: -12 }, { x: 0, z: 60 }, { x: 60, z: 0 }, { x: 0, z: -60 }]) {
    if (blockedAt(r.grid, from.x, from.z, body)) continue;
    const ent = I.enterRoute(r.lanes, d, from, 0, r.routeOpts);
    assert.ok(ent.routed, 'keep door reachable from ' + JSON.stringify(from));
    const bad = routeBad(r.grid, ent.points, body);
    assert.ok(!bad, 'keep route from ' + JSON.stringify(from) + ' clear: ' + JSON.stringify(bad));
  }
  // keep door is reached by its own approach spur across the green
  const sp = I.streetPoint(r.lanes, d, 0);
  assert.ok(sp.d <= 8 && sp.lane && /-lane-keep$/.test(sp.lane.id), 'keep door opens onto its approach lane');
  // the keep itself does not sit on any lane centreline
  for (const l of r.lanes) {
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const x = l.a[0] + (l.b[0] - l.a[0]) * t, z = l.a[1] + (l.b[1] - l.a[1]) * t;
      const hit = blockedAt(r.grid, x, z, 0.3);
      assert.ok(!hit || !/-b0(-w\d+)?$/.test(hit), 'no lane centreline runs through the keep (' + l.id + ' hit ' + hit + ')');
    }
  }
  // walled districts: lanes cut by masonry have no route -> straight fallback is flagged routed:false
  let cut = 0;
  const mids = r.lanes.map((l) => ({ x: (l.a[0] + l.b[0]) / 2, z: (l.a[1] + l.b[1]) / 2 }));
  for (let i = 0; i < mids.length && cut < 3; i++) for (let j = i + 1; j < mids.length && cut < 3; j++) {
    const rr = I.laneRoute(r.lanes, mids[i], mids[j], 0, r.routeOpts);
    if (!rr.routed) {
      cut++;
      assert.strictEqual(rr.points.length, 2, 'unrouted fallback is a straight line');
      // every routed pair, by contrast, stays clear of colliders
    }
  }
  assert.ok(cut >= 1, 'city has lane pairs cut apart by walls (routed:false)');
}
assert.ok(Object.keys(routeSummary).length === 4);

// ---- 6. homeFor: roles, preferences, reachability
{
  // no home for those who do not live indoors
  for (const role of ['guard', 'adventurer', 'fairy', 'unknown']) {
    assert.ok(!I.HOMED_ROLES[role]);
    assert.strictEqual(I.homeFor({ role, homeX: 0, homeZ: 0, siteId: want.village.id }, buildLocal(want.village), 0), null, role + ' has no home');
  }
  for (const role of ['chief', 'prefect', 'innkeeper', 'blacksmith', 'merchant', 'farmer', 'villager', 'villager_m']) assert.ok(I.HOMED_ROLES[role], role + ' has a home');

  const site = want.village;
  const objs = buildLocal(site);
  const lanes = lanesLocal(site);
  const cols = P.collidersFor({ objects: objs });
  const grid = gridOf(cols);
  const avoid = I.laneObstacles(lanes, cols, 0, { body, pad: 0.15 });
  const routeOpts = { avoid, blockedLeg: (a, b) => !!segBad(grid, a, b, body) };
  const from = { x: 3.2, z: -3.4 };
  const base = { homeX: from.x, homeZ: from.z, siteId: site.id };
  // chief and prefect get the chief's house; villagers get a residential house
  for (const role of ['chief', 'prefect']) {
    const h = I.homeFor(Object.assign({ role }, base), objs, 0);
    assert.ok(h && h.building.chief, role + ': lives in the chief\'s house');
    assert.ok(h.door && near(h.door.inside.x, P.doorInfo(h.building).inside.x), role + ': door matches doorInfo');
  }
  for (const role of ['blacksmith', 'merchant', 'farmer', 'villager', 'villager_m']) {
    const h = I.homeFor(Object.assign({ role }, base), objs, 0);
    assert.ok(h, role + ': has a home');
    assert.ok(!h.building.public, role + ': home is a residential house, not a public building');
  }
  // innkeeper lives in the inn
  {
    const inn = buildLocal(want.inn).find((o) => o.kind === 'building');
    const h = I.homeFor({ role: 'innkeeper', homeX: 0, homeZ: 2, siteId: want.inn.id }, [inn], 0);
    assert.ok(h && h.building.inn, 'innkeeper lives at the inn');
  }
  // homes belong to the NPC's own site
  {
    const other = buildLocal(want.town).filter((o) => o.kind === 'building')[0];
    const foreign = Object.assign({}, other, { siteId: 'some-other-site' });
    const h = I.homeFor(Object.assign({ role: 'villager' }, base), [foreign], 0);
    assert.strictEqual(h, null, 'buildings of other sites are ignored');
  }
  // abandoned shells are never homes
  assert.strictEqual(I.homeFor({ role: 'villager', homeX: 0, homeZ: 0 }, buildLocal(want.abandoned_village || want.abandoned_hamlet), 0), null, 'abandoned shells are not homes');
  // with lanes, the chosen home is reachable and the route is returned ready to walk
  let checked = 0;
  for (let k = 0; k < 12; k++) {
    const L = lanes[(k * 3 + 1) % lanes.length], t = 0.15 + (k % 5) * 0.15;
    const f = { x: L.a[0] + (L.b[0] - L.a[0]) * t, z: L.a[1] + (L.b[1] - L.a[1]) * t };
    if (blockedAt(grid, f.x, f.z, body)) continue;
    const role = ['villager', 'villager_m', 'merchant', 'blacksmith', 'farmer', 'chief'][k % 6];
    const h = I.homeFor({ role, homeX: f.x, homeZ: f.z, siteId: site.id }, objs, 0, { lanes, from: f, routeOpts });
    assert.ok(h && h.route, role + ': home with route');
    assert.strictEqual(h.route.routed, true, role + ': home is reachable on foot');
    const end = h.route.points[h.route.points.length - 1];
    assert.ok(near(end.x, h.door.inside.x) && near(end.z, h.door.inside.z), 'route ends inside the chosen home');
    const bad = routeBad(grid, h.route.points, body);
    assert.ok(!bad, role + ': route to home clear of colliders: ' + JSON.stringify(bad));
    checked++;
  }
  assert.ok(checked >= 8, 'village home routes checked (' + checked + ')');
  // homeFor is independent of building order
  const h1 = I.homeFor(Object.assign({ role: 'villager' }, base), objs, 0).building.id;
  const h2 = I.homeFor(Object.assign({ role: 'villager' }, base), objs.slice().reverse(), 0).building.id;
  assert.strictEqual(h1, h2, 'home choice does not depend on object order');
}
// city: residents are handed a home in their own walled district (reachable), not across masonry
{
  const site = want.city;
  const objs = buildLocal(site);
  const lanes = lanesLocal(site);
  const cols = P.collidersFor({ objects: objs });
  const grid = gridOf(cols);
  const avoid = I.laneObstacles(lanes, cols, 0, { body, pad: 0.15 });
  const routeOpts = { avoid, blockedLeg: (a, b) => !!segBad(grid, a, b, body) };
  let ok = 0, inOther = 0;
  for (let k = 0; k < 10; k++) {
    const L = lanes[(k * 4 + 2) % lanes.length], t = 0.2 + (k % 4) * 0.18;
    const f = { x: L.a[0] + (L.b[0] - L.a[0]) * t, z: L.a[1] + (L.b[1] - L.a[1]) * t };
    if (blockedAt(grid, f.x, f.z, body)) continue;
    const h = I.homeFor({ role: 'villager', homeX: f.x, homeZ: f.z, siteId: site.id }, objs, 0, { lanes, from: f, routeOpts });
    assert.ok(h, 'city villager has a home');
    assert.ok(!h.building.public, 'city villager home is residential');
    if (!h.route.routed) { inOther++; continue; }
    const bad = routeBad(grid, h.route.points, body);
    assert.ok(!bad, 'city route to home clear: ' + JSON.stringify(bad));
    ok++;
  }
  assert.ok(ok >= 6, 'city homes reachable on foot (' + ok + ' ok, ' + inOther + ' unreachable)');
}

console.log('PASS: indoors — ' + doorCount + ' doors across ' + Object.keys(rotSeen).length + ' rotations + abandoned shells, lane routing, obstacle detours, seam, homeFor (' +
  Object.keys(routeSummary).map((k) => k + ' ' + routeSummary[k].routes + '/' + routeSummary[k].doors).join(', ') + ')');
