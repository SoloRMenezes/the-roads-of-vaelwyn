/*
 * Encounter plans (second list §5): deterministic road companies (travellers,
 * merchants, adventurers, pilgrim groups, patrols), wary neutral sellswords
 * and bandit/demon warbands; road routes between settlements; follower
 * formation; FOV + proximity + line-of-sight detection. Engine-free.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../src/encounters.js');
const Life = require('../src/life.js');

let n = 0;
function check(name, fn) {
  try { fn(); n++; } catch (e) { console.error('FAIL: ' + name + '\n', e); process.exit(1); }
}

const NPC_MODELS = { farmer: 'npc', villager_woman: 'npc', knight: 'npc', male_peasant: 'ual', male_ranger: 'ual', female_peasant: 'ual', female_ranger: 'ual' };

// synthetic road samples: three open-road points along z = 100, x = 600, 620, 640
function roadSamples() {
  return [
    { x: 600, z: 100, tx: 1, tz: 0, nx: 0, nz: 1, width: 6, surface: 'dirt' },
    { x: 620, z: 100, tx: 1, tz: 0, nx: 0, nz: 1, width: 6, surface: 'dirt' },
    { x: 640, z: 100, tx: 1, tz: 0, nx: 0, nz: 1, width: 6, surface: 'dirt' }
  ];
}
function ctx(extra) {
  return Object.assign({
    biome: 'meadow', demon: false, safe: false, density: 1, x0: 576, z0: 64, size: 64, wrap: 12000,
    roads: roadSamples(), patrolRoads: [], patrolKind: null, patrolSite: null
  }, extra || {});
}

// --- deterministic plans ---------------------------------------------------
check('deterministic per seed and chunk', () => {
  for (let i = 0; i < 6; i++) {
    const c = ctx({ patrolRoads: roadSamples(), patrolKind: 'city', patrolSite: { x: 0, z: 0 } });
    assert.deepStrictEqual(E.planChunk(14281, 9 + i, 1, c), E.planChunk(14281, 9 + i, 1, c));
  }
  assert.notDeepStrictEqual(E.planChunk(14281, 9, 1, ctx()), E.planChunk(14282, 9, 1, ctx()));
  // different chunk coordinates give different plans
  assert.notDeepStrictEqual(E.planChunk(14281, 9, 1, ctx()), E.planChunk(14281, 12, 4, ctx()));
});

// --- kinds, dispositions and structure ------------------------------------
function survey(fn, chunks) {
  const out = { kinds: {}, groups: 0, maxGroups: 0, hostileInSafe: 0, friendlyOffRoad: 0, badMember: 0, badAnchor: 0, patrolNotBySite: 0, patrolDemon: 0, demonFriendly: 0, overCap: 0, hostileDensity: 0 };
  for (let i = 0; i < chunks; i++) {
    const c = fn(i);
    const p = E.planChunk(777 + (i % 5) * 31, (i % 37) - 18, Math.floor(i / 37) - 8, c);
    if (p.groups.length > out.maxGroups) out.maxGroups = p.groups.length;
    if (p.groups.length > E.MAX_GROUPS) out.overCap++;
    for (const g of p.groups) {
      out.groups++;
      out.kinds[g.kind] = (out.kinds[g.kind] || 0) + 1;
      if (E.ARCHETYPES.indexOf(g.kind) < 0) out.badMember++;
      if (E.DISPOSITIONS.indexOf(g.disposition) < 0) out.badMember++;
      if (g.disposition === 'friendly' && g.kind !== 'patrol' && !g.road) out.friendlyOffRoad++;
      if (g.disposition === 'hostile' && c.safe) out.hostileInSafe++;
      if (g.kind === 'patrol' && !(c.patrolRoads && c.patrolRoads.length && c.patrolKind)) out.patrolNotBySite++;
      if (g.kind === 'patrol' && c.demon) out.patrolDemon++;
      if (g.kind === 'demons' && !c.demon) out.badMember++;
      if (c.demon && g.disposition === 'friendly' && g.kind !== 'adventurers') out.demonFriendly++;
      // anchors sit inside the chunk (or a few metres off the road inside it)
      if (g.anchor.x < c.x0 - 6 || g.anchor.x > c.x0 + c.size + 6 || g.anchor.z < c.z0 - 6 || g.anchor.z > c.z0 + c.size + 6) out.badAnchor++;
      if (!g.members || g.members.length < 1) out.badMember++;
      for (const m of g.members) {
        if (g.disposition === 'friendly') {
          if (NPC_MODELS[m.model] !== m.bank) out.badMember++;
          if (m.role !== 'guard' && m.role !== 'traveller' && m.role !== 'merchant' && m.role !== 'adventurer' && m.role !== 'pilgrim' && m.role !== 'villager') out.badMember++;
          if (!m.follow || m.follow.f > 0.001) out.badMember++;       // followers never stand ahead of the leader
          if (g.members.indexOf(m) === 0 && (m.follow.f !== 0 || m.follow.s !== 0)) out.badMember++;
        } else {
          const T = Life.ENEMY_TYPES[m.type];
          if (!T) out.badMember++;
          // demon warbands field the Demon Realm's own roster (dark mages serve it too)
          else if (g.kind === 'demons' && !T.demon && m.type !== 'dark_mage') out.badMember++;
          if (!isFinite(m.dx) || !isFinite(m.dz) || Math.abs(m.dx) > 4 || Math.abs(m.dz) > 4) out.badMember++;
        }
      }
      if (g.kind === 'merchant') {
        if (!g.animals || g.animals.length !== 1 || g.animals[0].species !== 'horse' || g.animals[0].follow.f > 0) out.badMember++;
      }
      if (g.kind === 'patrol' && g.members.some((m) => m.model !== 'knight' || m.role !== 'guard')) out.badMember++;
      if (g.kind === 'bandits' && g.members[0].type !== 'bandit') out.badMember++;
      if (g.kind === 'sellswords' && g.disposition !== 'neutral') out.badMember++;
      if (g.kind === 'patrol' && g.patrolKind !== c.patrolKind) out.badMember++;
      if (g.road && (!g.sample || !isFinite(g.sample.x))) out.badMember++;
    }
  }
  return out;
}

check('friendly kinds, patrols, neutral sellswords and warbands all appear', () => {
  const s = survey((i) => ctx({
    biome: ['meadow', 'woodland', 'desert', 'wetland', 'highland', 'beach'][i % 6],
    patrolRoads: i % 3 === 0 ? roadSamples() : [],
    patrolKind: i % 3 === 0 ? 'city' : null, patrolSite: i % 3 === 0 ? { x: 640, z: 100 } : null
  }), 900);
  for (const k of ['traveller', 'merchant', 'adventurers', 'pilgrims', 'patrol', 'sellswords', 'bandits']) {
    assert.ok((s.kinds[k] || 0) >= 8, k + ' appears often enough: ' + (s.kinds[k] || 0));
  }
  assert.strictEqual(s.badMember, 0, 'members are valid roles/models, dispositions and formations');
  assert.strictEqual(s.badAnchor, 0, 'anchors stay inside the chunk');
  assert.strictEqual(s.friendlyOffRoad, 0, 'travelling companies only appear on road samples');
  assert.strictEqual(s.patrolNotBySite, 0, 'patrols only spawn where a city/town road is');
  assert.strictEqual(s.overCap, 0, 'never more than MAX_GROUPS');
  assert.ok(s.maxGroups === 3, 'chunks can hold up to three groups: ' + s.maxGroups);
  assert.strictEqual(s.kinds.demons, undefined, 'no demon warbands outside the Demon Realm');
});

check('safe chunks never hold hostiles; roadless chunks have no companies or patrols', () => {
  const s = survey((i) => ctx({ safe: true, biome: ['meadow', 'woodland', 'swamp'][i % 3], density: 1.5 }), 700);
  assert.strictEqual(s.hostileInSafe, 0, 'safe chunks: no warbands');
  assert.ok((s.kinds.traveller || 0) > 0, 'travellers still pass safe chunks on the road');
  assert.ok(!s.kinds.bandits, 'no bandits in safe chunks');
  const r = survey(() => ctx({ roads: [], patrolRoads: [], patrolKind: null }), 700);
  assert.ok(!r.kinds.traveller && !r.kinds.merchant && !r.kinds.adventurers && !r.kinds.pilgrims && !r.kinds.patrol, 'no road → no road companies: ' + JSON.stringify(r.kinds));
  assert.ok((r.kinds.bandits || 0) + (r.kinds.sellswords || 0) > 0, 'roadless wilds still hold warbands and sellswords');
});

check('demon realm fields warbands of imps/puglins/dark mages and rare adventurers only', () => {
  const s = survey((i) => ctx({
    biome: 'demon', demon: true, density: 1,
    patrolRoads: roadSamples(), patrolKind: 'city', patrolSite: { x: 0, z: 0 }
  }), 600);
  assert.ok((s.kinds.demons || 0) >= 100, 'demon warbands are common: ' + s.kinds.demons);
  assert.strictEqual(s.kinds.bandits, undefined, 'no mortal bandits in the Demon Realm');
  assert.strictEqual((s.kinds.traveller || 0) + (s.kinds.merchant || 0) + (s.kinds.pilgrims || 0), 0, 'no ordinary companies in the Demon Realm');
  assert.ok((s.kinds.adventurers || 0) > 0 && (s.kinds.adventurers || 0) < (s.kinds.demons || 0), 'adventurers are rare there');
  assert.strictEqual(s.patrolDemon, 0, 'no city patrols in the Demon Realm');
  assert.strictEqual(s.badMember, 0, 'all demon warband types belong to the demon roster');
});

check('spawn density raises the warband rate', () => {
  let lo = 0, hi = 0;
  for (let i = 0; i < 1500; i++) {
    const cx = (i % 40) - 20, cz = Math.floor(i / 40) - 19;
    lo += E.planChunk(4242, cx, cz, ctx({ density: 0.6 })).groups.filter((g) => g.disposition === 'hostile').length;
    hi += E.planChunk(4242, cx, cz, ctx({ density: 1.6 })).groups.filter((g) => g.disposition === 'hostile').length;
  }
  assert.ok(hi > lo * 1.8, 'denser regions hold more warbands: ' + lo + ' → ' + hi);
  // and the warband anchor sits on the road or a few metres beside it
  let onRoad = 0;
  for (let i = 0; i < 600; i++) {
    const g = E.planChunk(99, i, -i, ctx()).groups.find((x) => x.disposition === 'hostile' && x.kind === 'bandits');
    if (!g) continue;
    if (g.road) { onRoad++; const s = g.sample; const off = Math.abs((g.anchor.x - s.x) * s.tx + (g.anchor.z - s.z) * s.tz); assert.ok(off < 0.001, 'beside the road, not along it'); assert.ok(Math.hypot(g.anchor.x - s.x, g.anchor.z - s.z) <= 7.01, 'within 7 m of the road'); }
  }
  assert.ok(onRoad > 40, 'most warbands lurk beside roads: ' + onRoad);
});

// --- routes ----------------------------------------------------------------
function linkAt(x0, z0, dx, dz, segs, bend) {
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w0 = (1 - t) * (1 - t), w1 = 2 * (1 - t) * t, w2 = t * t;
    pts.push([x0 + dx * t + (bend || 0) * w1, z0 + dz * t - (bend || 0) * w1]);
  }
  return { pts, from: { x: x0, z: z0 }, to: { x: x0 + dx, z: z0 + dz } };
}
function cumLen(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return c; }
function distToRoute(route, px, pz) { let b = Infinity; for (const w of route) b = Math.min(b, Math.hypot(w.x - px, w.z - pz)); return b; }

check('travel route follows the whole road link between the trimmed settlement rims', () => {
  const link = linkAt(2000, -500, 1200, 0, 12, 180);
  const anchor = { x: 2480, z: -580 };      // on the bent link at t = 1/3
  const route = E.routeFor(anchor, link, { wrap: 12000, step: 13, trimStart: 60, trimEnd: 80, pause: 15 });
  assert.ok(route.length > 60, 'densified waypoints along a 1.2 km link: ' + route.length);
  const total = link.pts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - link.pts[i - 1][0], p[1] - link.pts[i - 1][1]) : 0, 0);
  const c = cumLen(route);
  assert.ok(Math.hypot(route[0].x - link.pts[0][0], route[0].z - link.pts[0][1]) >= 60 && Math.hypot(route[0].x - link.pts[0][0], route[0].z - link.pts[0][1]) < 80, 'start trimmed to the from-site rim');
  const lp = link.pts[link.pts.length - 1];
  assert.ok(Math.hypot(route[route.length - 1].x - lp[0], route[route.length - 1].z - lp[1]) >= 80 && Math.hypot(route[route.length - 1].x - lp[0], route[route.length - 1].z - lp[1]) < 100, 'end trimmed to the to-site rim');
  assert.ok(c[c.length - 1] > total - 60 - 80 - 30 && c[c.length - 1] < total, 'route spans the link: ' + c[c.length - 1].toFixed(0) + ' of ' + total.toFixed(0));
  let maxStep = 0, curved = false;
  for (let i = 1; i < route.length; i++) {
    maxStep = Math.max(maxStep, Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z));
    if (Math.abs(route[i].z - route[0].z) > 40) curved = true;
  }
  assert.ok(maxStep <= 13.01, 'waypoints at most `step` apart: ' + maxStep.toFixed(2));
  assert.ok(curved, 'route follows the bend of the link');
  assert.ok(distToRoute(route, anchor.x, anchor.z) < 20, 'route passes the anchor');
  assert.strictEqual(route[0].pause + route[route.length - 1].pause, 0, 'mid-road anchor: pause only where it stops (none at ends)');
  // near the start the company pauses at the settlement rim
  const nearStart = E.routeFor({ x: 2068, z: -519 }, link, { wrap: 12000, step: 13, trimStart: 60, trimEnd: 80, pause: 15 });
  assert.strictEqual(nearStart[0].pause, 15, 'pauses at the from-site rim when starting near it');
  assert.strictEqual(nearStart[nearStart.length - 1].pause, 0, 'no pause at the far rim: it turns straight round');
  const nearEnd = E.routeFor({ x: 3110, z: -500 }, link, { wrap: 12000, step: 13, trimStart: 60, trimEnd: 80, pause: 12 });
  assert.strictEqual(nearEnd[nearEnd.length - 1].pause, 12, 'pauses at the to-site rim when starting near it');
  for (const w of nearEnd) assert.ok(w.pause === 0 || w.pause === 12);
});

check('routes work across the torus seam', () => {
  const W = 12000;
  const link = linkAt(11900, 300, 300, 0, 6, 0);       // from 11900 to 12200 (= 200 wrapped)
  const anchor = { x: 30, z: 300 };                    // wrapped position on that link
  const route = E.routeFor(anchor, link, { wrap: W, step: 15, trimStart: 20, trimEnd: 20, pause: 9 });
  assert.ok(route.length > 10, 'route built across the seam');
  assert.ok(distToRoute(route, 30, 300) < 16, 'passes the wrapped anchor');
  // the link frame is shifted to the anchor: 11900 is 130 m behind x = 30
  assert.ok(Math.abs(route[0].x - (-80)) < 20, 'starts at the from-site rim (20 m in) in the anchor frame: ' + route[0].x.toFixed(1));
  assert.ok(route.every((w) => w.x > -100 && w.x < 200), 'waypoints stay in the anchor-unwrapped link frame');
  // an anchor unwrapped by -W on the far side chooses the same link stretch
  const route2 = E.routeFor({ x: 30 - W, z: 300 }, link, { wrap: W, step: 15, trimStart: 20, trimEnd: 20, pause: 9 });
  assert.ok(distToRoute(route2, 30 - W, 300) < 16, 'anchor one world-width away maps to the same road point');
  assert.ok(route2.length === route.length && Math.abs((route2[0].x + W) - route[0].x) < 1e-6, 'same route, one world-width along, for the unwrapped anchor');
  // wrapped waypoints (what the runtime uses) sit either side of the seam
  const wrapped = route.map((w) => ((w.x % W) + W) % W);
  assert.ok(wrapped[0] > 11900 && wrapped[0] < 12000 && wrapped[wrapped.length - 1] < 220 && wrapped[wrapped.length - 1] > 50, 'wraps onto both sides of the seam');
});

check('patrol route stays within its span either side of the anchor and pauses at both ends', () => {
  const link = linkAt(-600, 0, 1200, 0, 12, 0);
  const anchor = { x: 40, z: 2 };
  const route = E.routeFor(anchor, link, { wrap: 12000, step: 10, patrol: true, span: 70, pause: 3 });
  assert.ok(route.length >= 10 && route.length <= 17, 'about 140 m of road: ' + route.length + ' points');
  assert.strictEqual(route[0].pause, 3); assert.strictEqual(route[route.length - 1].pause, 3);
  for (let i = 1; i < route.length - 1; i++) assert.strictEqual(route[i].pause, 0);
  const c = cumLen(route);
  const bi = route.reduce((b, w, i) => Math.abs(w.x - anchor.x) < Math.abs(route[b].x - anchor.x) ? i : b, 0);
  assert.ok(route[bi].x <= 40 && route[bi].x > 30, 'contains the anchor stretch');
  assert.ok(Math.abs(route[0].x - anchor.x) <= 75 && Math.abs(route[route.length - 1].x - anchor.x) <= 75, 'never further than span+step from the anchor');
  assert.ok(c[c.length - 1] >= 130 && c[c.length - 1] <= 150, 'roughly span either side: ' + c[c.length - 1].toFixed(1));
  // near a link end the patrol clamps to the road that exists
  const endRoute = E.routeFor({ x: 590, z: 0 }, link, { wrap: 12000, step: 10, patrol: true, span: 70, pause: 3 });
  assert.ok(endRoute.every((w) => w.x >= -601 && w.x <= 601), 'stays on the link');
  assert.ok(endRoute[endRoute.length - 1].x > 570, 'reaches the end');
});

check('streamed road travellers join the nearby route point and patrols alone reverse', () => {
  const route = Array.from({ length: 5 }, (_, i) => ({ x: i * 10, z: 0 }));
  assert.deepStrictEqual(E.nearestRouteStart(route, 28, 1, 1, 0), { leg: 3, dir: 1 });
  assert.deepStrictEqual(E.nearestRouteStart(route, 28, 1, -1, 0), { leg: 3, dir: -1 });
  assert.deepStrictEqual(E.nearestRouteStart(route, 11998, 1, 1, 0, 12000), { leg: 0, dir: 1 });
  assert.deepStrictEqual(E.nextRouteLeg(route, 2, 1, false), { leg: 3, dir: 1 });
  assert.strictEqual(E.nextRouteLeg(route, 4, 1, false), null, 'caravan completes its route instead of pacing back');
  assert.deepStrictEqual(E.nextRouteLeg(route, 4, 1, true), { leg: 3, dir: -1 }, 'patrol reverses inside its bounds');
});

check('no road link falls back to an out-and-back loop along the heading', () => {
  const r = E.routeFor({ x: 10, z: 20 }, null, { heading: 90, span: 40, pause: 5 });
  assert.strictEqual(r.length, 2);
  assert.ok(Math.abs(r[1].x - 50) < 0.001 && Math.abs(r[1].z - 20) < 0.001, 'flies east 40 m');
  assert.strictEqual(r[0].pause, 5); assert.strictEqual(r[1].pause, 5);
  const tiny = E.routeFor({ x: 0, z: 0 }, linkAt(0, 0, 30, 0, 1, 0), { trimStart: 20, trimEnd: 20, step: 14 });
  assert.strictEqual(tiny.length, 2, 'a link shorter than its trims loops instead');
});

// --- formation / pace ------------------------------------------------------
check('formation slots rotate with the leader heading and wrap', () => {
  const off = { f: -2, s: 1 };
  let p = E.formationPoint(100, 100, 0, off);
  assert.ok(Math.abs(p.x - 101) < 1e-9 && Math.abs(p.z - 98) < 1e-9, 'yaw 0: behind is -z, right is +x');
  p = E.formationPoint(100, 100, 90, off);
  assert.ok(Math.abs(p.x - 98) < 1e-9 && Math.abs(p.z - 99) < 1e-9, 'yaw 90: faces +x, right is -z');
  p = E.formationPoint(100, 100, 180, off);
  assert.ok(Math.abs(p.x - 99) < 1e-9 && Math.abs(p.z - 102) < 1e-9, 'yaw 180: faces -z, right is -x');
  p = E.formationPoint(100, 100, 270, off);
  assert.ok(Math.abs(p.x - 102) < 1e-9 && Math.abs(p.z - 101) < 1e-9, 'yaw 270: faces -x, right is +z');
  const lead = { f: 3, s: 0 };
  p = E.formationPoint(10, 10, 45, lead);
  assert.ok(Math.abs(p.x - (10 + 3 * Math.SQRT1_2)) < 1e-9 && Math.abs(p.z - (10 + 3 * Math.SQRT1_2)) < 1e-9, 'ahead at yaw 45 is (+x,+z)');
  p = E.formationPoint(5999.5, 0, 0, { f: 0, s: 1 }, 12000);
  assert.ok(Math.abs(p.x - (-5999.5)) < 1e-9 && Math.abs(p.z) < 1e-9, 'slot wraps round the torus to the half-centred frame (-size/2, size/2]');
});

check('followers quicken when they lag', () => {
  assert.strictEqual(E.followSpeed(1), 1);
  assert.ok(E.followSpeed(4) > 1 && E.followSpeed(9) > E.followSpeed(4) && E.followSpeed(20) > E.followSpeed(9));
  assert.ok(E.followSpeed(20) <= 1.5);
});

// --- senses ----------------------------------------------------------------
check('angleOff measures bearing from facing through the torus', () => {
  assert.ok(E.angleOff(0, 0, 0, 0, 5).deg < 1e-6);
  assert.ok(Math.abs(E.angleOff(0, 0, 0, 5, 0).deg - 90) < 1e-6);
  assert.ok(Math.abs(E.angleOff(0, 0, 0, 0, -5).deg - 180) < 1e-6);
  assert.ok(Math.abs(E.angleOff(90, 0, 0, 5, 0).deg) < 1e-6, 'yaw 90 faces +x');
  const seam = E.angleOff(90, 11999, 0, 1, 0, 12000);
  assert.ok(seam.dist - 2 < 1e-9 && seam.deg < 1e-6, 'across the seam straight ahead: ' + JSON.stringify(seam));
});

check('hostile detection needs range, field of view and line of sight', () => {
  const obs = { x: 0, z: 0, yaw: 0, range: 16, fov: 130, proximity: 2.2 };
  const los = () => true;
  assert.strictEqual(E.canDetect(obs, 0, 10, { los }), true, 'straight ahead in range');
  assert.strictEqual(E.canDetect(obs, 0, -10, { los }), false, 'directly behind, out of proximity: unseen');
  assert.strictEqual(E.canDetect(obs, 6, 9, { los }), true, '34° off centre inside the 65° half-cone');
  assert.strictEqual(E.canDetect(obs, 10, 4, { los }), false, '68° off centre outside the 65° half-cone');
  assert.strictEqual(E.canDetect(obs, 0, 17, { los }), false, 'beyond detect range');
  assert.strictEqual(E.canDetect(obs, 0, 2, { los }), true, 'behind but inside proximity (heard)');
  assert.strictEqual(E.canDetect(obs, 0, -2.3, { los }), false, 'just outside proximity and behind');
  assert.strictEqual(E.canDetect(obs, 0, 10, { los: () => false }), false, 'line of sight blocked');
  assert.strictEqual(E.canDetect(obs, 0, 2, { los: () => false }), false, 'blocked even when close');
  assert.strictEqual(E.canDetect(obs, 0, 10, {}), true, 'no los callback: unobstructed');
  // rotating the observer turns its cone
  assert.strictEqual(E.canDetect(Object.assign({}, obs, { yaw: 180 }), 0, -10, { los }), true);
  assert.strictEqual(E.canDetect(Object.assign({}, obs, { yaw: 180 }), 0, 10, { los }), false);
  // separate ranges for different kinds of observer
  assert.strictEqual(E.canDetect({ x: 0, z: 0, yaw: 0, range: 20, fov: 360 }, 0, -19, { los }), true, 'dark mage: all-round 20 m');
  assert.strictEqual(E.canDetect({ x: 0, z: 0, yaw: 0, range: 23, fov: 360 }, 0, 6, { los }), true);
  // neutral sellswords: all-round but only arm's reach
  const wary = { x: 0, z: 0, yaw: 0, range: 6.5, fov: 360, proximity: 6.5 };
  assert.strictEqual(E.canDetect(wary, 0, -6, { los }), true, 'notices someone right behind them');
  assert.strictEqual(E.canDetect(wary, 0, -7, { los }), false, 'ignores passers-by beyond 6.5 m');
  assert.strictEqual(E.canDetect(wary, 0, 6, { los: () => false }), false, 'a wall still hides the traveller');
  // torus seam
  assert.strictEqual(E.canDetect({ x: 11999, z: 0, yaw: 90, range: 10, fov: 120 }, 3, 0, { los, wrap: 12000 }), true, 'sees across the seam');
  assert.strictEqual(E.canDetect({ x: 11999, z: 0, yaw: 270, range: 10, fov: 120 }, 3, 0, { los, wrap: 12000 }), false, 'facing away across the seam');
});

// --- module hygiene --------------------------------------------------------
check('engine-free and loaded before the game', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/encounters.js'), 'utf8');
  assert.ok(!/\bpc\s*\./.test(src), 'no PlayCanvas references');
  assert.ok(!/\bdocument\b|\bwindow\b/.test(src), 'no DOM references');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const m = html.match(/var files = \[([^\]]+)\]/);
  const list = m ? m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')) : [];
  assert.ok(list.indexOf('encounters') >= 0, 'index.html loads encounters.js');
  assert.ok(list.indexOf('encounters') < list.indexOf('game'), 'before game.js');
});

console.log('PASS: encounters — ' + n + ' checks (plans, routes, formation, senses, hygiene)');
