/*
 * Vaelwyn encounters — engine-free plans for the people and bands that use the
 * roads and wilds (second list §5). No PlayCanvas, no DOM: the runtime spawns
 * friendly companies as travelling NPCs, wary sellswords and bandit/demon
 * warbands as hostiles sharing a pack anchor, and asks this module how they
 * form up, walk between settlements and notice the traveller.
 *
 *   planChunk(seed, cx, cz, ctx)  deterministic groups per 64 m chunk
 *     ctx = { biome, demon, safe, density, x0, z0, size, wrap,
 *             roads: [{x,z,tx,tz,nx,nz,width,surface}],        // open road samples
 *             patrolRoads: [...same], patrolKind, patrolSite } // road samples by settlements
 *   routeFor(anchor, link, opts)  waypoints along a road link (or an out-and-back
 *                                 loop when there is no link), ends trimmed to the
 *                                 settlements' rims and marked with a dwell pause
 *   formationPoint(x, z, yaw, {f, s}, wrap)  follower slot behind a leader
 *   followSpeed(d)                pace multiplier so followers keep up
 *   canDetect(observer, tx, tz, { los, wrap })  FOV + proximity + line of sight
 *
 * Friendly and neutral companies: lone traveller, merchant with escort and pack
 * horse, adventurer company, pilgrim group, city/town road patrol, wary
 * sellswords (neutral until approached). Hostile: bandit warbands (or demon
 * warbands on a demon continent) lurking beside roads.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynEncounters = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  function mulberry(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rngFor(seed, salt) {
    return mulberry((hashStr(String(seed)) ^ Math.imul(hashStr(String(salt)), 2654435761)) >>> 0);
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // the world wraps to (-size/2, size/2], the same frame as geography.wrap
  const wrapCoord = (v, size) => { let r = (v + size / 2) % size; if (r < 0) r += size; return r - size / 2; };
  function wrapDelta(from, to, size) {
    let d = to - from;
    if (size) d -= Math.round(d / size) * size;
    return d;
  }

  // ------------------------------------------------------------------ mood
  // Chance per chunk that a group of each kind is there. Hostiles are scaled
  // by the regional spawn density and never appear in safe chunks. Friendlies
  // and patrols need road samples to appear at all.
  const MOOD = {
    meadow:   { hostile: 0.13, traveller: 0.24, merchant: 0.15, adventurers: 0.14, pilgrims: 0.13, neutral: 0.08 },
    woodland: { hostile: 0.20, traveller: 0.20, merchant: 0.11, adventurers: 0.16, pilgrims: 0.08, neutral: 0.09 },
    pinewood: { hostile: 0.19, traveller: 0.18, merchant: 0.11, adventurers: 0.16, pilgrims: 0.08, neutral: 0.09 },
    wetland:  { hostile: 0.20, traveller: 0.15, merchant: 0.13, adventurers: 0.12, pilgrims: 0.08, neutral: 0.09 },
    swamp:    { hostile: 0.22, traveller: 0.13, merchant: 0.11, adventurers: 0.12, pilgrims: 0.06, neutral: 0.09 },
    highland: { hostile: 0.18, traveller: 0.19, merchant: 0.09, adventurers: 0.16, pilgrims: 0.10, neutral: 0.09 },
    snowy:    { hostile: 0.18, traveller: 0.17, merchant: 0.09, adventurers: 0.16, pilgrims: 0.08, neutral: 0.09 },
    desert:   { hostile: 0.18, traveller: 0.19, merchant: 0.19, adventurers: 0.12, pilgrims: 0.12, neutral: 0.09 },
    beach:    { hostile: 0.10, traveller: 0.22, merchant: 0.17, adventurers: 0.12, pilgrims: 0.08, neutral: 0.06 },
    town:     { hostile: 0.06, traveller: 0.22, merchant: 0.19, adventurers: 0.14, pilgrims: 0.12, neutral: 0.06 }
  };
  // Demon Realm: warbands of imps, puglins and dark mages; only the brave or
  // the desperate (adventurer companies, wary knights) still use the roads.
  const DEMON_MOOD = { hostile: 0.42, traveller: 0, merchant: 0, adventurers: 0.07, pilgrims: 0, neutral: 0.07 };

  const ARCHETYPES = ['traveller', 'merchant', 'adventurers', 'pilgrims', 'patrol', 'sellswords', 'bandits', 'demons'];
  const DISPOSITIONS = ['friendly', 'neutral', 'hostile'];
  const MAX_GROUPS = 3;

  // formation slots: f metres ahead of (negative = behind) the leader, s metres
  // to the leader's right; slot 0 is the leader itself
  const FOLLOWER_SLOTS = [
    { f: 0, s: 0 }, { f: -1.9, s: -1.1 }, { f: -1.9, s: 1.1 },
    { f: -3.7, s: -0.5 }, { f: -3.7, s: 0.8 }, { f: -5.4, s: 0.1 }
  ];
  const FOE_SLOTS = [{ dx: 0, dz: 0 }, { dx: 1.6, dz: -1.4 }, { dx: -1.7, dz: -1.2 }, { dx: 0.9, dz: 1.8 }, { dx: -1.2, dz: 1.6 }];

  function npcMember(role, model, bank, activity, slot, scale) {
    return { role, model, bank, activity, follow: { f: slot.f, s: slot.s }, scale: scale || 1 };
  }
  const range = (r, a, b) => a + (b - a) * r();

  // Friendly member tables. Models/banks are the shared rigs the game already
  // ships: npc bank 'farmer', 'villager_woman', 'knight'; ual bank the four
  // 'male_/female_ peasant/ranger' actors.
  const TRAVELLERS = [
    { model: 'farmer', bank: 'npc', scale: 1.0 },
    { model: 'villager_woman', bank: 'npc', scale: 0.97 },
    { model: 'male_peasant', bank: 'ual', scale: 1.0 },
    { model: 'female_peasant', bank: 'ual', scale: 0.97 }
  ];
  const VILLAGERS = TRAVELLERS;
  const ADVENTURERS = [
    { model: 'male_ranger', bank: 'ual', scale: 1.0 },
    { model: 'female_ranger', bank: 'ual', scale: 1.0 },
    { model: 'female_peasant', bank: 'ual', scale: 1.0 },
    { model: 'male_peasant', bank: 'ual', scale: 1.0 }
  ];

  function pickIdx(r, n) { return Math.floor(r() * n) % n; }

  function makeTraveller(r, at, anchor) {
    const t = TRAVELLERS[pickIdx(r, TRAVELLERS.length)];
    return {
      kind: 'traveller', disposition: 'friendly', anchor: { x: at.x, z: at.z }, road: true, sample: anchor,
      speed: 1.5, pause: Math.round(range(r, 8, 18)), span: 45, patrol: false,
      members: [npcMember('traveller', t.model, t.bank, 'travel', FOLLOWER_SLOTS[0], t.scale)]
    };
  }
  function makeMerchant(r, at, anchor) {
    const leaderIsWoman = r() < 0.6;
    const members = [];
    members.push(leaderIsWoman
      ? npcMember('merchant', 'villager_woman', 'npc', 'travel', FOLLOWER_SLOTS[0], 1.0)
      : npcMember('merchant', 'male_peasant', 'ual', 'travel', FOLLOWER_SLOTS[0], 1.02));
    const escort = ADVENTURERS[r() < 0.5 ? 0 : 1];
    members.push(npcMember('adventurer', escort.model, escort.bank, 'travel', FOLLOWER_SLOTS[1], 1.0));
    return {
      kind: 'merchant', disposition: 'friendly', anchor: { x: at.x, z: at.z }, road: true, sample: anchor,
      speed: 1.25, pause: Math.round(range(r, 14, 30)), span: 45, patrol: false,
      members,
      animals: [{ species: 'horse', model: r() < 0.5 ? 'hp_horse' : 'horse', bank: 'npc', role: 'pack', follow: { f: -2.5, s: -1.4 } }]
    };
  }
  function makeAdventurers(r, at, anchor) {
    const n = 2 + (r() < 0.45 ? 1 : 0);
    const used = [];
    const members = [];
    for (let i = 0; i < n; i++) {
      let k = pickIdx(r, ADVENTURERS.length);
      if (used.indexOf(k) >= 0) k = (k + 1) % ADVENTURERS.length;
      used.push(k);
      const a = ADVENTURERS[k];
      members.push(npcMember('adventurer', a.model, a.bank, 'travel', FOLLOWER_SLOTS[i], a.scale));
    }
    return {
      kind: 'adventurers', disposition: 'friendly', anchor: { x: at.x, z: at.z }, road: true, sample: anchor,
      speed: 1.7, pause: Math.round(range(r, 5, 14)), span: 45, patrol: false, members
    };
  }
  function makePilgrims(r, at, anchor) {
    const n = 3 + (r() < 0.35 ? 1 : 0);          // escort + 2..3 pilgrims
    const members = [npcMember('adventurer', 'male_ranger', 'ual', 'travel', FOLLOWER_SLOTS[0], 1.0)];
    for (let i = 1; i < n; i++) {
      const t = VILLAGERS[pickIdx(r, VILLAGERS.length)];
      members.push(npcMember(i % 2 ? 'pilgrim' : 'villager', t.model, t.bank, 'travel', FOLLOWER_SLOTS[i], t.scale));
    }
    return {
      kind: 'pilgrims', disposition: 'friendly', anchor: { x: at.x, z: at.z }, road: true, sample: anchor,
      speed: 1.32, pause: Math.round(range(r, 9, 20)), span: 45, patrol: false, members
    };
  }
  function makePatrol(r, at, anchor, patrolKind) {
    const n = r() < 0.45 ? 2 : 3;
    const members = [];
    for (let i = 0; i < n; i++) members.push(npcMember('guard', 'knight', 'npc', 'patrol', FOLLOWER_SLOTS[i], 1.02));
    return {
      kind: 'patrol', disposition: 'friendly', anchor: { x: at.x, z: at.z }, road: true, sample: anchor,
      patrolKind: patrolKind || 'town', speed: 1.75, pause: Math.round(range(r, 2, 5)),
      span: Math.round(range(r, 55, 95)), patrol: true, members
    };
  }
  function makeSellswords(r, at) {
    const n = r() < 0.65 ? 1 : 2;
    const members = [];
    for (let i = 0; i < n; i++) {
      const type = i === 0 ? (r() < 0.6 ? 'rogue' : 'hostile_knight') : (r() < 0.5 ? 'rogue' : 'hostile_knight');
      members.push({ type, dx: FOE_SLOTS[i].dx, dz: FOE_SLOTS[i].dz });
    }
    return { kind: 'sellswords', disposition: 'neutral', anchor: { x: at.x, z: at.z }, road: false, members };
  }
  function makeWarband(r, at, anchor, demon, onRoad) {
    const n = demon ? 2 + Math.floor(r() * 3) : (r() < 0.4 ? 2 : r() < 0.85 ? 3 : 4);
    const members = [];
    for (let i = 0; i < n; i++) {
      let type;
      if (demon) {
        // only the Demon Realm's own creatures: imps, puglins, white wolves, dark mages
        if (i === 0) type = r() < 0.55 ? 'imp' : 'dark_mage';
        else { const q = r(); type = q < 0.3 ? 'imp' : q < 0.58 ? 'puglin' : q < 0.82 ? 'wolf_white' : 'dark_mage'; }
      } else if (i === 0) type = 'bandit';
      else { const q = r(); type = q < 0.42 ? 'bandit' : q < 0.7 ? 'archer' : q < 0.86 ? 'rogue' : 'dark_mage'; }
      members.push({ type, dx: FOE_SLOTS[i].dx, dz: FOE_SLOTS[i].dz });
    }
    return {
      kind: demon ? 'demons' : 'bandits', disposition: 'hostile', anchor: { x: at.x, z: at.z },
      road: !!onRoad, sample: onRoad ? anchor : null, members
    };
  }

  // Deterministic plan for one 64 m chunk. At most three groups: a warband
  // (outside safe chunks), a road patrol near a city/town, one or two friendly
  // companies on the road, and wary sellswords off the road.
  function planChunk(seed, cx, cz, ctx) {
    ctx = ctx || {};
    const r = rngFor(seed, 'enc|' + cx + '|' + cz);
    const biome = ctx.biome || 'meadow';
    const demon = !!ctx.demon || biome === 'demon';
    const table = demon ? DEMON_MOOD : (MOOD[biome] || MOOD.meadow);
    const roads = (ctx.roads || []).filter((s) => s && isFinite(s.x) && isFinite(s.z));
    const patrolRoads = (ctx.patrolRoads || []).filter((s) => s && isFinite(s.x) && isFinite(s.z));
    const size = ctx.size || 64, x0 = ctx.x0 || 0, z0 = ctx.z0 || 0;
    const density = ctx.density === undefined ? 1 : clamp(ctx.density, 0.5, 2);
    const groups = [];
    const roadPick = (pool) => pool[Math.floor(r() * pool.length) % pool.length];
    const spot = () => ({ x: x0 + 6 + r() * (size - 12), z: z0 + 6 + r() * (size - 12) });

    // 1. warband: beside a road most of the time, never in a safe chunk
    if (!ctx.safe && r() < clamp(table.hostile * density, 0, 0.9)) {
      const useRoad = roads.length > 0 && r() < 0.72;
      const base = useRoad ? roadPick(roads) : spot();
      const side = r() < 0.5 ? -1 : 1;
      const lat = useRoad ? side * (3.5 + r() * 3.5) : 0;
      const at = useRoad
        ? { x: base.x + (base.nx || 0) * lat, z: base.z + (base.nz || 0) * lat }
        : base;
      const g = makeWarband(r, at, base, demon, useRoad);
      groups.push(g);
    }

    // 2. patrol: only on roads by a city or town, never in the Demon Realm
    if (!demon && patrolRoads.length > 0 && ctx.patrolKind) {
      const pc = ctx.patrolKind === 'city' ? 0.46 : 0.24;
      if (r() < pc) {
        let sample = null;
        if (ctx.patrolSite) {
          let bd = Infinity;
          for (const s of patrolRoads) {
            const d = Math.hypot(wrapDelta(ctx.patrolSite.x, s.x, ctx.wrap || 0), wrapDelta(ctx.patrolSite.z, s.z, ctx.wrap || 0));
            if (d < bd) { bd = d; sample = s; }
          }
        }
        if (!sample) sample = roadPick(patrolRoads);
        groups.push(makePatrol(r, { x: sample.x, z: sample.z }, sample, ctx.patrolKind));
      }
    }

    // 3. friendly companies on the road (one or two)
    const addFriendly = () => {
      if (groups.length >= MAX_GROUPS) return null;
      const s = roadPick(roads);
      const at = { x: s.x, z: s.z };
      const q = r();
      let acc = table.traveller;
      let g = null;
      if (q < acc) g = makeTraveller(r, at, s);
      else {
        acc += table.merchant;
        if (q < acc) g = makeMerchant(r, at, s);
        else {
          acc += table.adventurers;
          if (q < acc) g = makeAdventurers(r, at, s);
          else {
            acc += table.pilgrims;
            if (q < acc) g = makePilgrims(r, at, s);
          }
        }
      }
      if (g) groups.push(g);
      return g;
    };
    if (roads.length > 0 && groups.length < MAX_GROUPS) {
      const first = addFriendly();
      if (first && groups.length < MAX_GROUPS && r() < 0.22) addFriendly();
    }

    // 4. wary sellswords, off the road: neutral until the traveller comes close
    if (r() < table.neutral) {
      if (groups.length < MAX_GROUPS) groups.push(makeSellswords(r, spot()));
    }
    return { groups };
  }

  // ------------------------------------------------------------------ routes
  // Resample a polyline so no step is longer than `step` metres.
  function densify(P, step) {
    const out = [[P[0][0], P[0][1]]];
    for (let i = 1; i < P.length; i++) {
      const ax = P[i - 1][0], az = P[i - 1][1], bx = P[i][0], bz = P[i][1];
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(len / step));
      for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
    }
    return out;
  }

  // Out-and-back along a heading when there is no road link to follow.
  function loopRoute(anchor, headingDeg, span, pause) {
    const a = (headingDeg || 0) * Math.PI / 180;
    const p = pause === undefined ? 4 : pause;
    return [
      { x: anchor.x, z: anchor.z, pause: p },
      { x: anchor.x + Math.sin(a) * span, z: anchor.z + Math.cos(a) * span, pause: p }
    ];
  }

  // Select the waypoint nearest a group's actual road spawn, and head along the
  // road's sampled travel direction. This keeps streamed groups from snapping
  // toward route[1] kilometres away when their chunk lies mid-link.
  function nearestRouteStart(route, x, z, tx, tz, wrapSize) {
    if (!route || route.length < 2) return { leg: 0, dir: 1 };
    let leg = 0, best = Infinity;
    for (let i = 0; i < route.length; i++) {
      const dx = wrapDelta(x, route[i].x, wrapSize || 0);
      const dz = wrapDelta(z, route[i].z, wrapSize || 0);
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; leg = i; }
    }
    const before = route[Math.max(0, leg - 1)], after = route[Math.min(route.length - 1, leg + 1)];
    const dx = wrapDelta(before.x, after.x, wrapSize || 0);
    const dz = wrapDelta(before.z, after.z, wrapSize || 0);
    let dir = dx * (tx || 0) + dz * (tz || 0) < 0 ? -1 : 1;
    if (leg === 0 && dir < 0) dir = 1;
    if (leg === route.length - 1 && dir > 0) dir = -1;
    return { leg, dir };
  }

  // Patrols turn around at their bounds. A traveller or caravan completes a
  // one-way journey and retires at the destination instead of pacing forever.
  function nextRouteLeg(route, leg, dir, patrol) {
    if (!route || route.length < 2) return null;
    let next = leg + dir;
    if (next < 0 || next >= route.length) {
      if (!patrol) return null;
      dir = -dir;
      next = leg + dir;
    }
    return { leg: next, dir };
  }

  // Waypoints along a road link. link.pts runs from the `from` site's centre
  // to the `to` site's centre (possibly a world-width from the anchor: the
  // route is shifted into the anchor's frame through wrapDelta). Travel
  // routes keep the whole link minus `trimStart`/`trimEnd` metres at each end
  // (the settlement rims) and pause only at ends the company actually stops
  // at; patrol routes keep the stretch within `span` metres of the anchor.
  function routeFor(anchor, link, opts) {
    opts = opts || {};
    const wrapSize = opts.wrap || 0;
    const step = opts.step || 14;
    const pause = opts.pause === undefined ? 4 : opts.pause;
    if (!link || !link.pts || link.pts.length < 2) return loopRoute(anchor, opts.heading || 0, opts.span || 45, pause);
    const pts = link.pts;
    const ax = pts[0][0], az = pts[0][1];
    const ox = anchor.x + wrapDelta(anchor.x, ax, wrapSize), oz = anchor.z + wrapDelta(anchor.z, az, wrapSize);
    const P = [];
    for (let i = 0; i < pts.length; i++) P.push([ox + (pts[i][0] - ax), oz + (pts[i][1] - az)]);
    const dense = densify(P, step);
    const cum = [0];
    for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    const total = cum[cum.length - 1];
    let bi = 0, bd = Infinity;
    for (let i = 0; i < dense.length; i++) {
      const d = Math.hypot(dense[i][0] - anchor.x, dense[i][1] - anchor.z);
      if (d < bd) { bd = d; bi = i; }
    }
    let lo, hi;
    if (opts.patrol) {
      const span = opts.span || 70;
      lo = bi; while (lo > 0 && cum[bi] - cum[lo - 1] <= span) lo--;
      hi = bi; while (hi < dense.length - 1 && cum[hi + 1] - cum[bi] <= span) hi++;
    } else {
      const tS = Math.max(0, opts.trimStart || 0), tE = Math.max(0, opts.trimEnd || 0);
      lo = 0; while (lo < dense.length - 1 && cum[lo] < tS) lo++;
      hi = dense.length - 1; while (hi > 0 && total - cum[hi] < tE) hi--;
      if (hi <= lo + 1 || total - tS - tE < step * 1.5) return loopRoute(anchor, opts.heading || 0, opts.span || 45, pause);
      if (bi < lo) bi = lo; else if (bi > hi) bi = hi;
    }
    const out = [];
    for (let i = lo; i <= hi; i++) out.push({ x: dense[i][0], z: dense[i][1], pause: 0 });
    if (out.length < 2) return loopRoute(anchor, opts.heading || 0, opts.span || 45, pause);
    if (opts.patrol) {
      out[0].pause = pause; out[out.length - 1].pause = pause;
    } else {
      // dwell only at an end the company is actually starting from
      if (bi <= lo + 1) out[0].pause = pause;
      if (bi >= hi - 1) out[out.length - 1].pause = pause;
    }
    return out;
  }

  // ------------------------------------------------------------------ formation
  // Slot position for a follower. yaw in degrees, forward = (sin yaw, cos yaw),
  // right = (cos yaw, -sin yaw); off.f is metres forward of the leader
  // (negative = behind), off.s is metres to the leader's right.
  function formationPoint(lx, lz, yawDeg, off, wrapSize) {
    const a = (yawDeg || 0) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a);
    let x = lx + s * off.f + c * off.s, z = lz + c * off.f - s * off.s;
    if (wrapSize) { x = wrapCoord(x, wrapSize); z = wrapCoord(z, wrapSize); }
    return { x, z };
  }
  // Followers quicken their pace when they lag, so no one is left behind.
  function followSpeed(d) {
    if (d > 12) return 1.45;
    if (d > 6) return 1.22;
    if (d > 2.5) return 1.05;
    return 1;
  }

  // ------------------------------------------------------------------ senses
  // Horizontal angle between an observer's facing and a target, and the
  // distance, both measured through the torus when wrapSize is given.
  function angleOff(yawDeg, fx, fz, tx, tz, wrapSize) {
    const dx = wrapDelta(fx, tx, wrapSize || 0), dz = wrapDelta(fz, tz, wrapSize || 0);
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) return { deg: 0, dist: 0 };
    const a = (yawDeg || 0) * Math.PI / 180;
    const cos = (Math.sin(a) * dx + Math.cos(a) * dz) / dist;
    return { deg: Math.acos(clamp(cos, -1, 1)) * 180 / Math.PI, dist };
  }
  // obs = { x, z, yaw, range, fov, proximity }. The target is noticed when it
  // is inside `fov` degrees of straight ahead and within `range`, or within
  // `proximity` metres from any direction; line of sight (opts.los) must be
  // clear either way. `fov: 360` means all-round sight.
  function canDetect(obs, tx, tz, opts) {
    opts = opts || {};
    const res = angleOff(obs.yaw || 0, obs.x, obs.z, tx, tz, opts.wrap || 0);
    const range = obs.range === undefined ? 16 : obs.range;
    const fov = obs.fov === undefined ? 120 : obs.fov;
    const prox = obs.proximity === undefined ? 0 : obs.proximity;
    let seen = false;
    if (res.dist <= prox) seen = true;
    else if (res.dist <= range && (fov >= 360 || res.deg <= fov / 2)) seen = true;
    if (!seen) return false;
    if (opts.los && !opts.los(obs.x, obs.z, tx, tz)) return false;
    return true;
  }

  return {
    mulberry, hashStr, rngFor, ARCHETYPES, DISPOSITIONS, MOOD, DEMON_MOOD, MAX_GROUPS, FOLLOWER_SLOTS, FOE_SLOTS,
    planChunk, routeFor, loopRoute, densify, nearestRouteStart, nextRouteLeg, formationPoint, followSpeed, angleOff, canDetect
  };
});
